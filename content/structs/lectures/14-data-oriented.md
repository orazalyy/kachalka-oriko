# Data-oriented design

Object-oriented code groups data around a single entity. Data-oriented design groups data around the **transformations** the CPU runs in bulk. On x86-64, arithmetic is cheap and memory stalls dominate: an L1 cache hit takes ~4 cycles, L2 ~12, L3 ~40, and DRAM ~200+ cycles.

## Cache lines and memory layout

The CPU never fetches a single byte from RAM. On x86-64 Linux, every transfer moves an aligned **64-byte cache line** covering `[addr & ~63, (addr & ~63) + 64)`.

Reading 4 bytes from a 64-byte struct wastes 60 bytes of the fetched line. Effective bandwidth drops 16x, and L1 fills with untouched fields.

## AoS, SoA, and AoSoA

Three layouts trade single-entity field locality against cross-entity contiguity:

| Layout | Memory order | Best for | Weakness |
|---|---|---|---|
| **AoS** (Array of Structures) | `x0 y0 z0 ... x1 y1 z1 ...` | touching most fields of one item | wastes cache lines on single-field loops |
| **SoA** (Structure of Arrays) | `x0 x1 x2 ... y0 y1 y2 ...` | bulk loops over 1–3 fields, SIMD | extra streams for random single-item lookup |
| **AoSoA** (tiled AoS of SoA) | tiles of `W` items in SoA | SIMD loops needing bounded locality | slightly harder indexing (`i / W`, `i % W`) |

```mem
0x0000 | AoS item 0 | p[0].x p[0].y ... p[0].name | 48 B, only 4 B of it is x
0x0030 | AoS item 1 | p[1].x p[1].y ... p[1].name | the next x is 48 B further
0x1000 | SoA line 0 | x[0] x[1] x[2] ... x[15]    | 16 floats per line, 100% used
```

In AoSoA, pick tile width `W` to match a cache line (`16` floats = 64 bytes) or an AVX2 register (`8` floats = 32 bytes). With power-of-two `W`, `i / W` and `i % W` compile to a shift and mask.

```c run
#include <stddef.h>
#include <stdio.h>
struct particle_aos { float x, y, z, vx, vy, vz; int id; char name[20]; };
struct particle_soa { float x[1024], y[1024], z[1024]; };
struct particle_tile8 { float x[8], y[8], z[8], vx[8], vy[8], vz[8]; };
int main(void) {
    size_t n = 1024;
    size_t aos_bytes = n * sizeof(struct particle_aos);
    size_t soa_x_bytes = n * sizeof(float);
    printf("%zu %zu\n", sizeof(struct particle_aos), sizeof(struct particle_tile8)); //> 48 192
    printf("%zu %zu\n", (aos_bytes + 63) / 64, (soa_x_bytes + 63) / 64); //> 768 64
    size_t i = 19;
    printf("%zu %zu\n", i / 8, i % 8); //> 2 3
}
```

Updating only `x` over 1024 particles touches 768 cache lines in AoS versus 64 in SoA, and GCC auto-vectorizes the contiguous `float` loop without gathers.

## Hot/cold splitting and struct packing

Split **hot** fields read in tight loops from **cold** fields read only on creation, errors, or display. Store cold fields in a parallel `cold[]` array sharing the same index instead of dragging labels or timestamps into every hot cache line.

Pack hot structs for size:

1. Sort fields from largest alignment to smallest to remove internal padding.
2. Narrow types where range permits (`uint32_t` or `uint16_t` instead of `size_t` or `double`).
3. Combine booleans and small tags into one bit-flags integer in leftover space.

