# const, volatile, restrict and pointers

## Four combinations

`const` can apply to **what is pointed to** and to **the pointer itself**.

| Declaration | Data through p | p itself |
|---|---|---|
| `int *p` | writable | writable |
| `const int *p` | read-only | writable |
| `int *const p` | writable | read-only |
| `const int *const p` | read-only | read-only |

Reading right to left: `int *const p` reads as "p is a constant pointer to int". `const int *p` and `int const *p` are the same thing. The rule: `const` applies to what is on its left, and if nothing is there, to what is on its right.

```c run
#include <stdio.h>
int main(void) {
    int x = 1, y = 2;
    const int *a = &x;     // we only read through a
    a = &y;                // redirecting is allowed
    int *const b = &x;     // b looks at x forever
    *b = 10;               // writing is allowed
    printf("%d %d\n", *a, *b); //> 2 10
}
```

```c bad
int main(void) {
    int x = 1;
    const int *p = &x;
    *p = 2;
    return x;
}
```

```c bad
int main(void) {
    int x = 1, y = 2;
    int *const p = &x;
    p = &y;
    return *p;
}
```

## What const really promises

`const int *p` means "**through p** I will not modify it". It does not mean the object is immutable: it can change through another pointer.

```c run
#include <stdio.h>
int main(void) {
    int x = 1;
    const int *p = &x;
    printf("%d\n", *p); //> 1
    x = 5;
    printf("%d\n", *p); //> 5
}
```

## Adding is allowed, removing is not

`T *` → `const T *` happens implicitly. The other way needs a cast, and that is almost always a sign of a bug.

> [ub] Casting away `const` and **modifying** an object that was created `const` is UB. If the object itself is not constant and `const` only appeared on the pointer, the modification is legal.

```cpp run
#include <iostream>
void legacy(char *s) { std::cout << s << '\n'; } // an old API that does not write
int main() {
    int x = 1;
    const int *p = &x;
    *const_cast<int *>(p) = 2;      // legal: x is not const
    std::cout << x << '\n';         //> 2
    const char *msg = "read only";
    legacy(const_cast<char *>(msg)); //> read only
    // const int c = 1; *const_cast<int *>(&c) = 2;  UB
}
```

## The int ** → const int ** trap

The conversion `T **` → `const T **` is forbidden. It looks odd, but otherwise you could get around `const` without a single cast:

```c
const int c = 1;
int *p;
const int **pp = &p;  // if this were allowed
*pp = &c;             // legal: const int* = const int*
*p = 2;               // modifies the constant c
```

The safe variant `T **` → `const T *const *` is allowed in C++; in C it needs a cast.

```cpp run
#include <iostream>
void print(const char *const *v, int n) {
    for (int i = 0; i < n; i++) std::cout << v[i] << ' ';
    std::cout << '\n';
}
int main() {
    char a[] = "one", b[] = "two";
    char *v[] = {a, b};
    print(v, 2); //> one two
}
```

## const in parameters

```c
size_t strlen(const char *s);        // a promise: I will not modify the string
void fill(int *out, size_t n);       // the type shows that it writes
void f(int *const p);                // a local const, the caller does not care
```

Top-level `const` (on the parameter itself) is not part of the function type: `void f(int *)` and `void f(int *const)` are one and the same function. Inner `const` is part of it, and C++ can overload on it.

The rule: if a function does not modify the data, add `const`. It is documentation, a compiler check, and it lets callers pass constant data.

## Deep and shallow const

`const` on a structure makes its fields constant, but not what those fields point to.

```cpp run
#include <iostream>
struct Box { int *data; };
int main() {
    int v = 1;
    const Box b{&v};   // b.data became int *const
    *b.data = 5;       // the data is still writable!
    std::cout << v << '\n'; //> 5
}
```

This is **shallow** constness. `std::vector` implements deep constness: a `const std::vector` hands out `const T &`. `std::unique_ptr` and `std::span` are shallow.

The method `int get() const` changes the type of `this` from `Box *` to `const Box *`. Fields marked `mutable` can still be modified.

## typedef and const

```c
typedef char *str;
const str s;      // this is char *const s, NOT const char *s
```

`const` applies to the type `str` as a whole, and `str` is a pointer. Textual substitution does not work here. For this reason it is better not to hide pointers inside a typedef.

## constexpr pointers

In C++ `constexpr int *p = &g;` makes `p` a constant pointer to `int`, and the address must be known at compile time (a static object). `constexpr const char *s = "x"` is a constant pointer to a constant character.

## volatile

`volatile int *p` tells the compiler that every read and write through `p` is a visible effect: they must not be removed, merged, or reordered among themselves. Uses:

- memory-mapped device registers: `volatile uint32_t *const UART = (volatile uint32_t *)0x40001000;`
- variables changed by a signal handler (`volatile sig_atomic_t`);
- variables between `setjmp` and `longjmp`.

> [note] `volatile` does not make access atomic and does not order threads. For threads there are `_Atomic` and `std::atomic`.

## restrict

`restrict` (C99) promises that, within this pointer's scope, an object accessed and modified through it is accessible only through it and pointers derived from it. The compiler gains the right not to re-read memory, and to vectorize.

```c run
#include <stdio.h>
void axpy(size_t n, float *restrict y, const float *restrict x, float a) {
    for (size_t i = 0; i < n; i++) y[i] += a * x[i];
}
int main(void) {
    float x[] = {1, 2, 3}, y[] = {10, 20, 30};
    axpy(3, y, x, 2.0f);
    printf("%.0f %.0f %.0f\n", y[0], y[1], y[2]); //> 12 24 36
}
```

Without `restrict` the compiler must assume that `y` and `x` may overlap. Breaking the promise is UB. Standard C++ has no `restrict`; compilers provide `__restrict`.

The difference shows in signatures: `memcpy(void *restrict, const void *restrict, size_t)`, while `memmove` has no `restrict`.

Why aliasing gets in the way of optimization:

```c
int f(int *a, int *b) {
    *a = 1;
    *b = 2;
    return *a;     // cannot be replaced by 1: what if a == b
}
```

With `int *restrict a` it can. For pointers to different types (`int *` and `float *`) the compiler may already assume they do not overlap: that is strict aliasing from chapter 12.

## What to put in your notes

- The table of four combinations and the reading rule.
- `const` on a pointer is a promise not to modify through it; the object can change in other ways.
- When casting away `const` is legal and when it is UB.
- Why there is no `int **` → `const int **`: write out the four-line example.
- Top-level `const` in parameters.
- Shallow constness.
- `typedef char *str; const str s;`.
- What `volatile` is for and what it is not; what `restrict` means.
