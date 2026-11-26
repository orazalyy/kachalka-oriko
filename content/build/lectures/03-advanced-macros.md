# Advanced macros

Most macro surprises come from one algorithm: how a macro call is expanded and then rescanned. Once you know it, indirect stringizing, argument counting and the impossibility of recursion all follow.

## The expansion algorithm

When the preprocessor meets the name of a function-like macro followed by `(`:

1. It collects the arguments up to the matching `)`, splitting at top-level commas.
2. For each parameter in the replacement list:
   - if it is next to `#` or `##`, the **raw** argument tokens are used;
   - otherwise the argument is **fully macro-expanded first**, on its own, and the result is substituted.
3. `#` and `##` are applied.
4. The result is **rescanned** together with the rest of the source for more macros to expand.
5. While the replacement of macro `M` is being rescanned, `M` itself is **disabled**: any `M` token found there is marked ("painted blue") and is never expanded later, even outside.

An object-like macro is the same without steps 1 to 3.

## Rescanning

Rescanning is why one macro can use another that is defined later:

```c run
#include <stdio.h>

#define AREA(w, h) MUL(w, h)
#define MUL(a, b) ((a) * (b))
#define SIDE 7

int main(void) {
    printf("%d\n", AREA(SIDE, 3)); //> 21
}
```

`AREA(SIDE, 3)`: the argument `SIDE` is expanded to `7` first, the replacement becomes `MUL(7, 3)`, and rescanning expands `MUL`. The order of `#define`s only matters at the point of use.

Rescanning can also pick up a `(` that follows the expansion in the source:

```c run
#include <stdio.h>

#define f(x) (10 * (x))
#define g f

int main(void) {
    printf("%d\n", g(2)); //> 20
}
```

`g` expands to `f`, and rescanning sees `f` followed by `(2)` from the source.

## Self-reference does not loop

A macro that mentions itself does not recurse:

```c run
#include <stdio.h>

int x = 1;
#define x (4 + x)

#define a b
#define b a
int a = 2, b = 3;

int main(void) {
    printf("%d\n", x);       //> 5
    printf("%d %d\n", a, b); //> 2 3
}
```

`x` becomes `(4 + x)`; inside that, `x` is disabled, so it stays and names the variable. For the pair `a`/`b`: `a` → `b` → `a`, and this last `a` is painted blue because `a` is being expanded. The declaration `int a = 2, b = 3;` is itself expanded to `int a = 2, b = 3;` by the same rule, which is why it still compiles.

This rule makes macro **recursion impossible**. There is no way to write a macro that expands itself `n` times. Libraries such as Boost.Preprocessor fake it with long lists of numbered macros (`REPEAT_1`, `REPEAT_2`, ...) or by forcing hundreds of extra rescans.

## Indirection for # and ##

Because an argument next to `#` or `##` is not expanded, stringizing or pasting a macro gives the macro's **name**:

```c run
#include <stdio.h>

#define STR(x) #x
#define XSTR(x) STR(x)
#define CAT(a, b) a##b
#define XCAT(a, b) CAT(a, b)
#define VERSION 42

int main(void) {
    puts(STR(VERSION));     //> VERSION
    puts(XSTR(VERSION));    //> 42
    puts(XSTR(__LINE__));   //> 12
    int XCAT(var, __LINE__) = 7;
    printf("%d\n", var13);  //> 7
}
```

`XSTR(VERSION)`: `x` is not next to `#` in `XSTR`, so `VERSION` is expanded to `42` before being passed to `STR`. This two-level pattern is in every serious macro library. `XCAT(name_, __LINE__)` is the standard way to make unique names inside macros.

## Variadic macros

A parameter list ending in `...` accepts any number of extra arguments, available as `__VA_ARGS__`:

```c run
#include <stdio.h>

#define LOG(fmt, ...) printf("[log] " fmt "\n", __VA_ARGS__)
#define LOG2(...) printf("[log] " __VA_ARGS__)

int main(void) {
    LOG("%d + %d", 1, 2);   //> [log] 1 + 2
    LOG2("x=%d\n", 5);      //> [log] x=5
}
```

The problem is the call with no extra arguments: `LOG("hello")` expands to `printf("[log] " "hello" "\n", )`, a syntax error because of the trailing comma. Three solutions:

| Solution | Standard |
|---|---|
| `__VA_OPT__(,) __VA_ARGS__`: the comma appears only if there are variadic arguments | C23, C++20 (GCC accepts it in older modes too) |
| `, ## __VA_ARGS__`: GCC deletes the comma when the arguments are empty | GNU extension |
| Make the format part of `...` (`LOG2` above) | portable |

```c run
#include <stdio.h>

#define LOG(fmt, ...) printf("[log] " fmt "\n" __VA_OPT__(,) __VA_ARGS__)

int main(void) {
    LOG("start");           //> [log] start
    LOG("n=%d", 3);         //> [log] n=3
}
```

> [c] Before C23, a variadic macro called with no variadic arguments at all (`LOG("x")` with `fmt, ...`) was technically invalid in C; C23 allows it. GCC accepts it in all modes.

