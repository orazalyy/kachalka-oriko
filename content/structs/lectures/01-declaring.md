# Declaring and using structures

## Tags, type names, and C namespaces

In C, `struct point { int x, y; };` does not create a type name called `point`. It creates a **tag** named `point`. Everywhere you name that type in C, you must write `struct point`.

C divides identifiers into four separate **namespaces**:

1. Label names (`goto` targets).
2. Tags of `struct`, `union`, and `enum`.
3. Members of each `struct` or `union` (each type has its own member namespace).
4. Ordinary identifiers (variables, functions, `typedef` names, `enum` constants).

Because tags, members, and ordinary identifiers live in separate namespaces, the same name can appear in all three roles without collision.

```c run
#include <stdio.h>
struct point { int point; };
int main(void) {
    int point = 10;
    struct point p = { .point = 25 };
    printf("%d %d\n", point, p.point); //> 10 25
}
```

> [cpp] In C++, `struct point { int x, y; };` injects `point` directly into the ordinary scope as a type name, so `point p;` is valid. If a variable or function named `point` is declared in the same scope, it hides the type name and you must use `struct point` (as with POSIX `stat()` and `struct stat`).

## typedef struct: pros and cons

A `typedef` adds an ordinary identifier as an alias so you can omit `struct`: `typedef struct node node; struct node { int val; node *next; };`. You can also attach an alias to a tagless definition: `typedef struct { int x, y; } point_t;`.

| Aspect | `typedef` alias | Bare `struct tag` |
|---|---|---|
| Syntax | Shorter (`node p;`) | Explicit (`struct node p;`) |
| Cost visibility | Hides that copying passes a whole aggregate | Makes copy cost obvious |
| Forward declaration | Requires keeping the tag (`typedef struct node node;`) | Works directly (`struct node;`) |
| Self-reference | Impossible in tagless `typedef struct { ... } node;` | Always works via `struct node *` |

> [note] POSIX reserves names ending in `_t`. Linux kernel style avoids struct typedefs (except opaque handles) so callers see every aggregate copy. In C++, `typedef struct point { ... } point;` is redundant because `point` is already a type name.

## Scope of tags

A tag declared at file scope is visible from its declaration to the end of the translation unit. A tag declared inside `{ ... }` has block scope and is invisible outside that block.

Writing `struct s;` declares an incomplete type that can be completed later in the same scope. Writing `struct s;` inside an inner block, however, introduces a **new** incomplete `struct s` that shadows any outer `struct s`—pointers to the inner and outer `struct s` are incompatible types.

> [c] Mentioning an undeclared `struct s` inside a function parameter list (`void f(struct s *p);`) declares `struct s` in **function prototype scope**. It will not match a `struct s` defined later at file scope. Always forward-declare `struct s;` at file scope first. In C++, a parameter list injects `s` into the enclosing namespace scope instead.

## C struct vs C++ struct

In C++, `struct` and `class` differ only in default access and base-class inheritance (`public` for `struct`, `private` for `class`). C structs hold data only.

| Feature | C17 / C23 | C++20 |
|---|---|---|
| Access control | All members public | `public` default; `private`/`protected` allowed |
| Methods & `static` members | Not allowed | Allowed |
| Default member initializers | Not allowed | Allowed (`int port = 8080;`) |
| Inheritance | Not allowed | Allowed |
| Empty `struct empty {};` | Not allowed by the ISO C grammar (GCC extension: size 0) | Valid, `sizeof(empty) == 1` |

C++ gives an empty `struct` size `1` so distinct objects in an array `Empty a[2];` have distinct addresses (`&a[0] != &a[1]`).

```cpp run
#include <iostream>
struct Empty {};
struct Config {
    int port = 8080;
    bool tls = false;
    bool is_secure() const { return tls && port == 443; }
};
int main() {
    Config c;
    c.port = 443;
    c.tls = true;
    std::cout << sizeof(Empty) << ' ' << c.is_secure() << '\n'; //> 1 1
}
```

## Member access

Use `.` on a `struct` expression and `->` on a pointer (`p->x` is `(*p).x`). Both postfix operators bind tighter than unary `*`, `&`, and `++`:

- `&p->x` is `&(p->x)` (address of field `x`).
- `++p->x` is `++(p->x)` (increments `x`, not `p`).
- `(++p)->x` advances the pointer first.
- `*p->s` is `*(p->s)` (dereferences pointer member `s`).

In memory, fields sit in declaration order (padding between them is covered in the next chapter):

```mem
0x1000 | p.x | 10   | int (4 bytes)
0x1004 | p.y | 25   | int (4 bytes)
```

Qualifiers propagate through member access: if `const struct point p = {1, 2};`, then `p.x` is `const int` and cannot be modified. Reading a member of a function return value (`make_point().x`) is valid in C and C++, though you cannot assign to it or take `&make_point().x`.

## Initialization

Positional initialization `{1, 2}` fills members in declaration order. Any omitted members in a **partial initialization** are zero-initialized recursively (`0` for numbers, `NULL` for pointers). Padding bytes are not guaranteed to be zeroed by partial initialization in C17.

When you omit `= ...` altogether, storage duration determines the initial state:

- **Static storage** (globals and `static` locals): all members are zero-initialized before `main`.
- **Automatic storage** (non-`static` locals): members hold indeterminate bytes; reading them is UB.

In ISO C17, an initializer list cannot be empty, so `{0}` is the portable idiom to zero a struct. C23 standardized `{}`, zeroing every member and padding. C++ has the same spelling, but for an aggregate `T{}` is aggregate initialization: fields with default member initializers get those values, and padding is not guaranteed to be zero. GCC accepts `{}` under `-std=gnu17` as an extension, but ISO C17 rejects it.

```c
// C23 and C++20: empty braces zero-initialize every field
struct point origin = {};
```

C99 added **designated initializers**: `.field = expr` and `[index] = expr`. In C they can appear in any order, mix with positional items (positional continues right after the designated field), nest (`.pts[1].x`), and override earlier items (the last value wins; whether an overridden expression is evaluated at all is unspecified, so keep side effects out of it).

```c run
#include <stdio.h>
struct point { int x, y; };
struct poly { int count; struct point pts[3]; };
int main(void) {
    struct poly a = {1};
    struct poly b = { .pts[1].x = 10, .pts[1].y = 20, .count = 5, .count = 2 };
    printf("%d %d %d\n", a.count, a.pts[0].x, a.pts[2].y); //> 1 0 0
    printf("%d %d %d %d\n", b.count, b.pts[0].x, b.pts[1].x, b.pts[1].y); //> 2 0 10 20
}
```

> [cpp] C++20 designated initializers have five restrictions compared to C: they must appear in declaration order, cannot mix with positional initializers, cannot use `[index]` array designators, cannot nest (write `.origin = {.x = 1}`), and cannot override an earlier field. Skipped fields use their default member initializers if present, otherwise zero.

```cpp run
#include <iostream>
struct Server {
    int port = 8080;
    int workers = 4;
    bool tls = false;
};
int main() {
    Server a{.workers = 8};
    Server b{.port = 443, .tls = true};
    std::cout << a.port << ' ' << a.workers << ' ' << a.tls << '\n'; //> 8080 8 0
    std::cout << b.port << ' ' << b.workers << ' ' << b.tls << '\n'; //> 443 4 1
}
```

## Compound literals and lifetime

In C, `(type){ initializer-list }` creates an unnamed object called a **compound literal**. It is an **lvalue**: you can take its address and mutate it unless `const`-qualified.

```c run
#include <stdio.h>
struct point { int x, y; };
void translate(struct point *p, int dx, int dy) {
    p->x += dx; p->y += dy;
}
int main(void) {
    struct point *p = &(struct point){.x = 3, .y = 4};
    translate(p, 10, -1);
    printf("%d %d\n", p->x, p->y); //> 13 3
}
```

At file scope, a compound literal has static duration. Inside a function, it has automatic duration tied to the **enclosing block** (ending at `}`, not `;`). C23 also permits `(static const struct point){3, 4}` inside functions. Dereferencing a pointer to an automatic compound literal after its block ends is UB:

```c run ub
#include <stdio.h>
struct point { int x, y; };
int main(void) {
    struct point *p;
    {
        p = &(struct point){1, 2};
    }
    printf("%d\n", p->x);
}
```