```c run
#include <stdint.h>
#include <stdio.h>
struct item_raw { uint8_t kind; double weight; uint16_t flags; uint64_t id; char label[32]; };
struct item_hot { uint32_t id; float weight; uint16_t flags; uint8_t kind; };
struct item_cold { char label[32]; };
int main(void) {
    printf("%zu %zu %zu\n", sizeof(struct item_raw), sizeof(struct item_hot), sizeof(struct item_cold)); //> 64 12 32
    printf("%zu %zu\n", 64 / sizeof(struct item_raw), 64 / sizeof(struct item_hot)); //> 1 5
}
```

Splitting and packing raises density from 1 element per cache line to 5.

> [ub] Avoid `__attribute__((packed))` on hot arrays. Unaligned loads can split across two cache lines, and passing the address of a misaligned member to a `T *` parameter is undefined behavior.

## False sharing and alignas(64)

Two threads writing independent fields inside the same 64-byte cache line suffer **false sharing**. Cache coherence bounces exclusive line ownership between cores on every write, killing parallel scaling.

Align per-thread slots to 64 bytes with `alignas(64)`. Because `sizeof` is always a multiple of alignment, each slot gets its own cache line.

```cpp run
#include <cstdint>
#include <iostream>
struct Packed { std::uint64_t count; };
struct alignas(64) Padded { std::uint64_t count; };
int main() {
    Packed a[2]{};
    Padded b[2]{};
    auto diff_a = reinterpret_cast<std::uintptr_t>(&a[1]) - reinterpret_cast<std::uintptr_t>(&a[0]);
    auto diff_b = reinterpret_cast<std::uintptr_t>(&b[1]) - reinterpret_cast<std::uintptr_t>(&b[0]);
    std::cout << sizeof(Packed) << ' ' << diff_a << '\n'; //> 8 8
    std::cout << sizeof(Padded) << ' ' << diff_b << '\n'; //> 64 64
    std::cout << (reinterpret_cast<std::uintptr_t>(&b[0]) % 64) << '\n'; //> 0
}
```

> [c] In C17, the built-in keyword is `_Alignas(64)`; `alignas(64)` needs `#include <stdalign.h>`. Because `malloc` only guarantees `alignof(max_align_t)` (16 bytes on x86-64 Linux), heap arrays needing 64-byte alignment must use `aligned_alloc(64, bytes)` (`bytes` must be a multiple of 64 in C17).

> [cpp] In C++20, `alignas(64)` is a keyword, and `new T[n]` and `std::vector<T>` honor over-aligned `T` automatically. C++17 added `std::hardware_destructive_interference_size` in `<new>`, though GCC warns under `-Winterference-size` in headers; `alignas(64)` is explicit on x86-64.

## Indices, handles, and slot maps

On x86-64, pointers cost 8 bytes, break on `realloc` or `std::vector` growth, and cannot be saved directly to disk. Replacing pointers with 32-bit `uint32_t` indices halves link size, survives array relocation, and serializes cleanly.

Raw indices still allow the **ABA bug**: freeing slot `0` and allocating a new item at `0` lets stale indices read the wrong object. A **slot map** pairs each index with a **generation** counter in a `{idx, gen}` handle.

Each slot stores `gen`, `alive`, and a `union` holding either the live payload when active or `next_free` when dead—an embedded **free list inside slots** with zero extra memory.

```mem
slot[0] | gen=2, alive=1 | val=30         | active (stale {0,1} rejected)
slot[1] | gen=1, alive=1 | val=20         | active
slot[2] | gen=1, alive=0 | next_free=3    | free_head -> 2 -> 3 -> NONE
slot[3] | gen=1, alive=0 | next_free=NONE | tail of embedded free list
```