## Counting arguments

The arguments can shift a list of numbers so that the right one lands in a fixed position:

```c run
#include <stdio.h>

#define COUNT(...) COUNT_(__VA_ARGS__, 5, 4, 3, 2, 1, 0)
#define COUNT_(a, b, c, d, e, N, ...) N

#define CAT(a, b) a##b
#define XCAT(a, b) CAT(a, b)
#define SUM(...) XCAT(SUM_, COUNT(__VA_ARGS__))(__VA_ARGS__)
#define SUM_1(a) (a)
#define SUM_2(a, b) ((a) + (b))
#define SUM_3(a, b, c) ((a) + (b) + (c))

int main(void) {
    printf("%d %d %d\n", COUNT(x), COUNT(x, y), COUNT(1, 2, 3, 4, 5)); //> 1 2 5
    printf("%d %d\n", SUM(10), SUM(1, 2, 3));                         //> 10 6
}
```

`COUNT(x, y)` becomes `COUNT_(x, y, 5, 4, 3, 2, 1, 0)`, whose sixth argument is `2`. `SUM` uses the count to pick a macro by name, which is how "overloading" on the number of arguments is done in C. `COUNT()` with no arguments returns 1, not 0: an empty argument is still one argument. `__VA_OPT__` can fix that if needed.

## X-macros

The Structures topic showed the X-macro: a list written once and expanded several times with different definitions of the item macro. It keeps an `enum`, a name table and a `switch` in sync:

```c run
#include <stdio.h>

#define COLORS(X) X(RED, 0xff0000) X(GREEN, 0x00ff00) X(BLUE, 0x0000ff)

#define AS_ENUM(name, rgb) name,
#define AS_NAME(name, rgb) #name,
#define AS_RGB(name, rgb) rgb,

enum color { COLORS(AS_ENUM) COLOR_COUNT };
static const char *const names[] = { COLORS(AS_NAME) };
static const unsigned rgb[] = { COLORS(AS_RGB) };

int main(void) {
    for (int c = 0; c < COLOR_COUNT; c++) printf("%s %06x\n", names[c], rgb[c]);
}
//> RED ff0000
//> GREEN 00ff00
//> BLUE 0000ff
```

Passing the item macro as a parameter (`COLORS(X)`) avoids the `#define X` / `#undef X` dance of the classic form.

## _Generic: choosing by type in C

C11 added `_Generic`, a compile-time selection on the type of an expression. It is not a preprocessor feature, but it is almost always wrapped in a macro:

```c run
#include <stdio.h>

#define TYPE_NAME(x) _Generic((x), \
    int: "int", long: "long", double: "double", \
    char *: "char *", const char *: "const char *", \
    default: "something else")

#define ABS(x) _Generic((x), int: abs_i, double: abs_d)(x)
static int abs_i(int v) { return v < 0 ? -v : v; }
static double abs_d(double v) { return v < 0 ? -v : v; }

int main(void) {
    const int ci = 1;
    char buf[4] = "abc";
    short s = 2;
    printf("%s %s %s\n", TYPE_NAME(ci), TYPE_NAME(buf), TYPE_NAME(s)); //> int char * something else
    printf("%s %s\n", TYPE_NAME("lit"), TYPE_NAME(1.0f));             //> char * something else
    printf("%d %.1f\n", ABS(-3), ABS(-2.5));                           //> 3 2.5
}
```

The controlling expression goes through **lvalue conversion**: qualifiers are dropped (`const int` matches `int`) and arrays decay to pointers (`char[4]` matches `char *`). There are no integer promotions, so `short` does not match `int`, and `1.0f` does not match `double`. A string literal has type `char[N]` in C, so it matches `char *`, not `const char *`. `<tgmath.h>` is built on `_Generic`.

> [cpp] C++ has no `_Generic`. Overloading and templates do the same job with real type checking.

## Pitfalls collected

- An argument containing a top-level comma splits: `INIT((struct p){1, 2})` works, `INIT(struct p){1, 2}` does not. Wrap such arguments in parentheses, or make the macro variadic and use `__VA_ARGS__`.
- `#` and `##` stop argument expansion; add a level of indirection when you need the expanded value.
- A macro can never expand itself again; deep "recursion" needs explicit numbered macros.
- Names created by `##` do not exist in the source, so `grep` and IDE navigation cannot find them. Use them sparingly.
- Error messages point into the expansion. `gcc -E` and GCC's "in expansion of macro" notes are how you find the real line.

## What to put in your notes

- The five steps of expansion, with the special case of arguments next to `#` and `##`.
- Rescanning: why later-defined macros and a `(` after the expansion are picked up.
- Painting blue: why `#define x (4 + x)` works and recursion is impossible.
- `STR`/`XSTR` and `CAT`/`XCAT`, and `XCAT(name_, __LINE__)` for unique names.
- `__VA_ARGS__`, the empty-argument comma problem and its three fixes.
- `COUNT(...)` with a shifted list, and dispatch on the number of arguments.
- X-macros with the item macro as a parameter.
- `_Generic`: lvalue conversion, no promotions, string literals are `char *` in C.
