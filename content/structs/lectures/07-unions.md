# Unions

## Storage sharing, size and alignment

A `union` overlays all of its non-static data members at the same starting address. Every member has offset `0`, and the address of the union equals the address of each member.

The alignment of a union is the strictest (largest) alignment among its members. Its size is at least the size of its largest member, rounded up to a multiple of the union's alignment.

This rounding matters when a union contains an array. In `union Box` below, `bytes` needs `5` bytes with alignment `1`, while `word` needs `4` bytes with alignment `4`. In an array `union Box arr[2]`, `arr[1].word` must still sit at a 4-byte boundary, so the compiler pads `union Box` to `8` bytes.

```mem
0x00 | bytes[0..3] / word | 4 B | shared 4-byte storage
0x04 | bytes[4]           | 1 B | 5th byte of bytes
0x05 | (tail padding)     | 3 B | rounds sizeof to multiple of 4
```

```c run
#include <stdalign.h>
#include <stdint.h>
#include <stdio.h>

union Box {
    uint8_t bytes[5];
    uint32_t word;
};

int main(void) {
    union Box b = {.word = 0};
    printf("%d %d\n", (void *)&b == (void *)b.bytes, (void *)&b == (void *)&b.word); //> 1 1
    printf("%zu %zu\n", sizeof(b), alignof(union Box)); //> 8 4
}
```

> [note] In C17, `alignof` comes from `<stdalign.h>` (the core keyword is `_Alignof`). In C23 and C++20, `alignof` is a built-in keyword.

## Initialization and the active member

Without a designator, brace initialization initializes the **first** declared member of the union. A designated initializer selects any single member by name (available since C99 and added in C++20).

```c run
#include <stdio.h>

union Value {
    int i;
    double d;
    char tag[4];
};

int main(void) {
    union Value a = {42};
    union Value b = {.d = 2.5};
    printf("%d %.1f\n", a.i, b.d); //> 42 2.5
    a.d = 7.5;
    printf("%.1f\n", a.d); //> 7.5
}
```

> [cpp] In C++20, a union initializer may contain at most one designated initializer, and it cannot mix designated and positional elements.

Empty braces `{}` behave differently across standards:

```c
union Value c17 = {0}; // C17: initializes first member i to 0; tail bytes beyond i are not guaranteed zero
union Value c23 = {};  // C23: zero-initializes the entire object representation, including tail padding
```

In C++20, `Value cpp = {};` initializes the first member from empty braces (value-initialization), so a scalar first member becomes `0`; bytes beyond the first member are not guaranteed to be zero. If you need every byte of an uninitialized C17 union cleared before writing a smaller member, call `memset(&u, 0, sizeof(u))`.

At any point during execution, at most one member of a union holds a valid value. That member is the **active member**. Writing to another member switches the active member and overwrites the shared storage from offset `0`.

## Reinterpretation in C vs. undefined behavior in C++

C and C++ treat reading an inactive union member fundamentally differently.

| Operation | C17 / C23 | C++20 |
|---|---|---|
| Read inactive member (`u.u` after `u.f = ...`) | Well-defined reinterpretation (unless trap or uninitialized bytes) | Undefined behavior |
| Empty braces `U u = {};` | C17: non-standard GNU extension; C23: zero-initializes all bytes | Value-initializes the first member |
| Non-trivial class members | N/A | Allowed; manual lifetime management required |

In **C17 and C23**, reading a member other than the one last stored reinterprets the raw object representation (bytes) as the type of the read member. On x86-64 Linux, fixed-width integers such as `uint32_t` use all 32 bits for their value and have no padding bits or trap representations, so reading `float` bits through `uint32_t` is valid.

```c run
#include <stdint.h>
#include <stdio.h>

union FloatBits {
    float f;
    uint32_t u;
};

int main(void) {
    union FloatBits x = {.f = -2.5f};
    printf("0x%08x\n", (unsigned)x.u); //> 0xc0200000
}
```

Even in C, three byte-level hazards cause undefined behavior during union reinterpretation:

- **Trap representations**: a bit pattern that is not a valid value of the target type. On x86-64, `_Bool` (`bool`) occupies 1 byte, and only `0` and `1` are valid value representations. Writing `2` into a `uint8_t` member and reading the `_Bool` member reads a trap representation and triggers UB.
- **Uninitialized tail bytes**: if you assign a 1-byte member `u.c = 1` in an uninitialized 4-byte union and then read `u.i`, bytes 1 through 3 hold indeterminate values. Treat reading them as a bug: the value is at best unspecified, and in some cases (an automatic union whose address is never taken) the behavior is undefined.
- **Struct padding**: if a union holds a struct with internal padding bytes, copying that struct need not preserve padding bytes; reading those offsets through another member yields unspecified values.

