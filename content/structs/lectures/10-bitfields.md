# Bit-fields

A bit-field packs an integer member of a `struct` or `union` into an exact number of bits. Bit-fields reduce memory usage in large tables and compact descriptors, but their memory layout is implementation-defined and they behave differently from normal objects in expressions, pointers, and concurrent code.

## Declaration, width, and allowed types

A bit-field is declared as `type name : width;`, where `width` is a constant integer expression greater than or equal to `0`. A named bit-field cannot have width `0`.

Allowed base types differ between C and C++:

- **C17**: portably allows `_Bool`, `signed int`, `unsigned int`, and `int`. Other integer types are implementation-defined extensions; GCC with `-std=gnu17` also accepts `char`, `short`, `long`, `long long`, fixed-width integers such as `uint8_t`, and enums.
- **C23**: makes `bool` a keyword and adds `_BitInt(N)` and `unsigned _BitInt(N)` for bit-fields.
- **C++20**: allows any integral type (`bool`, `char`, `short`, `int`, `long`, `long long`, fixed-width types) and any enumeration type (`enum` and `enum class`).

> [c] In C17 and C23, `width` must not exceed the bit-width of the declared type: `unsigned x : 33;` is a compile error on 32-bit `int`.

> [cpp] In C++20, `width` may exceed the bit-width of the declared type (`unsigned x : 40;`). The extra bits are unused padding bits that do not hold value bits.

The declared type controls both the size of the storage unit and the struct's alignment.

```c run
#include <stdio.h>
#include <stdint.h>

struct pkt_int {
    unsigned type : 3;
    unsigned flags : 5;
};

struct pkt_u8 {
    uint8_t type : 3;
    uint8_t flags : 5;
};

int main(void) {
    struct pkt_int a = {5, 19};
    printf("%d %d %zu\n", a.type, a.flags, sizeof a); //> 5 19 4
    printf("%zu\n", sizeof(struct pkt_u8)); //> 1
}
```

In C23, `_BitInt` lets you express exact-width storage without relying on compiler extensions for `uint8_t` bit-fields:

```c
// C23 only
struct header {
    unsigned _BitInt(12) tag : 12;
    bool valid : 1;
};
```

## Signedness of plain int

A plain `int` bit-field has different guarantees in C and C++.

> [c] In C17 and C23, whether `int x : 3;` is signed or unsigned is implementation-defined. On x86-64 Linux with GCC, plain `int` bit-fields are signed (range `-4` to `3`), matching the System V AMD64 ABI.

> [cpp] In C++20, a plain `int` bit-field is always signed (`signed int`).

Write `signed int` or `unsigned int` explicitly whenever sign matters. A 1-bit `signed int flag : 1;` on two's complement systems only holds `0` and `-1`, never `1`.

## Layout, straddling, and GCC x86-64 rules

The C and C++ standards leave bit-field layout implementation-defined:
- Bit ordering within a storage unit (least significant bit first vs most significant bit first).
- Whether a bit-field may straddle a storage-unit boundary.
- The alignment and size of the enclosing storage unit.

On x86-64 Linux, GCC follows the **System V AMD64 ABI**:
1. Bits are allocated from least significant bit (`bit 0`) upward within each byte and storage unit.
2. Adjacent bit-fields pack together if the next field fits completely inside a single naturally aligned unit of its declared type (`sizeof(T)` bytes aligned to `alignof(T)`).
3. **No straddling**: if the remaining bits in the current unit are fewer than the field's width, the field skips to the start of the next aligned unit of its type.
4. The alignment of the struct is the maximum alignment of its members' declared types, where unnamed bit-fields (including zero-width ones) do not count, and `sizeof` is rounded up to a multiple of that alignment.

For `struct straddle { unsigned a : 20; unsigned b : 20; };`, `b` needs 20 bits while only 12 bits remain in the first 4-byte `unsigned int` unit, so `b` starts at byte 4:

```mem
0x00..0x03 | bits 0..19  | a (20 bits) | 12 bits left in first unit
0x00..0x03 | bits 20..31 | padding     | b (20 bits) cannot straddle
0x04..0x07 | bits 32..51 | b (20 bits) | starts at next 4-byte unit
0x04..0x07 | bits 52..63 | padding     | tail padding to 8 bytes
```

```c run
#include <stdio.h>

struct straddle {
    unsigned a : 20;
    unsigned b : 20;
};

struct tight {
    unsigned a : 4;
    unsigned b : 4;
};

struct separated {
    unsigned a : 4;
    unsigned : 0;
    unsigned b : 4;
};

int main(void) {
    printf("%zu %zu %zu\n", sizeof(struct straddle), sizeof(struct tight), sizeof(struct separated)); //> 8 4 8
}
```

