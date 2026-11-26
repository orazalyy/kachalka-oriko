# Flexible array members and variable-size records

## Flexible array members

A structure normally has a fixed size known at compile time. When a header needs a variable-length payload in the same heap block, C99 introduced the **flexible array member** (FAM): an unbounded array as the last member of a `struct`.

```c run
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>

struct vec {
    size_t len;
    int data[];              // flexible array member
};

int main(void) {
    size_t n = 4;
    struct vec *v = malloc(sizeof *v + n * sizeof v->data[0]);
    if (!v) return 1;
    v->len = n;
    for (size_t i = 0; i < n; i++) v->data[i] = (int)(i * 10);
    printf("%zu %d %d\n", v->len, v->data[0], v->data[3]); //> 4 0 30
    free(v);
}
```

Standard C (C17/C23) enforces four rules on a FAM:

- It must be in a `struct`, never a `union`.
- It must be the **last** member of that `struct`.
- There must be **at least one named member** before it.
- A `struct` with a FAM cannot be an array element, and in standard C it cannot be a member of another `struct` (GCC allows nested FAM structs only as a GNU extension).

> [cpp] Standard C++20 has **no** flexible array members. `int data[];` is accepted by GCC and Clang only as a GNU extension and fails under `-pedantic-errors`.

## Size, offsetof, and tail padding

`sizeof` ignores FAM elements, because their count is unknown at compile time, but it still includes:

1. Any internal padding needed to align the FAM.
2. Any **tail padding** needed to round `sizeof(struct s)` up to the struct's alignment.

Because of rule 2, `offsetof(struct s, fam)` can be **smaller** than `sizeof(struct s)`. On x86-64, when a `uint64_t` and a `uint32_t` precede a `uint8_t` FAM:

```mem
0x00..0x07 | a       | uint64_t | align 8, size 8
0x08..0x0b | b       | uint32_t | align 4, size 4
0x0c       | c[0]    | uint8_t  | offsetof(c) == 12, sits in tail padding
0x0d..0x0f | pad     | ...      | tail padding to align 8; sizeof == 16
```

Since `uint8_t` has alignment 1, `c[0]` starts at offset 12, inside the 4 bytes of tail padding that round `sizeof` to 16. When a wider FAM follows a narrower field, padding goes *before* the FAM and `offsetof` equals `sizeof`.

```c run
#include <stdalign.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>

struct tail_pad {
    uint64_t a;
    uint32_t b;
    uint8_t c[];
};

struct pre_pad {
    int n;
    double d[];
};

int main(void) {
    printf("%zu %zu %zu\n", sizeof(struct tail_pad), offsetof(struct tail_pad, c), alignof(struct tail_pad)); //> 16 12 8
    printf("%zu %zu %zu\n", sizeof(struct pre_pad), offsetof(struct pre_pad, d), alignof(struct pre_pad)); //> 8 8 8
}
```

Never allocate fewer than `sizeof(struct s)` bytes. For `n = 1` on `struct tail_pad`, `offsetof(..., c) + 1` is 13 bytes, less than `sizeof(struct tail_pad)` (16); zeroing or assigning `*p` via `sizeof *p` would overflow. Allocate `sizeof *p + n * sizeof p->fam[0]`, or `max(sizeof *p, offsetof(...) + n * sizeof p->fam[0])`.

## Allocation and overflow checks

A naive `malloc(sizeof *b + n * sizeof b->data[0])` can overflow `size_t`. Because unsigned arithmetic wraps modulo `2^64`, an oversized `n` wraps to a small byte count; `malloc` succeeds and writing `n` elements overflows the heap buffer.

Check `n` against `SIZE_MAX` before multiplying:

