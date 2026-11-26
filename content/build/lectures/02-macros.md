# The preprocessor: includes and macros

The preprocessor runs before the compiler and edits the program as a sequence of **tokens**: identifiers, numbers, string literals, punctuators. Every line that starts with `#` is a **directive** for it. It has no idea about types, scopes or functions, which is the source of both its power and its traps.

## Phases in brief

Before directives run, the source goes through a few mechanical steps:

1. Lines ending with a backslash are joined with the next line.
2. Comments are replaced by a single space.
3. The text is split into preprocessing tokens.

Then directives are executed and macros are expanded. Finally adjacent string literals are concatenated: `"ab" "cd"` becomes `"abcd"`.

```c run
#include <stdio.h>

#define LONG_MESSAGE "first part, " \
                     "second part"

int main(void) {
    puts(LONG_MESSAGE);                 //> first part, second part
    puts("con" /* a comment */ "cat");  //> concat
}
```

## #include

`#include` replaces the directive with the entire contents of the file. Nothing more: no modules, no namespaces, no "importing only what is used".

| Form | Searched in |
|---|---|
| `#include "foo.h"` | the directory of the current file, then `-iquote` dirs, then the `<...>` list |
| `#include <foo.h>` | `-I` dirs, then `-isystem` dirs, then the system dirs (`/usr/include` and the compiler's own) |

```sh
$ gcc -I include -isystem third_party/include main.c
$ echo | gcc -E -Wp,-v -          # print the search list
```

Use quotes for your project's headers and angle brackets for system and library headers. `-isystem` also silences warnings that come from inside those headers.

> [note] An `#include` can appear anywhere, even inside a function or an array initializer. The X-macro technique from the Structures topic includes the same file several times with different macro definitions.

## Object-like macros

```c
#define BUFFER_SIZE 4096
#define PI 3.14159265358979
#define EMPTY
```

After `#define`, every later occurrence of the identifier as a separate token is replaced with the replacement list. Occurrences inside string literals, character constants and other identifiers are untouched: `BUFFER_SIZE_MAX` and `"BUFFER_SIZE"` stay as they are.

A macro exists from its `#define` to its `#undef` or the end of the translation unit. It ignores scopes: a macro defined inside a function body is visible in every function below it.

Redefining a macro with a **different** replacement list is an error (GCC: a warning by default); redefining it with an identical list is allowed. Use `#undef` first when you really mean to change it.

> [cpp] In C++ prefer `constexpr` variables and `inline` functions to macros: they have a type, a scope and appear in the debugger. In C23, `constexpr` objects exist too, but only for objects, not functions.

## Function-like macros

```c
#define MAX(a, b) ((a) > (b) ? (a) : (b))
```

With no space between the name and `(`, the macro takes arguments. `MAX (1, 2)` in the *use* is fine; a space in the *definition* (`#define MAX (a, b) ...`) turns it into an object-like macro whose replacement starts with `(a, b)`.

The arguments are split at top-level commas: commas inside parentheses do not split, but commas inside `<...>` or `{...}` **do**. `MAX(f(1, 2), 3)` has two arguments, while `CHECK(std::map<int, int>{})` has two.

A function-like macro name not followed by `(` is not expanded at all. That lets a real function and a macro share a name:

```c run
#include <stdio.h>

static int twice(int x) { return 2 * x; }
#define twice(x) (100 + (x))

int main(void) {
    int (*f)(int) = twice;     // no parenthesis: the function
    printf("%d %d %d\n", twice(1), (twice)(1), f(1)); //> 101 2 2
}
```

The C library uses this: `getc` may be a macro, and `(getc)(fp)` always calls the function.

## Parenthesize everything

Macro arguments are substituted as token sequences, not as values. Operator precedence then applies to the result:

```c run
#include <stdio.h>

#define BAD_SQUARE(x) x * x
#define BAD_DOUBLE(x) (x) + (x)
#define SQUARE(x) ((x) * (x))

int main(void) {
    printf("%d\n", BAD_SQUARE(1 + 2));  //> 5
    printf("%d\n", 3 * BAD_DOUBLE(2));  //> 8
    printf("%d\n", SQUARE(1 + 2));      //> 9
}
```

`BAD_SQUARE(1 + 2)` becomes `1 + 2 * 1 + 2`, and `3 * BAD_DOUBLE(2)` becomes `3 * (2) + (2)`. Two rules fix both cases:

- put every use of a parameter in parentheses;
- put the whole replacement list in parentheses if it is an expression.

## Multiple evaluation

Parentheses do not help when an argument is used twice. Every use is a fresh copy of the argument's tokens, so side effects happen twice:

```c run
#include <stdio.h>

#define MAX(a, b) ((a) > (b) ? (a) : (b))

static int calls;
static int next(void) { return ++calls; }

int main(void) {
    int i = 5, j = 3;
    int m = MAX(i++, j);
    printf("%d %d\n", m, i);         //> 6 7
    int n = MAX(next(), 0);
    printf("%d %d\n", n, calls);     //> 2 2
}
```

`MAX(i++, j)` evaluates `i++` once in the comparison and once more in the chosen branch. For functions with side effects (I/O, counters, allocation) the result is just wrong. With `MAX(i++, i++)` it is worse: two unsequenced modifications of `i` in one expression are undefined behavior.

> [c] GCC offers a statement expression `({ ... })` with `__typeof__` to evaluate each argument once: `({ __typeof__(a) _a = (a); __typeof__(b) _b = (b); _a > _b ? _a : _b; })`. It is a GNU extension. A `static inline` function is the portable answer.

## Statement macros: do { } while (0)

A macro that expands to several statements must behave like one statement, including before `else`:

```c bad
#include <stdio.h>

#define SWAP_BAD(a, b) { int t = a; a = b; b = t; }

int main(void) {
    int x = 1, y = 2;
    if (x < y)
        SWAP_BAD(x, y);
    else
        puts("already ordered");
}
```

The expansion is `{ ... };` followed by `else`: the `;` ends the `if`, and the `else` has nothing to attach to. Wrapping the body in `do { ... } while (0)` makes the macro a single statement that requires the trailing semicolon:

```c run
#include <stdio.h>

#define SWAP(a, b) do { int t_ = (a); (a) = (b); (b) = t_; } while (0)

int main(void) {
    int x = 1, y = 2;
    if (x < y)
        SWAP(x, y);
    else
        puts("already ordered");
    printf("%d %d\n", x, y); //> 2 1
}
```

Local names inside macros should be unusual (`t_`), because `SWAP(t_, y)` would capture the wrong variable. This is the "hygiene" problem that macros do not solve for you.

## The # and ## operators

Inside a function-like macro, `#param` turns the argument into a string literal, and `a ## b` glues two tokens into one:

```c run
#include <stdio.h>

#define SHOW(expr) printf("%s = %d\n", #expr, (expr))
#define FIELD(n) int field_##n

struct s { FIELD(1); FIELD(2); };

int main(void) {
    int width = 6;
    SHOW(width * 7);            //> width * 7 = 42
    struct s v = { 10, 20 };
    printf("%d\n", v.field_2);  //> 20
    SHOW(1 + 1 == 2);           //> 1 + 1 == 2 = 1
}
```

`#` keeps the spelling of the tokens, collapses whitespace between them to one space and escapes `"` and `\` inside string literals. The result of `##` must be a single valid token: `a ## +` is an error, `x ## 1` gives `x1`, `+ ## =` gives `+=`.

`assert` uses `#` to print the failing expression, and code generators use `##` to build names.

## Predefined macros

| Macro | Meaning |
|---|---|
| `__FILE__`, `__LINE__` | current file name and line, as string and integer |
| `__DATE__`, `__TIME__` | build date and time (breaks reproducible builds) |
| `__STDC__` | 1 in a conforming C compiler |
| `__STDC_VERSION__` | `201710L` for C17, `202311L` for C23 |
| `__cplusplus` | `202002L` for C++20; not defined in C |
| `__STDC_HOSTED__` | 1 if the full standard library is available |
| `__GNUC__`, `__clang__`, `__x86_64__`, `__linux__` | compiler and platform (not standard) |

`__func__` looks similar but is **not** a macro: it is a variable that the compiler defines inside each function, `static const char __func__[] = "name";`. The preprocessor cannot see it, so `#ifdef __func__` is false and `"in " __func__` does not concatenate.

```c run
#include <stdio.h>

#define TRACE() printf("%s:%d %s\n", "main.c", __LINE__, __func__)

static void work(void) { TRACE(); }

int main(void) {
    work();                                           //> main.c:5 work
    printf("%ld\n", __STDC_VERSION__ >= 201112L ? 1L : 0L); //> 1
}
```

`__LINE__` inside a macro is the line where the macro is **used**, which is exactly what logging macros need.

## Seeing the expansion

When a macro misbehaves, look at what it became:

```sh
$ gcc -E file.c | tail -n 20      # the expanded code
$ gcc -E -dM file.c | sort        # every macro defined at the end
$ gcc -dM -E -x c /dev/null       # what the compiler predefines
$ gcc -DDEBUG=2 -UNDEBUG file.c   # define and undefine from the command line
```

`-DNAME` alone defines `NAME` as `1`; `-DNAME=` defines it as empty.

## Macros versus the alternatives

| Need | C | C++ |
|---|---|---|
| A named constant | `enum { N = 16 };` or a `static const` (C23: `constexpr`) | `constexpr` |
| A small fast function | `static inline` | `inline`, `constexpr` function, template |
| Generic over types | `_Generic` (chapter 3) | templates, overloading |
| Conditional compilation | `#if` (chapter 4) | `#if`, `if constexpr` |
| Stringizing, token pasting, `__FILE__`/`__LINE__` | macros | macros (or `std::source_location` in C++20) |

Macros remain the right tool for the last row and for conditional compilation. For everything else, the alternatives are typed, scoped, evaluate arguments once and work in the debugger.

## What to put in your notes

- The phases: line splicing, comments to spaces, tokens, directives and macros, string concatenation.
- `#include "..."` versus `<...>` and the search order; `-I`, `-iquote`, `-isystem`.
- Object-like and function-like macros, and why a space before `(` in a definition matters.
- The two parenthesizing rules and the multiple-evaluation problem.
- `do { ... } while (0)` and why braces alone break `if`/`else`.
- `#` and `##`, with an example of each.
- Predefined macros, and why `__func__` is not one.
- `gcc -E`, `-dM`, `-D`, `-U`.
