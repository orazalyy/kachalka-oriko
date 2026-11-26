# Layout: offsets, padding, alignment

A structure is rarely just the sum of its field sizes. CPUs read memory in aligned chunks, and C and C++ guarantee that every member sits at an address divisible by its alignment. To satisfy that guarantee, the compiler inserts unused **padding** bytes inside and at the end of structures.

## Offsets and internal padding

On x86-64 Linux (SysV AMD64 ABI), fundamental types have fixed sizes and alignments:

| Type | Size | Alignment |
|---|---|---|
| `char`, `bool` | 1 | 1 |
| `short` | 2 | 2 |
| `int`, `float` | 4 | 4 |
| `long`, `long long`, `double`, pointers | 8 | 8 |
| `long double` | 16 | 16 |

The compiler places members in declaration order using three rules:

1. The first member starts at offset `0`.
2. Each next member with alignment `A` is placed at the smallest offset `>= cursor` divisible by `A`. Skipped bytes are **internal padding**.
3. The alignment of the structure is the maximum alignment of all its members (unless raised by an alignment specifier).

```c run
#include <stddef.h>
#include <stdio.h>
struct packet { char tag; int id; short flags; };
int main(void) {
    size_t s = sizeof(struct packet), a = _Alignof(struct packet);
    printf("%zu %zu %zu %zu %zu\n", s, a, offsetof(struct packet, tag),
        offsetof(struct packet, id), offsetof(struct packet, flags)); //> 12 4 0 4 8
}
```

```mem
+0  | tag   | 1 byte  | char, align 1
+1  | (pad) | 3 bytes | align id to multiple of 4
+4  | id    | 4 bytes | int, align 4
+8  | flags | 2 bytes | short, align 2
+10 | (pad) | 2 bytes | tail padding to multiple of 4
```

## Tail padding and arrays

Rule 4 finishes `sizeof`: the total size of a structure is rounded up to the smallest multiple of the structure's alignment. Any bytes added after the last member are **tail padding**.

Tail padding exists because of arrays. Elements of `struct item arr[N]` must sit contiguously in memory with no gaps between them. If `arr[0]` is aligned to `A`, then `arr[1]` at `base + sizeof(struct item)` is aligned to `A` only when `sizeof(struct item)` is a multiple of `A`.

```c run
#include <stddef.h>
#include <stdio.h>
struct item { int a; char b; };
int main(void) {
    struct item arr[3];
    ptrdiff_t stride = (char *)&arr[1] - (char *)&arr[0];
    printf("%zu %td %zu\n", sizeof(struct item), stride, sizeof(arr)); //> 8 8 24
}
```

Padding bytes hold indeterminate values. Never compare structures with `memcmp`; two objects with identical field values can differ in their padding bytes.

## Worked layout examples

Compute `sizeof` and offsets by tracking a running byte cursor:

**Example A:** `struct S1 { char a; double d; short s; char b; };`
- `a` (`char`, size 1, align 1): offset `0`, cursor becomes `1`.
- `d` (`double`, size 8, align 8): next multiple of `8` is `8` (`7` bytes internal padding at `1..7`). `d` sits at `8..15`, cursor becomes `16`.
- `s` (`short`, size 2, align 2): `16` is divisible by `2`. `s` sits at `16..17`, cursor becomes `18`.
- `b` (`char`, size 1, align 1): offset `18`, cursor becomes `19`.
- Struct alignment is `max(1, 8, 2, 1) = 8`. Round `19` up to a multiple of `8`: `sizeof(struct S1) == 24` (`5` bytes tail padding at `19..23`).

```mem
+0  | a     | 1 byte  | offset 0
+1  | (pad) | 7 bytes | internal padding before double
+8  | d     | 8 bytes | offset 8
+16 | s     | 2 bytes | offset 16
+18 | b     | 1 byte  | offset 18
+19 | (pad) | 5 bytes | tail padding to multiple of 8
```

