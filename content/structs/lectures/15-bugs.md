# Bugs, tools and summary

## Initialization, padding, and copies

Leaving a structure member uninitialized makes reading it undefined behavior. Even when every named member is assigned, padding bytes between fields hold indeterminate values. Hashing a structure with `memcmp` or writing it straight to a file or socket leaks stack data and breaks equality.

```mem
0x00 | tag   | 0x01 | 1 byte
0x01 | [pad] | 0x?? | 3 indeterminate padding bytes
0x04 | id    | 0x2a | 4 bytes (little-endian int)
```

```c run
#include <stdio.h>
#include <string.h>
struct hdr { char tag; int id; };
int main(void) {
    struct hdr a, b;
    memset(&a, 0, sizeof a);
    memset(&b, 0, sizeof b);
    a.tag = 1; a.id = 42;
    b.tag = 1; b.id = 42;
    printf("%zu %d\n", sizeof(struct hdr), memcmp(&a, &b, sizeof a) == 0); //> 8 1
}
```

> [c] In C17, `{0}` initializes named members and `{}` is a syntax error; C23 adds `{}` and requires zeroing padding for empty initializers, while assignment field-by-field still leaves padding indeterminate.

> [cpp] In C++20, `T{}` for an aggregate initializes the members and promises nothing about padding. `T()` for a class with an implicit default constructor zero-initializes the object first, padding included. With a user-provided constructor, padding is left alone.

Structure assignment in C is always a shallow copy of every member (padding need not be copied). If a field owns a heap allocation, copying the struct creates two owners and a double `free`. In C++, follow the rule of zero: hold resources in `std::unique_ptr`, `std::vector`, or `std::string`, so generated copies and moves stay safe.

Keeping a pointer into a dynamic array of structs fails when the array grows and moves in memory.

```cpp run ub
#include <iostream>
#include <vector>
struct Item { int id; double w; };
int main() {
    std::vector<Item> v;
    v.reserve(2);
    v.push_back({1, 2.5});
    Item *p = &v[0];
    v.resize(1000);
    std::cout << p->id << '\n';
}
```

Reallocate before taking element pointers, or store integer indices instead of raw pointers.

## Alignment, aliasing, and flexible arrays

Packing a struct with `__attribute__((packed))` removes padding, placing multi-byte fields at unaligned addresses. Taking the address of a packed member creates an unaligned pointer; dereferencing it is UB on x86-64 and crashes on strict-alignment targets.

```c
struct __attribute__((packed)) raw { char kind; int seq; };
void bad(struct raw *r) {
    int *p = &r->seq; // -Waddress-of-packed-member: unaligned pointer
    *p = 7;           // UB
}
```

Copy the bytes out with `memcpy` using `offsetof` so no unaligned `int *` is formed.

```c run
#include <stddef.h>
#include <stdio.h>
#include <string.h>
struct __attribute__((packed)) frame { char kind; int seq; };
int main(void) {
    struct frame f = {'A', 1024};
    int seq;
    memcpy(&seq, (const char *)&f + offsetof(struct frame, seq), sizeof seq);
    printf("%zu %d\n", sizeof f, seq); //> 5 1024
}
```

Two struct types with identical fields are still distinct, unrelated types in both C and C++. Casting a pointer from one struct type to another and dereferencing it violates strict aliasing.

```c run
#include <stdio.h>
#include <string.h>
struct point { int x, y; };
struct vec2  { int a, b; };
int main(void) {
    struct point p = {3, 4};
    struct vec2 v;
    memcpy(&v, &p, sizeof v);
    printf("%d %d\n", v.a, v.b); //> 3 4
}
```

Flexible array members (`data[]`) must be allocated with `sizeof *p + n * sizeof p->data[0]`, never `sizeof *p + n`. Forgetting the element size leaves too few bytes and causes a heap overflow.

```c run ub
#include <stdlib.h>
struct packet { int len; int data[]; };
int main(void) {
    struct packet *p = malloc(sizeof *p + 3);
    if (!p) return 1;
    p->len = 3;
    p->data[0] = 7;
    free(p);
}
```