> [cpp] Standard C++ has no C compound literals (GCC allows them only as an extension). `Point{3, 4}` is a prvalue temporary whose lifetime ends at the semicolon (unless bound to a `const &` or `&&` reference), so `&Point{3, 4}` does not compile.

## Assignment and why == does not exist

`b = a` performs a shallow memberwise copy (pointer fields copy addresses, not pointed-to data). Bare arrays cannot be assigned directly (`arr1 = arr2`), but an array inside a `struct` is copied element by element:

```c run
#include <stdio.h>
struct vec4 { int v[4]; };
int main(void) {
    struct vec4 a = {{1, 2, 3, 4}};
    struct vec4 b = a;
    b.v[0] = 99;
    printf("%d %d\n", a.v[0], b.v[0]); //> 1 99
}
```

Padding bytes are not guaranteed to be preserved across struct assignment.

Neither C nor C++ provides `==` for structs by default. In C, `a == b` fails to compile:

```c bad
struct point { int x, y; };
int same(struct point a, struct point b) {
    return a == b;
}
```

Two reasons block a universal built-in `==`:
1. **Padding**: alignment gaps hold indeterminate bits, so `memcmp` can return non-zero when every field matches.
2. **Field semantics**: floats (`NaN != NaN`, `-0.0 == +0.0`), pointers (address vs pointed-to value), and unions have no single rule.

In C++20 you can opt in with `= default`, which compares members in order, ignores padding, and synthesizes `!=`:

```cpp run
#include <iostream>
struct Point {
    int x;
    char tag;
    bool operator==(const Point &) const = default;
};
int main() {
    Point a{1, 'A'}, b{1, 'A'}, c{1, 'B'};
    std::cout << (a == b) << ' ' << (a != c) << '\n'; //> 1 1
}
```

## Tagless and anonymous struct types

A **tagless** declaration `struct { int x, y; } a, b;` defines one unnamed type shared only by `a` and `b`. Repeating `struct { int x, y; } c;` creates a distinct, incompatible type: `c = a;` will not compile in C or C++.

C11 standardized **anonymous struct members**—an unnamed `struct` with no field name inside a `struct` or `union`, promoting its fields into the enclosing scope:

```c run
#include <stdio.h>
struct event {
    int kind;
    union {
        struct { int x, y; };
        struct { int code; };
    };
};
int main(void) {
    struct event e = { .kind = 1, .x = 120, .y = 240 };
    printf("%d %d %d\n", e.kind, e.x, e.y); //> 1 120 240
}
```

> [cpp] Standard C++ allows anonymous unions, not anonymous struct members, though GCC and Clang accept them in `-std=gnu++20`.

## Compatible types across translation units

In C17, redefining the same `struct tag` in one translation unit is an error. Across separate `.c` files, two `struct` types are **compatible** only if they share the same tag (or both are tagless) and, when both are complete, have the same member names in the same order, compatible member types, equal bit-field widths, and equivalent alignment specifiers. An incomplete `struct node;` in one file is compatible with the complete definition in another. C23 relaxes the single-file rule so identical redefinitions of the same tag in one translation unit are compatible.

In C++, the **One Definition Rule (ODR)** requires every translation unit defining a `struct` to use the exact same token sequence. Linkers do not check struct layouts across object files; mismatched definitions cause silent UB. Put shared definitions in one header file.

## What to put in your notes

- C's four namespaces; why `struct point` needs `struct` without a `typedef`.
- `typedef struct` trade-offs; why tagless `typedef struct { ... } node;` blocks self-reference.
- Tag scope and the C function-prototype scope trap (`void f(struct s *);`).
- C vs C++ `struct` (methods, access, default initializers, empty struct size `1` vs not allowed in ISO C).
- Member access precedence (`.` / `->` tighter than `*`, `&`, `++`) and `const` propagation.
- Designated initializers: C (any order, nested, `[i]`, override) vs C++20 (declaration order only).
- `{0}` (C17) vs `{}` (C23/C++); static zeroing vs automatic indeterminate bytes.
- C compound literals (lvalue, block lifetime) vs C++ temporaries (prvalue, expression lifetime).
- Why `==` does not exist in C (padding, float/pointer semantics) and `= default` in C++20.
- Tagless types vs anonymous struct members; cross-translation-unit compatibility and ODR.