**Example B:** `struct S2 { short s[3]; int i; char c; };`
- `s` (`short[3]`, size 6, align 2): offset `0..5`, cursor becomes `6`.
- `i` (`int`, size 4, align 4): next multiple of `4` is `8` (`2` bytes padding at `6..7`), `i` sits at `8..11`, cursor becomes `12`.
- `c` (`char`, size 1, align 1): offset `12`, cursor becomes `13`.
- Struct alignment is `max(2, 4, 1) = 4`. Round `13` up to a multiple of `4`: `sizeof(struct S2) == 16` (`3` bytes tail padding at `13..15`).

## Reordering members

Sorting members in descending order of alignment removes internal padding and minimizes tail padding.

```c run
#include <stdio.h>
struct messy { char a; double d; char b; };
struct tidy  { double d; char a; char b; };
int main(void) {
    printf("%zu %zu\n", sizeof(struct messy), sizeof(struct tidy)); //> 24 16
}
```

In `messy`, `d` forces 7 bytes of internal padding after `a` and `b` forces 7 bytes of tail padding, totaling 24 bytes. In `tidy`, `a` and `b` pack together after `d`, leaving only 6 bytes of tail padding and saving 8 bytes per object.

> [note] Do not blindly reorder fields when layout is dictated by a hardware register map, a binary protocol, or cache-line locality where keeping hot fields together matters more than saving a few bytes.

## Arrays inside structs and nested structs

An array member `T buf[N]` has size `N * sizeof(T)` and alignment `alignof(T)`, **not** `N * sizeof(T)`. Thus `char buf[16]` only requires 1-byte alignment.

A nested struct member `struct inner` brings its own `alignof(struct inner)` and `sizeof(struct inner)`. Crucially, `inner`'s tail padding stays reserved: later members of the outer struct cannot be placed inside `inner`'s tail padding.

```c run
#include <stddef.h>
#include <stdio.h>
struct inner { int x; char y; };
struct outer { char tag; struct inner in; char buf[3]; };
int main(void) {
    size_t si = sizeof(struct inner), oi = offsetof(struct outer, in);
    size_t ob = offsetof(struct outer, buf), so = sizeof(struct outer);
    printf("%zu %zu %zu %zu\n", si, oi, ob, so); //> 8 4 12 16
}
```

Even though `in.y` ends at byte `4 + 5 = 9`, `buf` starts at offset `12`, leaving `in`'s 3 bytes of tail padding (`9..11`) untouched.

> [c] An empty struct `struct empty {};` is invalid in standard C (GCC accepts it as an extension with size `0`).

> [cpp] In C++, an empty struct has `sizeof >= 1` (`1` on x86-64) so distinct objects have distinct addresses. In C++20, marking an empty member `[[no_unique_address]]` allows it to occupy `0` bytes inside an enclosing struct.

## Inspecting layout with offsetof

`offsetof(type, member)` from `<stddef.h>` (C) or `<cstddef>` (C++) is a compile-time constant expression of type `size_t` giving the byte offset of `member` within `type`. It accepts nested members (`in.x`) and array elements (`buf[2]`), and it is **forbidden on bit-fields**.

> [c] In C, `offsetof` works on any `struct` or `union` type.

> [cpp] In C++20, `offsetof` is guaranteed only for **standard-layout** types (no virtual functions, no mixed `public`/`private` non-static data members, and data members in only one class of an inheritance hierarchy). Using it on non-standard-layout types triggers `-Winvalid-offsetof` in GCC.

```cpp run
#include <cstddef>
#include <iostream>
#include <type_traits>
struct Empty {};
struct Pair { int a; double b; };
static_assert(sizeof(Empty) >= 1);
static_assert(std::is_standard_layout_v<Pair>);
static_assert(offsetof(Pair, b) == 8);
int main() {
    std::cout << sizeof(Empty) << ' ' << sizeof(Pair) << ' ' << alignof(Pair) << '\n'; //> 1 16 8
}
```

## Alignment specifiers: _Alignof, _Alignas, alignas