> [cpp] In **C++20**, accessing any inactive union member is **undefined behavior** (except for the common initial sequence rule below). GCC permits union type-punning at runtime as a language extension, **but** rejects reading an inactive member during `constexpr` evaluation. Do not use unions for type punning in C++.

## Endian inspection

Because C permits reinterpreting a `uint32_t` as a `uint8_t[4]`, a union directly exposes machine byte order. On x86-64 Linux (little-endian), the least significant byte sits at offset `0x00`.

```mem
0x00 | b[0] | 0x04 | least significant byte
0x01 | b[1] | 0x03 | byte 1
0x02 | b[2] | 0x02 | byte 2
0x03 | b[3] | 0x01 | most significant byte
```

```c run
#include <stdint.h>
#include <stdio.h>

union Endian {
    uint32_t u;
    uint8_t b[4];
};

int main(void) {
    union Endian e = {.u = 0x01020304u};
    printf("%02x %02x %02x %02x\n", e.b[0], e.b[1], e.b[2], e.b[3]); //> 04 03 02 01
}
```

When you only need to query endianness without inspecting individual bytes, prefer compile-time standard facilities: `std::endian::native` (`<bit>`) in C++20 and `__STDC_ENDIAN_NATIVE__` (`<stdbit.h>`) in C23.

## Portable type punning: memcpy and std::bit_cast

In both C and C++, `memcpy` is the portable way to reinterpret bits without violating C++'s active-member rule or strict aliasing. It copies the object representation into a separate destination object of the target type. Under `-O2`, GCC compiles a fixed-size `memcpy` between scalars into a single register transfer with zero function call overhead.

C++20 adds `std::bit_cast<To>(from)` in `<bit>`. It requires `sizeof(To) == sizeof(From)` and both types to be trivially copyable. Unlike `memcpy`, `std::bit_cast` returns by value, avoids creating an uninitialized destination variable, and works in `constexpr` contexts.

```cpp run
#include <bit>
#include <cstdint>
#include <cstring>
#include <iostream>

int main() {
    constexpr float f = 1.5f;
    constexpr std::uint32_t bits = std::bit_cast<std::uint32_t>(f);

    std::uint32_t raw = 0;
    std::memcpy(&raw, &f, sizeof(raw));

    std::cout << std::hex << bits << ' ' << raw << '\n'; //> 3fc00000 3fc00000
}
```

## Aliasing and the common initial sequence rule

In C, union type-punning is only valid when the memory access goes **through the union** (`u.i` or `up->i`). If you take pointers to two differently typed members (`int *pi = &u.i; float *pf = &u.f;`) and dereference both, strict aliasing allows the compiler to assume `pi` and `pf` never refer to the same value. Keep the access anchored to the union expression, or use `memcpy`.

Both C17/C23 and C++20 provide one explicit exception where reading an inactive member is standard and well-defined: the **common initial sequence (CIS)** rule.

If a union contains multiple structs (in C++, **standard-layout** structs) that share an identical leading sequence of member types, alignments, and bit-field widths, you may inspect any member of that common prefix through any of those struct members, regardless of which struct is currently active.

```cpp run
#include <iostream>

struct Header { int kind; int size; };
struct TextMsg { int kind; int size; const char *text; };
struct NumMsg { int kind; int size; double val; };

union Packet {
    Header hdr;
    TextMsg txt;
    NumMsg num;
};

int main() {
    Packet p{.num = {2, 16, 3.14}};
    std::cout << p.hdr.kind << ' ' << p.txt.size << '\n'; //> 2 16
}
```

This rule lets C and C++ code read a shared tag or header field without tracking a separate outer discriminant. It applies only to reading the common prefix; accessing fields after the common prefix still requires the matching struct to be active.

## Unions in structs, anonymous unions, and array views

Pairing a discriminant `tag` with a `union` inside a `struct` is the classic C pattern for a sum type (covered in detail in the next chapter). To avoid repeating an intermediate member name (`t.payload.code`), both C17/C23 and C++20 support **anonymous unions**: an unnamed union inside a struct (or at local scope in C++) whose members are promoted directly into the enclosing scope.