```c run
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

struct buf {
    size_t len;
    uint64_t data[];
};

static struct buf *buf_new(size_t n) {
    struct buf *b = NULL;
    if (n > (SIZE_MAX - sizeof *b) / sizeof b->data[0]) return NULL;
    b = malloc(sizeof *b + n * sizeof b->data[0]);
    if (b) b->len = n;
    return b;
}

int main(void) {
    struct buf *ok = buf_new(3);
    struct buf *bad = buf_new(SIZE_MAX / 4);
    printf("%d %d\n", ok != NULL, bad == NULL); //> 1 1
    free(ok);
}
```

> [c] C23 adds `<stdckdint.h>` with `ckd_mul` and `ckd_add`, which return `true` on overflow instead of wrapping.

```c
// C23 checked allocation size
#include <stdckdint.h>
size_t payload = 0, total = 0;
if (ckd_mul(&payload, n, sizeof b->data[0]) ||
    ckd_add(&total, sizeof *b, payload)) {
    return NULL;
}
```

## Legacy hacks: [1] and [0]

Before C99 added `T data[];`, C code used two pre-standard patterns:

```c
struct old_one  { size_t len; int data[1]; }; // C89 "struct hack"
struct old_zero { size_t len; int data[0]; }; // GNU C extension
```

| Form | Standard | `sizeof` includes | `n = 0` allocation | Bounds / UB status |
|---|---|---|---|---|
| `T data[1]` | C89 | 1 element + tail pad | Needs `n ? n - 1 : 0` | Indexing `i >= 1` is UB |
| `T data[0]` | GNU extension | Header + tail pad only | Natural (`n = 0` works) | Non-standard (`-pedantic` warns) |
| `T data[]` | C99 / C17 / C23 | Header + tail pad only | Natural (`n = 0` works) | Standard, optimizer-friendly |

> [ub] With `int data[1]`, accessing `p->data[i]` for `i >= 1` exceeds the declared bound of `1`. Under `-fstrict-flex-arrays=3` and bounds sanitizers, `data[1]` is out-of-bounds UB. Use `[]` in all new C code.

## Copying and initialization

Struct assignment `*b = *a` copies only `sizeof *a` bytes — the fixed header — and leaves trailing elements untouched. In standard C17 and C23, FAM elements also cannot appear in a brace initializer such as `{ 2, {10, 20} }` (GCC accepts that only as an extension).

To copy a FAM object, ensure `b` has enough capacity and `memcpy` the header plus all elements.

```c run
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

struct msg {
    size_t len;
    int items[];
};

static size_t msg_bytes(size_t n) {
    return sizeof(struct msg) + n * sizeof(int);
}

int main(void) {
    struct msg *a = malloc(msg_bytes(2));
    struct msg *b = malloc(msg_bytes(2));
    if (!a || !b) return 1;
    a->len = 2; a->items[0] = 10; a->items[1] = 20;
    b->len = 0; b->items[0] = 99; b->items[1] = 99;

    *b = *a;                                      // copies header only
    printf("%zu %d\n", b->len, b->items[0]);      //> 2 99

    memcpy(b, a, msg_bytes(a->len));              // copies header and elements
    printf("%zu %d %d\n", b->len, b->items[0], b->items[1]); //> 2 10 20
    free(a);
    free(b);
}
```

## The counted_by attribute

Outside the function that called `malloc`, the compiler does not know how many elements `p->payload` holds. GCC 15+ and Clang 18+ support `__attribute__((counted_by(member)))` so `_FORTIFY_SOURCE`, `__builtin_dynamic_object_size`, and `-fsanitize=bounds` can check FAM bounds:

```c
// GCC 15+ / Clang 18+
struct packet {
    size_t len;
    uint8_t payload[] __attribute__((counted_by(len)));
};
```

Rules for `counted_by`:

- Assign `p->len` **before** indexing `p->payload[i]`.
- Never let `p->len` exceed the allocated element count, and keep it non-negative if signed.

## Variable-size records in a buffer

Variable-size records cannot form a C array `struct rec arr[]`, because every array element has the same size. Instead, store **length-prefixed records** in a byte buffer:

- **Packed (wire/disk) records**: fields and payload sit back-to-back with no padding. Records after the first may be unaligned.
- **Aligned in-memory records**: each record starts at an offset divisible by `alignof(struct rec)`. Rounding `offsetof(struct rec, data) + payload_bytes` up to `alignof(struct rec)` aligns the next header and guarantees a stride of at least `sizeof(struct rec)`.

> [ub] Dereferencing an unaligned `struct rec *` inside a packed buffer is UB in both C and C++ and traps under UBSan. For packed wire formats, copy headers out with `memcpy`.

For power-of-two alignment `a`, `align_up(n, a)` is `(n + a - 1) & ~(a - 1)`. With `struct rec { uint32_t tag; uint16_t len; uint8_t data[]; };`, `offsetof(data)` is 6 and `alignof(struct rec)` is 4:

```mem
0x00..0x05 | rec 0 hdr  | tag=1, len=3  | offset 0 (aligned to 4)
0x06..0x08 | rec 0 data | 'A', 'A', 'A' | 3 bytes
0x09..0x0b | pad        | ...           | align_up(6 + 3, 4) == 12
0x0c..0x11 | rec 1 hdr  | tag=2, len=2  | offset 12 (aligned to 4)
0x12..0x13 | rec 1 data | 'B', 'B'      | align_up(6 + 2, 4) == 20 total
```

Never advance with `r++`, which adds the constant `sizeof(struct rec)`. Walk by byte stride:

```c run
#include <stdalign.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

struct rec {
    uint32_t tag;
    uint16_t len;
    uint8_t data[];
};

static size_t align_up(size_t n, size_t a) {
    return (n + a - 1) & ~(a - 1);
}

static size_t rec_stride(size_t len) {
    return align_up(offsetof(struct rec, data) + len, alignof(struct rec));
}

int main(void) {
    uint8_t *buf = calloc(1, 64);
    if (!buf) return 1;

    size_t off = 0;
    uint16_t lens[2] = {3, 2};
    for (int i = 0; i < 2; i++) {
        struct rec *r = (struct rec *)(void *)(buf + off);
        r->tag = (uint32_t)(i + 1);
        r->len = lens[i];
        memset(r->data, 'A' + i, lens[i]);
        off += rec_stride(lens[i]);
    }

    for (size_t pos = 0; pos < off; ) {
        const struct rec *r = (const struct rec *)(const void *)(buf + pos);
        printf("%s[%zu:%u:%c]", pos ? " " : "", pos, r->tag, r->data[0]);
        pos += rec_stride(r->len);
    }
    printf("\n"); //> [0:1:A] [12:2:B]
    free(buf);
}
```

## Strings with headers

C strings have `O(n)` `strlen` and no stored capacity. Placing a header before `char buf[]` and returning `h->buf` (the Redis SDS pattern) gives `O(1)` length and capacity while staying compatible with `printf` and `strcmp`. Helper functions step back by `offsetof(struct hstr, buf)` to reach the header.

```c run
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

struct hstr {
    size_t len;
    size_t cap;
    char buf[];
};

static char *hstr_new(const char *s, size_t cap) {
    size_t len = strlen(s);
    if (cap < len) cap = len;
    struct hstr *h = malloc(sizeof *h + cap + 1);
    if (!h) return NULL;
    h->len = len;
    h->cap = cap;
    memcpy(h->buf, s, len + 1);
    return h->buf;
}

static struct hstr *hstr_hdr(char *s) {
    return (struct hstr *)(void *)(s - offsetof(struct hstr, buf));
}

static void hstr_free(char *s) {
    if (s) free(hstr_hdr(s));
}

int main(void) {
    char *s = hstr_new("hello", 16);
    if (!s) return 1;
    struct hstr *h = hstr_hdr(s);
    printf("%s %zu %zu\n", s, h->len, h->cap); //> hello 5 16
    hstr_free(s);
}
```