> [cpp] Flexible array members are a C99/C17/C23 feature and are not standard C++20; GCC accepts them only as an extension. Use `std::vector` or a `std::span` over a separate buffer in C++.

## Unions, enums, and bit-fields

A raw union does not track which member holds the current value.

> [c] In C17 and C23, reading an inactive union member reinterprets its object representation (safe unless it forms a trap representation or violates bounds).

> [cpp] In C++20, reading any member other than the active one is undefined behavior. Use `std::bit_cast` for type punning and `std::variant` for sum types.

```cpp run
#include <iostream>
#include <variant>
int main() {
    std::variant<int, double> v = 3.5;
    if (auto *p = std::get_if<int>(&v)) std::cout << *p << '\n';
    else std::cout << "not int\n"; //> not int
    try {
        std::cout << std::get<int>(v) << '\n';
    } catch (const std::bad_variant_access &) {
        std::cout << "bad access\n"; //> bad access
    }
}
```

Enumerations differ in range rules across C and C++:
- In C17, an `enum` has an implementation-defined integer type (under GCC on x86-64, `unsigned int` if all enumerators are non-negative, otherwise `int`). Any value of that underlying type fits.
- C23 and C++20 allow a fixed underlying type (`enum mode : uint8_t`), making ABI size explicit.
- In C++20, assigning a value outside the minimal bit-range of an unscoped `enum` without a fixed underlying type is UB (for enumerators `0..2`, valid range is `0..3`; `4` is UB).

```c
// C23 / C++20 fixed underlying type: always 1 byte
enum mode : unsigned char { MODE_READ = 1, MODE_WRITE = 2 };
```

Plain `int` in a bit-field has implementation-defined signedness in C (signed on GCC x86-64) and is always signed in C++. A 1-bit signed bit-field holds `0` and `-1`, never `1`.

```c run
#include <stdio.h>
struct flags { int sig : 1; unsigned int usig : 1; };
int main(void) {
    int one = 1;
    struct flags f = {one, 1};
    printf("%d %u %d\n", f.sig, f.usig, f.sig == 1); //> -1 1 0
}
```

Always write `signed int` or `unsigned int` explicitly on bit-fields.

## ABI, ODR, and versioning across boundaries

Two `.c` or `.cpp` files that include the same header compiled with different flags can disagree on struct layout. Common causes:
- `#pragma pack(push, 1)` active in one translation unit and not another.
- Conditional fields controlled by `#ifdef DEBUG` with mismatched `-D` flags.
- `-fshort-enums` enabled for one object file and omitted for another.

In C, mismatched struct definitions across translation units break compatibility and silently corrupt fields. In C++20, any difference violates the One Definition Rule (ODR), which is ill-formed with no diagnostic required.

Public C APIs evolve structs safely by embedding a `size` (or `version`) field set by the caller to `sizeof(struct cfg)`. The callee verifies the size before accessing newer fields.

```c run
#include <stddef.h>
#include <stdio.h>
struct cfg { size_t size; int port; int tls; };
int read_tls(const struct cfg *c) {
    if (c->size < offsetof(struct cfg, tls) + sizeof c->tls) return 0;
    return c->tls;
}
int main(void) {
    struct cfg old_caller = {offsetof(struct cfg, tls), 8080, 99};
    struct cfg new_caller = {sizeof(struct cfg), 8443, 1};
    printf("%d %d\n", read_tls(&old_caller), read_tls(&new_caller)); //> 0 1
}
```

Missing this check causes out-of-bounds reads when an older binary passes a shorter struct to a newer library.

## Compiler warnings and inspection tools

| Tool or flag | What it catches or inspects |
|---|---|
| `-Wpadded` | Reports every implicit padding hole and tail padding added by GCC |
| `-Wpacked` | Warns when `__attribute__((packed))` had no effect on layout |
| `-Waddress-of-packed-member` | Catches taking the address of an unaligned packed field |
| `-Wmissing-field-initializers` | Flags positional initializers that omit trailing struct fields |
| `pahole` | Prints exact byte offsets, bit-field positions, and cache-line holes from DWARF |
| `gdb ptype /o` | Shows offset and size of every member and padding hole inside GDB |
| ASan / UBSan | Catches FAM overflows, dangling pointers, and unaligned accesses at runtime |
| MSan (Clang) | Tracks uninitialized bits, catching reads of uninitialized padding bytes |