```c run
#include <stdint.h>
#include <stdio.h>
enum { CAP = 4 };
#define NONE UINT32_MAX
typedef struct { uint32_t idx, gen; } handle_t;
struct slot {
    uint32_t gen;
    uint8_t alive;
    union { int val; uint32_t next_free; } u;
};
struct slot_map { struct slot s[CAP]; uint32_t free_head; };
void sm_init(struct slot_map *m) {
    for (uint32_t i = 0; i < CAP; i++) {
        m->s[i].gen = 1;
        m->s[i].alive = 0;
        m->s[i].u.next_free = (i + 1 < CAP) ? i + 1 : NONE;
    }
    m->free_head = 0;
}
handle_t sm_alloc(struct slot_map *m, int val) {
    uint32_t i = m->free_head;
    if (i == NONE) return (handle_t){NONE, 0};
    m->free_head = m->s[i].u.next_free;
    m->s[i].alive = 1;
    m->s[i].u.val = val;
    return (handle_t){i, m->s[i].gen};
}
void sm_free(struct slot_map *m, handle_t h) {
    if (h.idx >= CAP || !m->s[h.idx].alive || m->s[h.idx].gen != h.gen) return;
    m->s[h.idx].alive = 0;
    m->s[h.idx].gen++;
    m->s[h.idx].u.next_free = m->free_head;
    m->free_head = h.idx;
}
int *sm_get(struct slot_map *m, handle_t h) {
    if (h.idx >= CAP || !m->s[h.idx].alive || m->s[h.idx].gen != h.gen) return NULL;
    return &m->s[h.idx].u.val;
}
int main(void) {
    struct slot_map m; sm_init(&m);
    handle_t a = sm_alloc(&m, 10), b = sm_alloc(&m, 20);
    sm_free(&m, a);
    handle_t c = sm_alloc(&m, 30);
    printf("%u:%u %u:%u\n", a.idx, a.gen, c.idx, c.gen); //> 0:1 0:2
    printf("%d %d\n", sm_get(&m, a) == NULL, *sm_get(&m, c)); //> 1 30
    printf("%d\n", *sm_get(&m, b)); //> 20
}
```

> [cpp] In C++20, switching a `union` with a non-trivial payload requires `std::construct_at` and `std::destroy_at`. Storing a trivial `uint32_t` index into a separate dense data array avoids manual lifetime calls.

## Existence-based processing and key-array sorting

Checking `if (!e.alive) continue;` inside a hot loop wastes cache lines and triggers branch mispredictions. **Existence-based processing** keeps only live items in a dense array. When order does not matter, remove dead items in O(1) via **swap-and-pop**: overwrite slot `i` with `back()` and pop.

```cpp run
#include <cstddef>
#include <iostream>
#include <vector>
struct Enemy { int id, hp; };
void kill_at(std::vector<Enemy> &alive, std::size_t i) {
    alive[i] = alive.back();
    alive.pop_back();
}
int main() {
    std::vector<Enemy> alive{{10, 5}, {20, 0}, {30, 8}, {40, 0}};
    for (std::size_t i = 0; i < alive.size(); ) {
        if (alive[i].hp <= 0) kill_at(alive, i);
        else ++i;
    }
    std::cout << alive.size() << ": " << alive[0].id << ' ' << alive[1].id << '\n'; //> 2: 10 30
}
```

Similarly, avoid sorting wide records directly. Sorting 128-byte structs copies 128 bytes per swap and fills caches with unused payloads. Sort an 8-byte `{key, idx}` array instead, then read or permute through `idx`.

```cpp run
#include <algorithm>
#include <cstdint>
#include <iostream>
#include <vector>
struct Record { int score; char payload[124]; };
struct KeyIdx { int score; std::uint32_t idx; };
int main() {
    std::vector<Record> recs{{30, "c"}, {10, "a"}, {20, "b"}};
    std::vector<KeyIdx> keys(recs.size());
    for (std::uint32_t i = 0; i < recs.size(); ++i) keys[i] = {recs[i].score, i};
    std::sort(keys.begin(), keys.end(),
              [](KeyIdx a, KeyIdx b) { return a.score < b.score; });
    std::cout << sizeof(Record) << ' ' << sizeof(KeyIdx) << '\n'; //> 128 8
    std::cout << recs[keys[0].idx].payload << ' ' << recs[keys[1].idx].payload << ' ' << recs[keys[2].idx].payload << '\n'; //> a b c
}
```

