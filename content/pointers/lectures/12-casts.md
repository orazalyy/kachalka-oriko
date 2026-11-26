# void*, casts, strict aliasing

## void *

`void *` is an address without a type. It cannot be dereferenced, and the standard gives it no arithmetic. Any object pointer converts to `void *` and back without loss. Function pointers are not included.

```c run
#include <stdio.h>
#include <string.h>
void swap_any(void *a, void *b, size_t n) {
    unsigned char *x = a, *y = b;       // no cast needed in C
    while (n--) { unsigned char t = *x; *x++ = *y; *y++ = t; }
}
int main(void) {
    double p = 1.5, q = 2.5;
    swap_any(&p, &q, sizeof p);
    printf("%.1f %.1f\n", p, q); //> 2.5 1.5
}
```

Generic code in C is built like this: `void *` + element size + functions. Element number `i` is at the address `(char *)base + i * size`.

## Casts in C++

| Cast | What for | Check |
|---|---|---|
| `static_cast` | `void *` → `T *`, down a hierarchy unchecked, numbers | at compile time |
| `dynamic_cast` | down and across a polymorphic hierarchy | at run time, `nullptr` on failure |
| `const_cast` | remove or add `const`/`volatile` | — |
| `reinterpret_cast` | unrelated pointers, pointer ↔ integer | almost none |
| `(T)x` | the first suitable one of the above | hides the intent |

```cpp run
#include <iostream>
struct A { virtual ~A() = default; };
struct B : A { int v = 7; };
struct C : A {};
int main() {
    A *a = new B;
    if (B *b = dynamic_cast<B *>(a)) std::cout << b->v << '\n'; //> 7
    std::cout << (dynamic_cast<C *>(a) == nullptr) << '\n';     //> 1
    delete a;
}
```

With multiple inheritance, `static_cast` **changes the address**: the second base is not at the start of the object. `reinterpret_cast` does not adjust the address and gives a wrong pointer.

```cpp run
#include <iostream>
struct X { int x = 1; }; struct Y { int y = 2; };
struct Z : X, Y {};
int main() {
    Z z;
    Y *y = &z;                                      // shifted by 4 bytes
    std::cout << (reinterpret_cast<char *>(y) - reinterpret_cast<char *>(&z)) << '\n'; //> 4
    std::cout << (static_cast<Z *>(y) == &z) << '\n'; //> 1
    std::cout << y->y << '\n';                        //> 2
}
```

## Strict aliasing

The rule: an object may be accessed only through an expression of a **compatible type**. The compiler assumes that `int *` and `float *` do not point to the same place, and reorders accesses.

Access is allowed through:

- the same type with any `const`/`volatile`;
- the signed or unsigned version of the same type (`int` and `unsigned`);
- a structure or union containing such a type;
- `char`, `unsigned char`, and in C++ also `std::byte` (`signed char` in C only);
- in C++, a base class of the object.

> [ub] `float f = 1.0f; int i = *(int *)&f;` is UB, even if the sizes match and it "works".

Correct ways to look at the bits:

```cpp run
#include <bit>
#include <cstdint>
#include <cstring>
#include <iostream>
int main() {
    float f = 1.0f;
    std::uint32_t a;
    std::memcpy(&a, &f, sizeof a);            // C and C++, compiles to a single instruction
    auto b = std::bit_cast<std::uint32_t>(f); // C++20
    std::cout << std::hex << a << ' ' << (a == b) << '\n'; //> 3f800000 1
}
```

In C, reinterpreting through a `union` is allowed; in C++ reading the inactive member is UB.

The `char *` exception is one-way: you may look at an `int` through `char *`; you may not look at a `char` array through `int *`.

`-fno-strict-aliasing` turns the rule off in GCC and Clang; the Linux kernel is built this way.

## Why this gives different results

```c
int f(int *i, float *f) {
    *i = 1;
    *f = 0.0f;
    return *i;    // the compiler may return 1 without reading memory
}
```

If you pass the same address with a cast, you get 0 at `-O0` and 1 at `-O2`. Both results are "right": the program contains UB.

## Alignment when casting

```c run ub
#include <stdio.h>
#include <stdint.h>
int main(void) {
    unsigned char buf[8] = {0, 1, 0, 0, 0, 0, 0, 0};
    uint32_t *p = (uint32_t *)(buf + 1);  // the address may not be a multiple of 4
    uint32_t *q = (uint32_t *)(buf + 2);  // one of the two certainly is not
    printf("%u\n", *p + *q);
}
```

Binary data (files, network) is parsed with `memcpy` or by assembling bytes. Assembling bytes also does not depend on the machine's byte order:

```c run
#include <stdio.h>
#include <stdint.h>
uint32_t read_le32(const unsigned char *p) {
    return (uint32_t)p[0] | (uint32_t)p[1] << 8 | (uint32_t)p[2] << 16 | (uint32_t)p[3] << 24;
}
int main(void) {
    unsigned char b[] = {0xff, 0x78, 0x56, 0x34, 0x12};
    printf("%x\n", read_le32(b + 1)); //> 12345678
}
```

The cast `(uint32_t)p[3]` is needed: otherwise `unsigned char` is promoted to `int`, and the shift by 24 may reach the sign bit.

## Pointers and integers

`uintptr_t` from `<stdint.h>` can hold any object pointer. Guarantee: `(void *)(uintptr_t)p == p`. Uses: checking alignment, hashing, tags in the low bits.

```c run
#include <stdio.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
int main(void) {
    int *p = malloc(sizeof *p);
    printf("%d\n", (uintptr_t)p % _Alignof(max_align_t) == 0); //> 1
    uintptr_t tagged = (uintptr_t)p | 1u;         // the low bits are free
    int *back = (int *)(tagged & ~(uintptr_t)1);
    printf("%d %d\n", (int)(tagged & 1), back == p); //> 1 1
    free(p);
}
```

You cannot use `int` for an address: on 64 bits half of it is lost.

## Provenance

In the language model a pointer is more than a number. It remembers **which object** it was derived from (provenance). Two pointers with the same address may not be equivalent: through a pointer derived from `a` you may not access `b`, even if `a + 1` numerically equals `&b`. The compiler uses this when optimizing.

```c
int a = 1, b = 2;
int *p = &a + 1;
if (p == &b) *p = 10;   // UB, even if the comparison is true
```

## Common initial sequence

The address of a structure equals the address of its first field, and casting both ways is legal. Inheritance in C rests on this: `struct sockaddr` and `sockaddr_in`, `struct shape` and `struct rect` from the previous chapter.

## What to put in your notes

- What you can and cannot do with `void *`.
- The C++ cast table; why the C-style cast is worse.
- The address shift with multiple inheritance.
- The strict aliasing rule and the list of exceptions.
- `memcpy` / `bit_cast` instead of a cast; `union` in C and C++.
- `read_le32` from memory and why it needs the casts.
- `uintptr_t`, tags in the low bits.
- What provenance is, the example with `a` and `b`.