> [cpp] In C++, an anonymous union cannot define member functions or have `private` or `protected` members. At namespace scope, it must be declared `static`.

A common systems idiom combines an anonymous struct with an array inside a union to give both named and indexed views of the same coordinates or register block:

```c run
#include <stdio.h>

union Vec3 {
    struct { float x, y, z; };
    float v[3];
};

struct Transform {
    int id;
    union {
        int code;
        union Vec3 pos;
    };
};

int main(void) {
    struct Transform t = {.id = 1, .pos = {.v = {1.0f, 2.0f, 3.0f}}};
    t.pos.v[1] += 5.0f;
    printf("%d %.1f %.1f\n", t.id, t.pos.y, t.pos.v[1]); //> 1 7.0 7.0
}
```

> [c] Anonymous **structs** (such as `struct { float x, y, z; };` inside `union Vec3`) are standard in C11, C17, and C23. In C++20, anonymous structs are a non-standard extension supported by GCC (`-std=gnu++20`), Clang, and MSVC, not ISO C++.

When using a struct-and-array view, verify with `_Static_assert` (or `static_assert`) that the struct has no internal padding between fields (`sizeof(union Vec3) == 3 * sizeof(float)`), and remember that in ISO C++, reading `.y` after writing `.v[1]` violates the active-member rule.

## Non-trivial members in C++

Since C++11, a union may contain members with non-trivial constructors, destructors, or copy/move operations, such as `std::string` or `std::vector`. Because a bare union does not record which member is active, the compiler cannot know which member to construct, copy, or destroy. As a result, any special member function that is non-trivial in at least one member is **implicitly deleted** on the union unless you define it yourself.

```cpp bad
#include <string>

union Bad {
    int i;
    std::string s;
};

int main() {
    Bad b; // error: Bad::Bad() and Bad::~Bad() are deleted
}
```

To use non-trivial members, wrap the union in a class or struct that stores a tag and manages object lifetimes manually:

1. **Construct** an inactive non-trivial member in-place using placement `new` (`new (&s) std::string(str);` from `<new>`) or C++20 `std::construct_at(&s, str)` (`<memory>`). Never assign `s = str;` while `s` is inactive: assignment assumes an already constructed `std::string` and will corrupt or free uninitialized memory.
2. **Destroy** an active non-trivial member explicitly before switching to another member and in the enclosing destructor, using `std::destroy_at(&s)` or `s.~basic_string()`.
3. **Switch to a trivial scalar**: in C++20, assigning to a trivial member (`i = 42;`) implicitly begins its lifetime after the previous member has been destroyed.

```cpp run
#include <iostream>
#include <memory>
#include <new>
#include <string>

struct Cell {
    enum Kind { INT, STR } kind;
    union {
        int i;
        std::string s;
    };

    Cell(int x) : kind(INT), i(x) {}
    Cell(const char *str) : kind(STR) { new (&s) std::string(str); }
    ~Cell() {
        if (kind == STR) std::destroy_at(&s);
    }

    void set_str(const char *str) {
        if (kind == STR) {
            s = str;
        } else {
            std::construct_at(&s, str);
            kind = STR;
        }
    }

    void set_int(int x) {
        if (kind == STR) std::destroy_at(&s);
        i = x;
        kind = INT;
    }
};

int main() {
    Cell c(10);
    c.set_str("union");
    std::string word = c.s;
    c.set_int(42);
    std::cout << word << ' ' << c.i << '\n'; //> union 42
}
```

> [note] In C++, a union still cannot hold reference members, cannot have virtual functions, and cannot be a base class or inherit from another class.

## What to put in your notes

- Size and alignment of a union, and why a union with `uint8_t[5]` and `uint32_t` has size `8`.
- Initialization rules: positional (first member), designated, C17 `{0}` vs. C23 `{}` vs. C++20 `{}`.
- C reinterpretation vs. C++ active-member UB; trap representations (`_Bool`) and uninitialized tail bytes.
- Why `memcpy` and C++20 `std::bit_cast` are the portable ways to inspect or convert bit patterns.
- How strict aliasing treats union accesses vs. pointers taken to individual members.
- The common initial sequence rule and standard-layout structs.
- Anonymous unions (standard in C and C++) vs. anonymous structs (standard in C, GNU extension in C++).
- Manual lifetime steps for non-trivial members in C++: `std::construct_at` / placement `new`, `std::destroy_at`, and destructor dispatch by tag.