## Table-driven code, branches, and prefetching

Replace deep `if / else if` chains and dense `switch` statements with a **lookup table** indexed by enum or tag. Pure data tables shrink instruction-cache pressure and avoid indirect calls that block inlining.

```c run
#include <stdio.h>
enum tok { TOK_NUM, TOK_ID, TOK_OP, TOK_COUNT };
struct tok_meta { const char *name; unsigned char prec; unsigned char right_assoc; };
static const struct tok_meta meta[TOK_COUNT] = {
    [TOK_OP]  = {"op",  2, 1},
    [TOK_NUM] = {"num", 0, 0},
    [TOK_ID]  = {"id",  0, 0},
};
int main(void) {
    enum tok t = TOK_OP;
    printf("%s %u %u\n", meta[t].name, meta[t].prec, meta[t].right_assoc); //> op 2 1
}
```

> [cpp] C++20 supports designated initializers for struct members (`.prec = 2`) in declaration order only; out-of-order array designators (`[TOK_OP] = ...`) work in C17/C23, not in C++20.

In C23, `alignas` requires no header and `constexpr` works on static data tables just like C++20:

```c
// C23-only syntax: built-in alignas and constexpr object tables
struct worker_slot { alignas(64) unsigned long long count; };
constexpr unsigned char popcount4[16] = {
    0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4
};
```

Unpredictable data-dependent branches (`if (x[i] > limit)`) cost ~15–20 cycles per misprediction on x86-64. Either partition data so the branch stays constant per half, or use branchless arithmetic / conditional moves (`cmov` via simple ternary expressions).

Sequential and fixed-stride array loops trigger x86-64's **hardware prefetcher** automatically, while pointer chasing (`p = p->next`) stalls on every dependent load. For predictable random lookups such as `data[idx[i]]`, GCC's `__builtin_prefetch(addr, rw, locality)` can fetch a future line ahead of use when enough loop work hides DRAM latency:

```c
for (size_t i = 0; i < n; i++) {
    if (i + 8 < n) __builtin_prefetch(&data[idx[i + 8]], 0, 1);
    acc += data[idx[i]].weight;
}
```

## Measuring and when not to bother

Measure before refactoring layouts; compilers unroll, vectorize, and fold branches unexpectedly:

- `perf stat -e cycles,instructions,L1-dcache-load-misses,LLC-load-misses,branch-misses ./prog` shows whether cache or branch misses actually dominate.
- `pahole` reads DWARF debug info to print field offsets, padding holes, and cache-line splits.
- GCC `-Wpadded` flags struct padding; `-fopt-info-vec` reports vectorized loops.
- Benchmark with `-O2`/`-O3`, sweep working-set sizes across L1, L2, and DRAM, and consume outputs so dead-code elimination cannot erase the loop.

Skip AoSoA, bit packing, and slot maps when `N` fits in L1 cache, the path runs once at startup, the bottleneck is I/O or locks, or profiling shows cache misses are negligible. Simple code wins on cold paths.

## What to put in your notes

- Cache line math on x86-64 (64 bytes, `addr & ~63`): why AoS wastes bandwidth on single-field loops while SoA and AoSoA pack active fields.
- Hot/cold splitting and packing by field alignment and width; why `__attribute__((packed))` hurts hot arrays.
- False sharing: `alignas(64)` (`_Alignas` / `<stdalign.h>` and `aligned_alloc` in C17; built-in `alignas` and aligned `new` in C++20).
- Slot maps: `{idx, gen}` handles, generation checks, and the embedded `union` free list inside dead slots.
- Existence-based dense arrays (swap-and-pop) and `{key, idx}` sorting for wide structs.
- Lookup tables (`[TAG] = ...` in C vs C++20), branch misprediction vs branchless code, `__builtin_prefetch`, and `perf stat` / `pahole`.