## Unnamed and zero-width bit-fields

An **unnamed bit-field** (`unsigned : 4;`) reserves padding bits inside the layout. Those bits cannot be read, written, or named.

A **zero-width bit-field** (`unsigned : 0;`) must be unnamed. It closes the current allocation unit and forces the following bit-field to start at the next alignment boundary of the zero-width field's type (`4` bytes for `unsigned int`). In `struct separated` above, `unsigned : 0;` prevents `b` from packing after `a` and doubles `sizeof` from `4` to `8`.

Zero-width bit-fields are also the standard way to split adjacent bit-fields into separate memory locations for multithreaded access.

## No address, no sizeof, and no references

Bit-fields do not sit on byte boundaries, so you cannot form a pointer to a bit-field or measure one with compile-time layout operators:
- `&s.field` is ill-formed.
- Arrays of bit-fields do not exist.
- `sizeof(s.field)`, `alignof`/`_Alignof` on a bit-field, and `offsetof(S, field)` are all ill-formed.

```c bad
struct flags {
    unsigned ready : 1;
    unsigned error : 1;
};

int main(void) {
    struct flags f = {1, 0};
    unsigned *p = &f.ready;      // error: cannot take address of bit-field
    (void)sizeof(f.ready);       // error: sizeof applied to a bit-field
    (void)p;
}
```

> [cpp] In C++, you cannot bind a non-`const` reference (`unsigned &r = f.ready;`) to a bit-field. A `const` reference (`const unsigned &r = f.ready;`) compiles, because C++ creates a temporary copy of the value and binds `r` to that temporary instead of the field.

## Overflow on assignment and integer promotion

Assigning an out-of-range value to an **unsigned** bit-field wraps modulo 2^w in both C and C++. For a 3-bit unsigned field, `10` becomes `10 mod 8 = 2`.

Assigning an out-of-range value to a **signed** bit-field is implementation-defined in C17/C23; on GCC x86-64, it keeps the low `w` two's-complement bits (`5`, which is `0b101` in 3 bits, becomes `-3`). In C++20, two's-complement modulo-2^w conversion is guaranteed by the standard.

```c run
#include <stdio.h>

struct nums {
    unsigned u : 3;
    signed int s : 3;
    int plain : 3;
};

int main(void) {
    int ten = 10, five = 5;
    struct nums n = {0, 0, -1};
    n.u = ten;
    n.s = five;
    printf("%d %d %d\n", n.u, n.s, n.plain); //> 2 -3 -1
}
```

Reading a bit-field in an expression triggers **integer promotion**, which surprises people who assume an `unsigned` bit-field stays unsigned. In both C and C++, if `int` can represent every value of the bit-field, the bit-field promotes to **signed `int`** even if it was declared `unsigned`. Only when `int` cannot hold all values (such as `unsigned : 32`) does it promote to `unsigned int`.

```c run
#include <stdio.h>

struct bits {
    unsigned small : 3;
    unsigned full  : 32;
};

int main(void) {
    struct bits b = {1, 1};
    printf("%d %d\n", b.small - 2 < 0, b.full - 2 < 0); //> 1 0
    printf("%d\n", ~b.small); //> -2
}
```

> [note] Because `b.small` promotes to `int`, `b.small - 2` evaluates to `-1` and `~b.small` produces `-2` instead of `6`. Always mask back to the field width after bitwise `~` or arithmetic if you only want the low bits.

## bool bit-fields

In C17 (with `<stdbool.h>`), C23, and C++20, a 1-bit `bool` (`_Bool`) bit-field converts any nonzero assigned value to `1` (`true`). By contrast, a 1-bit `unsigned` bit-field reduces the assigned value modulo `2`, so assigning `2` stores `0`.

```c run
#include <stdbool.h>
#include <stdio.h>

struct flags {
    bool b : 1;
    unsigned u : 1;
};

int main(void) {
    int two = 2;
    struct flags f = {0, 0};
    f.b = two;
    f.u = two;
    printf("%d %d\n", f.b, f.u); //> 1 0
}
```

> [c] A `_Bool` or `bool` bit-field cannot have width greater than `1` in C17 or C23. In C++20, `bool b : 4;` is valid; the extra 3 bits are padding, and the field still holds only `false` or `true`.

## Initialization

Positional brace initialization fills named bit-fields in declaration order and skips unnamed bit-fields. Designated initializers (`.field = value`) may appear in any order in C17/C23, while C++20 requires them to follow declaration order.

> [cpp] C++20 added default member initializers for bit-fields (`unsigned mode : 3 = 2;`). C has no default member initializers.