To query or increase alignment:
- **C17**: `_Alignof(type)` queries alignment; `_Alignas(N)` or `_Alignas(type)` raises it. `<stdalign.h>` defines convenience macros `alignof` and `alignas`. Standard `_Alignof` takes a type name, not an expression (GCC accepts expressions as an extension).
- **C23**: `alignof` and `alignas` are built-in keywords directly.
- **C++20**: `alignof` and `alignas` are built-in keywords; do not include `<stdalign.h>`.

`alignas(N)` / `_Alignas(N)` requires `N` to be a power of two (or `0`, which is ignored). It can only **increase** alignment; requesting an alignment smaller than the member's natural alignment is a compile error. It cannot be applied to a `typedef`, function parameter, or bit-field.

> [c] In C17 and C23, `_Alignas` / `alignas` is placed on a member or variable declaration (`struct s { _Alignas(16) int x; };`), not between `struct` and its tag name.

> [cpp] In C++20, `alignas` can be placed either on a member or directly after `struct` (`struct alignas(16) S { int x; };`).

C23 syntax using the built-in keywords directly:

```c
#include <stddef.h>
struct record {
    alignas(16) unsigned char key[16];
    int value;
};
static_assert(alignof(struct record) == 16);
static_assert(sizeof(struct record) == 32);
static_assert(offsetof(struct record, value) == 16);
```

## Over-aligned types and dynamic allocation

Fundamental alignment on x86-64 Linux is `alignof(max_align_t)` (`16` bytes). A type with alignment greater than `16`—such as `alignas(64)` to isolate cache lines and prevent false sharing—is **over-aligned**.

> [ub] Standard `malloc` only guarantees alignment up to `alignof(max_align_t)` (16 bytes). Placing a 64-byte-aligned struct in memory returned by `malloc` and dereferencing it is undefined behavior if the address is not divisible by 64.

In C17/C23, allocate over-aligned objects with `aligned_alloc(alignment, size)` from `<stdlib.h>` and release them with `free()`. Pass a power-of-two `alignment` and a `size` that is a multiple of `alignment` (`sizeof` of an over-aligned struct already is). Stack variables are aligned automatically by the compiler.

```c run
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
struct cache_line { _Alignas(64) int count; };
int main(void) {
    struct cache_line *p = aligned_alloc(_Alignof(struct cache_line), sizeof(*p));
    p->count = 7;
    printf("%zu %zu %d %d\n", _Alignof(struct cache_line),
        sizeof(struct cache_line), (uintptr_t)p % 64 == 0, p->count); //> 64 64 1 7
    free(p);
}
```

In C++20, `new`, `delete`, and `std::make_unique` are alignment-aware: for any type with alignment exceeding `__STDCPP_DEFAULT_NEW_ALIGNMENT__` (`16` on x86-64 GCC), `new` automatically calls `operator new(std::size_t, std::align_val_t)`.

```cpp run
#include <cstdint>
#include <iostream>
#include <memory>
struct alignas(64) Aligned { int x = 42; };
static_assert(alignof(Aligned) == 64);
static_assert(sizeof(Aligned) == 64);
int main() {
    auto p = std::make_unique<Aligned>();
    std::cout << (reinterpret_cast<std::uintptr_t>(p.get()) % 64 == 0) << ' ' << p->x << '\n'; //> 1 42
}
```

## Packing structs and its dangers

When modeling a wire header or memory-mapped register block, you can disable padding with compiler extensions:
- `__attribute__((packed))` (GCC/Clang) sets the struct's alignment to `1` and removes all internal and tail padding.
- `#pragma pack(push, N)` ... `#pragma pack(pop)` caps each member's alignment at `min(natural_align, N)`. Always pair `push` with `pop`, or the packing leaks to every declaration and included header that follows.

Direct access `h.len` on a packed struct emits unaligned load/store instructions safely. The danger comes from **taking the address of a packed member**.