> [note] Always release these strings with `hstr_free(s)`. Calling `free(s)` passes an interior pointer and corrupts the heap.

## C++ alternatives

> [cpp] C++20 differs from C here: FAMs are non-standard, and objects with constructors or destructors require object lifetime management rather than raw `malloc`.

Usually, embed `std::vector<T>` or `std::string` and follow the Rule of Zero. When a single contiguous allocation is required, allocate aligned raw storage with `::operator new` and construct the header and trailing elements explicitly:

1. Compute the aligned trailing offset: `align_up(sizeof(Header), alignof(T))`.
2. Allocate `offset + n * sizeof(T)` bytes with `::operator new(bytes, std::align_val_t{max_align})` after an overflow check.
3. Construct the header with placement `new (mem) Header{...}` and elements with `std::uninitialized_fill_n` or `std::construct_at`. Avoid array placement `new (ptr) T[n]`, which can require an extra ABI array cookie.
4. Expose elements via `std::span<T>` and clean up with `std::destroy_n`, `p->~Header()`, and `::operator delete(raw, std::align_val_t{max_align})`.

```cpp run
#include <algorithm>
#include <cstddef>
#include <iostream>
#include <memory>
#include <new>
#include <span>

struct Packet {
    std::size_t n;
    static std::size_t align_up(std::size_t v, std::size_t a) {
        return (v + a - 1) & ~(a - 1);
    }
    static std::size_t data_offset() {
        return align_up(sizeof(Packet), alignof(double));
    }
    std::span<double> data() {
        auto *raw = reinterpret_cast<std::byte *>(this) + data_offset();
        return {std::launder(reinterpret_cast<double *>(raw)), n};
    }
};

struct PacketDeleter {
    void operator()(Packet *p) const noexcept {
        if (!p) return;
        std::destroy_n(p->data().data(), p->n);
        void *raw = p;
        p->~Packet();
        constexpr auto al = std::align_val_t{std::max(alignof(Packet), alignof(double))};
        ::operator delete(raw, al);
    }
};

std::unique_ptr<Packet, PacketDeleter> make_packet(std::size_t n, double fill) {
    constexpr std::size_t al = std::max(alignof(Packet), alignof(double));
    std::size_t off = Packet::data_offset();
    if (n > (std::size_t(-1) - off) / sizeof(double)) throw std::bad_alloc();
    void *mem = ::operator new(off + n * sizeof(double), std::align_val_t{al});
    Packet *p = new (mem) Packet{n};
    auto *arr = reinterpret_cast<double *>(static_cast<std::byte *>(mem) + off);
    std::uninitialized_fill_n(arr, n, fill);
    return std::unique_ptr<Packet, PacketDeleter>(p);
}

int main() {
    auto p = make_packet(3, 2.5);
    p->data()[1] = 7.0;
    std::cout << p->n << ' ' << p->data()[0] << ' ' << p->data()[1] << '\n'; //> 3 2.5 7
}
```

## What to put in your notes

- The four rules for C flexible array members (`T data[]`), and why `[1]` is UB and `[0]` is non-standard.
- Why `offsetof(struct s, fam)` can be smaller than `sizeof(struct s)` (tail padding) and why allocations must be at least `sizeof(struct s)` bytes.
- The overflow check `n > (SIZE_MAX - sizeof *b) / sizeof b->data[0]` (and C23 `ckd_mul` / `ckd_add`).
- Why `*b = *a` copies only the header, and why `counted_by(len)` requires setting `len` before accessing the FAM.
- The byte-stride formula `align_up(offsetof(struct rec, data) + len, alignof(struct rec))` for aligned variable-size records.
- How header-prefixed strings return `h->buf` as `char *` and free via `s - offsetof(struct hstr, buf)`.
- C++20 alternatives: `std::vector`, or `::operator new` + placement `new` + `std::destroy_n` + `std::span` for single-allocation trailing arrays.