```cpp run
#include <iostream>

struct Config {
    unsigned mode : 3 = 2;
    unsigned : 5;
    unsigned level : 4 = 7;
};

int main() {
    Config a;
    Config b{5, 9};
    Config c{.mode = 1};
    const unsigned &ref = c.mode;
    c.mode = 6;
    std::cout << a.mode << ' ' << a.level << '\n'; //> 2 7
    std::cout << b.mode << ' ' << b.level << '\n'; //> 5 9
    std::cout << ref << ' ' << c.mode << '\n';     //> 1 6
}
```

Notice `ref` stays `1` after `c.mode = 6;` because `ref` bound to a temporary copy, not to the bit-field inside `c`.

## Concurrency and adjacent bit-fields

Under the C11/C17/C23 and C++11/C++20 memory models, a contiguous sequence of non-zero-width bit-fields forms a **single memory location**. Because CPUs cannot write a 3-bit slice without loading and storing the surrounding word, writing `s.a` compiles to a read-modify-write of the whole storage unit.

> [ub] If Thread 1 writes `s.a` while Thread 2 reads or writes an adjacent bit-field `s.b` in the same memory location without synchronization, the program has a **data race** (undefined behavior).

A bit-field cannot be `std::atomic` in C++, and in C whether an `_Atomic` bit-field is allowed is implementation-defined; GCC rejects it. To access two bit-fields concurrently from different threads without a mutex, insert a zero-width bit-field between them to split them into distinct memory locations:

```c
struct shared {
    unsigned a : 4;
    unsigned : 0;   // ends the first memory location
    unsigned b : 4; // starts a separate memory location
};
```

## Wire formats and volatile registers

**Never use bit-fields for network packets or binary file formats.** Bit order reverses between little-endian and big-endian ABIs, straddling and alignment rules vary across compilers, and padding bits inside a struct may hold uninitialized garbage when written directly with `write` or `memcpy`. Instead, read and write fixed-width integers (`uint32_t`, `uint16_t`), convert byte order explicitly, and extract fields with shifts and masks.

**Be careful with `volatile` bit-field structs on memory-mapped hardware (MMIO) registers:**
- **Access width is unspecified**: modifying a single bit-field may emit a 1-byte, 4-byte, or 8-byte bus transaction depending on compiler optimization. Many hardware peripherals fault or drop writes unless accessed at exact 32-bit width.
- **Hidden read-modify-write**: assigning one bit-field reads the entire register, modifies those bits, and writes the whole word back. On write-1-to-clear (W1C) or read-to-clear status registers, that accidentally clears unrelated flags.
- **ABI-dependent bit order**: the compiler's bit-field layout does not have to match the hardware datasheet.

For MMIO registers, access a `volatile uint32_t` directly using explicit masks so every read and write is a single known-width operation.

## Bit-fields vs explicit bitmasks

| Aspect | Bit-fields | Explicit masks (`uint32_t` with `&` and shifts) |
|---|---|---|
| Read/write syntax | `s.mode = 3` (concise) | `(w & ~MASK)` plus shifted value |
| Multi-field updates | One field at a time | Combine or clear several flags in one instruction |
| Dynamic bit index | Not possible | `(w >> i) & 1u` |
| Binary/wire portability | Implementation-defined | Exact and portable |
| Atomics and MMIO | Unsafe (no atomic bit-fields in GCC, implicit RMW) | Safe with `std::atomic` or `volatile uint32_t` |
| Address and `sizeof` | Not addressable | Normal integer object |

Use bit-fields for compact in-memory structs that never leave the process; use explicit masks for wire formats, hardware registers, atomic flags, and dynamic bit sets.

## What to put in your notes

- Syntax and allowed types in C17, C23 (`_BitInt`, `bool`), and C++20 (any integral/enum type, width > type width allowed).
- Plain `int` bit-fields: implementation-defined signedness in C, always signed in C++.
- System V AMD64 / GCC x86-64 rules: LSB-first allocation, no straddling across aligned storage units, `unsigned : 0;` aligns to the next unit.
- Operations forbidden on bit-fields: `&`, `sizeof`, `alignof`, `offsetof`, arrays, non-`const` references in C++.
- Integer promotion trap: `unsigned : 3` promotes to signed `int` (`s.a - 2` can be negative; `~s.a` flips the sign bit).
- `bool : 1` clamps nonzero to `1`, whereas `unsigned : 1` wraps modulo `2`.
- Adjacent bit-fields share one memory location (concurrent access is a data race unless separated by `: 0;`).
- Why wire formats and `volatile` MMIO registers should use `uint32_t` with explicit masks instead of bit-fields.