> [ub] Assigning `int *p = &h.len` strips away the `packed` attribute and produces a misaligned `int *`. Dereferencing `*p` is undefined behavior: UBSan aborts, strict-alignment CPUs crash with `SIGBUS`, and x86-64 loses atomicity and pays extra cycles across cache-line splits.

```c run ub
#include <stdio.h>
struct __attribute__((packed)) hdr { char tag; int len; };
struct wrapper { int anchor; struct hdr h; };
int main(void) {
    struct wrapper w = {0, {'A', 100}};
    int *p = &w.h.len;       // address is 4n + 1, misaligned for int
    printf("%d\n", *p);      // UB: misaligned load
}
```

To extract a field from a packed struct without forming a misaligned typed pointer, copy its bytes into an aligned local variable with `memcpy`:

```c run
#include <stddef.h>
#include <stdio.h>
#include <string.h>
struct __attribute__((packed)) hdr { char tag; int len; };
int main(void) {
    struct hdr h = {'A', 1024};
    int len;
    memcpy(&len, (const char *)&h + offsetof(struct hdr, len), sizeof(len));
    printf("%zu %c %d\n", sizeof(h), h.tag, len); //> 5 A 1024
}
```

## Locking layout with static_assert

Never assume a layout holds across refactors or targets—verify it at compile time:
- **C17**: `_Static_assert(expr, "msg");` (or `static_assert` via `<assert.h>`), requiring a string literal message.
- **C23 and C++20**: `static_assert(expr);` is a keyword and the message is optional.

Check `sizeof`, `alignof`, and critical `offsetof` values together so missing `#pragma pack(pop)` or accidental reordering fails the build immediately.

## ABI stability

A struct's `sizeof` and member `offsetof` values are compiled directly into caller machine code as constants. If a shared library inserts a field in the middle, reorders members, widens `int` to `long`, or changes `alignas`, old binaries silently read the wrong offsets with no linker error.

To keep an ABI stable across releases:
- Hide the struct behind an opaque pointer (or C++ Pimpl) so callers never depend on its layout.
- If the struct must be public, reserve explicit padding fields, append new fields only at the end, or embed a `size` / `version` field initialized by the caller.

## 32-bit vs 64-bit layout

Moving between 32-bit x86 Linux (ILP32, i386 SysV ABI) and 64-bit x86-64 Linux (LP64) changes both sizes and struct alignments:

| Type | 32-bit x86 Linux (size / struct align) | 64-bit x86-64 Linux (size / struct align) |
|---|---|---|
| `long`, `void *`, `size_t` | 4 / 4 | 8 / 8 |
| `long long`, `double` | 8 / 4 | 8 / 8 |
| `long double` | 12 / 4 | 16 / 16 |

Two consequences follow:
- `struct P { char c; double d; };` is `12` bytes on 32-bit x86 Linux (`3` bytes padding, alignment `4`) vs `16` bytes on 64-bit x86-64 Linux (`7` bytes padding, alignment `8`).
- `struct Q { int tag; void *ptr; };` is `8` bytes with `0` padding on 32-bit vs `16` bytes with `4` bytes internal padding on 64-bit.

Never persist or transmit raw `struct` memory across architectures without fixed-width types (`uint32_t`, `uint64_t`) and explicit serialization.

## What to put in your notes

- The four layout rules: offset `0`, align each member, struct alignment is `max`, round `sizeof` up to a multiple of struct alignment.
- Why tail padding exists (arrays) and why `memcmp` on structs fails.
- Reordering members from largest alignment to smallest; why arrays inside structs have alignment `alignof(T)`, not `N * sizeof(T)`.
- `offsetof` rules: no bit-fields; C allows any struct/union, C++20 requires standard-layout.
- `_Alignas` / `alignas` rules and C17 vs C23 vs C++20 syntax; `aligned_alloc` vs C++20 alignment-aware `new`.
- Why `&packed.member` is UB and how `memcpy` + `offsetof` avoids it.
- `static_assert` on `sizeof`, `alignof`, `offsetof`; ILP32 vs LP64 differences for `long`, pointers, `double`, `long double`.
