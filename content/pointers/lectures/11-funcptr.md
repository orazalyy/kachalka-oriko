# Pointers to functions and to members

## A function has an address too

A function's machine code lives in `.text`. A function pointer stores the entry address and knows the signature.

```c run
#include <stdio.h>
int add(int a, int b) { return a + b; }
int mul(int a, int b) { return a * b; }
int main(void) {
    int (*op)(int, int) = add;       // & is optional
    printf("%d\n", op(3, 4));        //> 7
    op = &mul;
    printf("%d\n", (*op)(3, 4));     //> 12
    printf("%d\n", (***op)(3, 4));   //> 12
}
```

A function name in an expression turns into a pointer, just as an array turns into a pointer to its element. So `add`, `&add` and even `***add` work: dereferencing gives a function, which turns into a pointer again.

The parentheses are required: `int *op(int, int)` declares a function returning `int *`.

What you cannot do: arithmetic, `sizeof` of a function, conversion to `void *` in standard C (POSIX allows it, otherwise `dlsym` would not work; in C++ it is conditionally supported).

> [ub] Calling a function through a pointer with an incompatible signature is UB. You may cast the pointer type back and forth, but you may only call through the original type.

## typedef and using

```c
typedef int (*binop)(int, int);     // pointer to a function
typedef int binop_f(int, int);      // function type; a pointer to it: binop_f *
```

```cpp
using binop = int (*)(int, int);
```

Without an alias, a function returning a function pointer looks like this: `int (*choose(char c))(int, int)`. With one: `binop choose(char c)`.

## Jump tables

```c run
#include <stdio.h>
typedef double (*fn)(double, double);
static double add(double a, double b) { return a + b; }
static double sub(double a, double b) { return a - b; }
static double mul(double a, double b) { return a * b; }
static const struct { char sym; fn f; } ops[] = {{'+', add}, {'-', sub}, {'*', mul}};
static fn lookup(char c) {
    for (size_t i = 0; i < sizeof ops / sizeof ops[0]; i++)
        if (ops[i].sym == c) return ops[i].f;
    return NULL;
}
int main(void) {
    const char *line = "+-*";
    for (const char *p = line; *p; ++p) printf("%.0f ", lookup(*p)(6, 2));
    printf("\n"); //> 8 4 12
}
```

Instead of a `switch` you get a table of data: an operation can be added without touching the code. Interpreters, state machines and interrupt handlers do this.

## Callbacks and context

`qsort` receives a comparator:

```c run
#include <stdio.h>
#include <stdlib.h>
int by_int(const void *a, const void *b) {
    int x = *(const int *)a, y = *(const int *)b;
    return (x > y) - (x < y);       // no overflow
}
int main(void) {
    int v[] = {5, -1, 3};
    qsort(v, 3, sizeof *v, by_int);
    printf("%d %d %d\n", v[0], v[1], v[2]); //> -1 3 5
}
```

`return x - y` overflows for large values, for example `INT_MIN` and 1.

A function pointer carries no data. So a good API takes a pair: a function and a `void *` context.

```c run
#include <stdio.h>
void each(const int *a, size_t n, void (*f)(int, void *), void *ctx) {
    for (size_t i = 0; i < n; i++) f(a[i], ctx);
}
static void add_to(int x, void *ctx) { *(long *)ctx += x; }
int main(void) {
    int a[] = {1, 2, 3};
    long sum = 0;
    each(a, 3, add_to, &sum);
    printf("%ld\n", sum); //> 6
}
```

## Objects in C: a method table

```c run
#include <stdio.h>
struct shape;
struct shape_ops { double (*area)(const struct shape *); const char *(*name)(void); };
struct shape { const struct shape_ops *ops; };
struct rect { struct shape base; double w, h; };
static double rect_area(const struct shape *s) {
    const struct rect *r = (const struct rect *)s;  // base is the first field
    return r->w * r->h;
}
static const char *rect_name(void) { return "rect"; }
static const struct shape_ops rect_ops = {rect_area, rect_name};
int main(void) {
    struct rect r = {{&rect_ops}, 3, 4};
    struct shape *s = &r.base;
    printf("%s %.0f\n", s->ops->name(), s->ops->area(s)); //> rect 12
}
```

This is exactly how a C++ compiler implements virtual functions: the object holds a hidden `vptr` that points to the class's `vtable`. The call `p->f()` is two memory loads and an indirect jump. `file_operations` in the Linux kernel is built the same way.

## Lambdas and function pointers

A lambda with no captures implicitly converts to a function pointer. One with captures does not: it has to store data somewhere.

```cpp run
#include <functional>
#include <iostream>
int apply(int (*f)(int), int x) { return f(x); }
int main() {
    std::cout << apply([](int x) { return x * x; }, 5) << '\n'; //> 25
    auto f = +[](int x) { return x + 1; };   // unary plus gives a pointer
    std::cout << f(1) << '\n';               //> 2
    int k = 10;
    std::function<int(int)> g = [k](int x) { return x + k; };
    std::cout << g(1) << '\n';               //> 11
}
```

| Way | Data | Inlining | Cost |
|---|---|---|---|
| function pointer | no | usually no | indirect call |
| template parameter | yes | yes | code size |
| `std::function` | yes | no | indirect call, possibly the heap |
| `std::function_ref` (C++26) | reference | no | indirect call |

That is why `std::sort` with a lambda is usually faster than `qsort`: the comparator is inlined.

## Overloading and noexcept

The name of an overloaded function is ambiguous by itself and needs a target type: `static_cast<double (*)(double)>(std::sin)`. Since C++17 `noexcept` is part of the type: `void (*)() noexcept` implicitly converts to `void (*)()`, but not the other way.

## Pointer to member

`int T::*` is not an address but "which field inside `T`". It is usually implemented as an offset. To apply it you need an object.

```cpp run
#include <iostream>
#include <functional>
struct P { int x, y; int sum() const { return x + y; } };
int main() {
    P a{3, 4}; P *pa = &a;
    int P::*field = &P::y;
    std::cout << a.*field << ' ' << pa->*field << '\n';      //> 4 4
    int (P::*method)() const = &P::sum;
    std::cout << (a.*method)() << ' ' << (pa->*method)() << '\n'; //> 7 7
    std::cout << std::invoke(&P::sum, a) << '\n';            //> 7
    std::cout << sizeof field << ' ' << sizeof method << '\n';    //> 8 16
}
```

A pointer to a method takes 16 bytes in the Itanium ABI: an address or vtable index plus an adjustment to `this`. The parentheses in `(a.*method)()` are required. A null pointer to a field is stored as -1, because offset 0 is valid.

`&P::sum` for a static method is an ordinary function pointer. A pointer to member converts from base class to derived, the opposite direction compared to ordinary pointers.

## What to put in your notes

- The syntax, the reading table, typedef and using.
- Why `f`, `&f`, `*f` give the same thing.
- A table of operations instead of a switch.
- A comparator with no overflow; the "function + context" pattern.
- A vtable by hand in C and how it relates to virtual functions.
- Which lambdas convert to a pointer and why.
- `.*` and `->*`, the size of a pointer to a method.