Compile with debug info (`-g`) to inspect layout without guessing:

```bash
gcc -g -Wpadded -Wpacked -Waddress-of-packed-member -Wmissing-field-initializers app.c
pahole ./a.out
gdb -batch -ex "ptype /o struct cfg" ./a.out
```

ASan and UBSan (`-fsanitize=address,undefined`) catch out-of-bounds FAM writes, use-after-free from reallocated struct arrays, and misaligned pointer dereferences. Neither ASan nor UBSan tracks uninitialized padding bytes; use Clang's MemorySanitizer (`-fsanitize=memory`) for that.

## Bug prevention checklist

- Order fields from largest alignment to smallest; verify with `-Wpadded` or `pahole`.
- Compare and hash member by member; serialize field by field. `memset` first is a fallback that works in practice but is not promised by the standard.
- Never take the address of a packed member; use `memcpy` with `offsetof`.
- Never cast between pointers to unrelated struct types; use `memcpy` or `std::bit_cast`.
- Allocate FAMs as `sizeof *p + n * sizeof p->data[0]`, checking for integer overflow first.
- Never keep raw pointers across operations that may `realloc` or reallocate a `std::vector`.
- Specify `signed` or `unsigned` on every bit-field; never write bare `int b : 1`.
- Pair every union with a tag (`enum` + `struct` in C, `std::variant` in C++20).
- Version public ABI structs with a leading `size` or `version` field and validate it.

## Summary tables

| Feature | C17 | C23 | C++20 |
|---|---|---|---|
| Empty initializer `{}` | Invalid | Valid, zeroes padding | Valid, padding not promised |
| Inactive union read | Type punning | Type punning | Undefined behavior |
| Fixed enum underlying type | No | Yes (`enum E : T`) | Yes (`enum E : T`) |
| Bare `int` bit-field sign | Impl-defined | Impl-defined | Always `signed` |
| Flexible array member | Standard | Standard | Non-standard extension |
| Cross-TU mismatch | UB (incompatible) | UB (incompatible) | ODR violation (IFNDR) |

| Task | Safe mechanism | Unsafe trap |
|---|---|---|
| Equality | Compare member by member | `memcmp` on a struct with padding |
| Reading packed field | `memcpy` via `offsetof` | `int *p = &packed.field` |
| Type punning bytes | `memcpy` (C/C++), `std::bit_cast` (C++20) | Cast pointer to unrelated struct |
| Tagged sum type | Tagged `struct` + `enum` | Bare `union` without tag check |
| Resource ownership | Explicit `_free` / Rule of Five or Zero | Default shallow copy |

## Self-check questions

1. Why can `memcmp(&a, &b, sizeof a)` return non-zero even when every field of `a` and `b` holds the same value?
2. Why does `sizeof(struct packet) + n` fail for `struct packet { int len; int data[]; }`?
3. What does `printf("%d\n", f.sig)` print after `f.sig = 1` on `struct { int sig : 1; }` under GCC on x86-64, and why?
4. When is reading an inactive union member valid in C17, and what replaces it in C++20?
5. Why does compiling one `.cpp` file with `#pragma pack(1)` and another without it cause silent corruption instead of a linker error?
6. Which sanitizer catches unaligned packed-member dereferences, and which catches reading uninitialized padding?

## What to put in your notes

- Why `memcmp` is unreliable with padding, and why `memset` first is only a practical fallback.
- Safe packed access (`memcpy` + `offsetof`) and the FAM allocation formula.
- The strict aliasing rule for unrelated structs vs `memcpy` / `std::bit_cast`.
- C17/C23 vs C++20 table: unions, enums, bit-field signedness, `{}` initialization, FAMs, ODR.
- Versioned struct check with `size` and `offsetof`.
- Compiler flags (`-Wpadded`, `-Wpacked`, `-Waddress-of-packed-member`, `-Wmissing-field-initializers`), `pahole`, `gdb ptype /o`, and which sanitizer catches each bug.
