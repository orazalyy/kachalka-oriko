# Conditional compilation

Conditional directives let one source file produce different programs for different platforms, configurations and language versions. The lines in a skipped group are removed before the compiler ever sees them, so they do not even have to be valid C (they must still split into preprocessing tokens; an unmatched quote, for example, draws a warning).

## The directives

```c
#if EXPRESSION        // kept if the expression is nonzero
#elif EXPRESSION      // else-if
#else
#endif

#ifdef NAME           // same as #if defined(NAME)
#ifndef NAME          // same as #if !defined(NAME)
#elifdef NAME         // C23 and C++23
#elifndef NAME        // C23 and C++23
```

Groups nest to any depth, and every `#if`, `#ifdef` and `#ifndef` needs its own `#endif` in the same file. Inside a skipped group the preprocessor only looks for directives to track the nesting; it does not expand macros or check syntax.

```c run
#include <stdio.h>

#define LEVEL 2

int main(void) {
#if LEVEL >= 3
    puts("verbose");
#elif LEVEL == 2
    puts("normal");          //> normal
#else
    puts("quiet");
#endif

#ifdef LEVEL
    puts("LEVEL is defined"); //> LEVEL is defined
#endif

#if 0
    This text is never compiled: int x = ; return "so" broken ][
#endif
}
```

`#if 0 ... #endif` is the reliable way to comment out a block that already contains `/* */` comments, which do not nest.

## How #if expressions are evaluated

The expression after `#if` is computed by the preprocessor, not the compiler, and the rules differ from ordinary C:

1. `defined NAME` and `defined(NAME)` are replaced by `1` or `0`.
2. All macros are expanded.
3. Every identifier that remains (including keywords) is replaced by `0`. In C++ and in C23, `true` and `false` are `1` and `0`.
4. The result is evaluated as an integer constant expression in `intmax_t` / `uintmax_t` (64 bits on x86-64). Character constants are allowed; casts, `sizeof`, enumerators and variables are not.

```c run
#include <stdio.h>

int main(void) {
#if NOT_DEFINED_ANYWHERE == 0
    puts("unknown names are 0");     //> unknown names are 0
#endif
#if -1 > 0u
    puts("-1 > 0u holds in #if too"); //> -1 > 0u holds in #if too
#endif
#if 1 << 40 > 0
    puts("64-bit arithmetic");        //> 64-bit arithmetic
#endif
#if 'A' == 65 && defined(__STDC__)
    puts("character constants work");  //> character constants work
#endif
}
```

`-1 > 0u` is true because `-1` is converted to the unsigned type, exactly as in C. `1 << 40` would overflow a 32-bit `int` in ordinary code, but `#if` uses 64-bit integers.

Rule 3 is a trap: a misspelled macro silently becomes `0`. `#if HAVE_SSE42` with a typo in the name just disables the code. Compile with `-Wundef` to get a warning for every undefined identifier in `#if`.

Rule 4 means the preprocessor cannot see types:

```c bad
#include <stdio.h>

#if sizeof(int) == 4
#endif

int main(void) { puts("unreachable"); }
```

`sizeof` becomes `0`, and `0(int) == 4` is a syntax error ("missing binary operator"). Checks about types and sizes belong in `static_assert`, which the compiler evaluates.

## defined and macros that produce it

```c
#if defined(USE_SSL) && !defined(NO_CRYPTO)
#if defined USE_SSL || defined USE_TLS
```

If the expansion of a macro inside `#if` produces the token `defined`, the behavior is undefined (GCC handles it the obvious way, but MSVC differs). Do not write `#define HAVE(x) defined(x)`.

A common convention: always define feature macros to `0` or `1`, test them with `#if`, and compile with `-Wundef`. Then a missing definition is a warning instead of silently disabled code, and `-DUSE_SSL=0` actually turns the feature off. With `#ifdef`, `-DUSE_SSL=0` would still turn it on.

## Include guards and #pragma once

Including the same header twice in one translation unit redefines its types, which is an error in C and C++. Every header protects itself:

```c
// queue.h
#ifndef PROJECT_QUEUE_H
#define PROJECT_QUEUE_H

struct queue { int head, tail; };
void queue_push(struct queue *q, int v);

#endif
```

The first inclusion defines `PROJECT_QUEUE_H`; the second finds it defined and skips everything. GCC remembers files guarded this way and does not even reopen them.

`#pragma once` does the same with one line. It is not in the C or C++ standard but every major compiler supports it. Its weakness is deciding whether two paths are "the same file": copies of a header in two directories, or a file reached through a symlink and a bind mount, can be included twice. Guards use a name, so they have no such problem, but two different headers that accidentally pick the same guard name silently hide each other. Include the project name and path in guard names.

Guards prevent repeated inclusion within **one** translation unit. They do nothing across translation units: each `.c` file includes the header again, which is exactly what we want for declarations.

## Detecting features

| Test | Standard |
|---|---|
| `__has_include(<threads.h>)` | C23, C++17 (GCC supports it in all modes) |
| `__has_c_attribute(nodiscard)` | C23 |
| `__has_cpp_attribute(likely)` | C++20 |
| `__has_builtin(__builtin_expect)` | GCC and Clang extension |
| `__cpp_lib_span`, `__cpp_concepts` | C++20 feature-test macros, from `<version>` |
| `__STDC_VERSION__ >= 202311L` | C23 |
| `__STDC_NO_THREADS__`, `__STDC_NO_VLA__` | defined when an optional C feature is missing |

```c run
#include <stdio.h>

#if __has_include(<stdbit.h>)
#  include <stdbit.h>
#  define HAVE_STDBIT 1
#else
#  define HAVE_STDBIT 0
#endif

int main(void) {
#if defined(__x86_64__) && defined(__linux__)
    puts("x86-64 Linux"); //> x86-64 Linux
#endif
    printf("%d\n", HAVE_STDBIT || !HAVE_STDBIT); //> 1
}
```

Indentation after `#` (`#  include`) is allowed and helps to read nested conditions.

Platform and compiler macros are not standard but stable: `__linux__`, `_WIN32` (also on 64-bit Windows), `__APPLE__`, `__x86_64__`, `__aarch64__`, `__GNUC__`, `__clang__`, `_MSC_VER`. Note that Clang also defines `__GNUC__`, so test `__clang__` first when the difference matters.

## Feature-test macros of the C library

POSIX and GNU functions are hidden by default when you ask for strict ISO C (`-std=c17`). You enable them by defining a macro **before the first `#include`**, usually on the command line:

```sh
$ gcc -std=c17 -D_POSIX_C_SOURCE=200809L prog.c   # strdup, getline, fileno...
$ gcc -std=c17 -D_GNU_SOURCE prog.c               # everything glibc has
```

Defining it after `<stdio.h>` has been included has no effect, because the library headers already decided what to declare. The `gnu` modes (`-std=gnu17`, and `gnu23`, the default since GCC 15) enable these extensions automatically.

## Diagnostics and other directives

```c
#if !defined(__STDC_VERSION__) || __STDC_VERSION__ < 201112L
#  error "This library needs C11 or later"
#endif
#warning "deprecated header, include new.h instead"   // C23 and C++23; GCC extension before
#line 100 "generated.c"                              // change __LINE__ and __FILE__
#pragma GCC poison gets                              // any later use of gets is an error
```

`#error` stops the compilation with a message. It is the right tool for unsupported configurations. `#line` is used by code generators (`bison`, `flex`) so that errors point to the original grammar file.

`#pragma` gives implementation-specific instructions, and unknown pragmas are ignored. The `_Pragma("...")` operator (C99, C++11) does the same from inside a macro:

```c run
#include <stdio.h>

#define IGNORE_DEPRECATED(code) \
    _Pragma("GCC diagnostic push") \
    _Pragma("GCC diagnostic ignored \"-Wdeprecated-declarations\"") \
    code \
    _Pragma("GCC diagnostic pop")

__attribute__((deprecated("use new_api"))) static int old_api(void) { return 7; }

int main(void) {
    IGNORE_DEPRECATED(int v = old_api();)
    printf("%d\n", v); //> 7
}
```

The call inside `IGNORE_DEPRECATED` compiles silently; a plain `old_api()` elsewhere still warns. Some warnings cannot be hidden this way: GCC checks `-Wunused-variable` only when it finishes the whole function, after the region has been popped, so wrapping the declaration does not silence it.

## #if versus static_assert versus if constexpr

| Tool | Runs in | Sees | Use for |
|---|---|---|---|
| `#if` | preprocessor | macros and integer literals only | platforms, configuration, language versions |
| `static_assert` | compiler | types, `sizeof`, `alignof`, constants | layout and size checks |
| `if constexpr` (C++17) | compiler, inside templates | types and constant expressions | type-dependent code that must still parse |

```c run
#include <assert.h>
#include <stdio.h>

struct header { unsigned magic; unsigned short version, flags; };
static_assert(sizeof(struct header) == 8, "header must stay 8 bytes");

int main(void) {
    puts("layout checked at compile time"); //> layout checked at compile time
}
```

> [c] In C11 and C17 the keyword is `_Static_assert` and `<assert.h>` provides `static_assert` as a macro; the message is required before C23. In C23 and C++, `static_assert` is a keyword and the message is optional.

## Keeping conditionals under control

- Put platform differences behind a small set of functions in one file (`platform_linux.c`, `platform_win.c`) instead of `#ifdef` in every function.
- Prefer `#if FEATURE` with `0`/`1` values and `-Wundef` over `#ifdef FEATURE`.
- Comment long `#endif`s: `#endif // HAVE_SSL`.
- Build every configuration in CI. Code inside a disabled `#if` is not compiled, so it rots without anyone noticing.

## What to put in your notes

- All conditional directives, including C23 `#elifdef`/`#elifndef`, and the nesting rule.
- The four rules of `#if` evaluation: `defined`, expansion, unknown identifiers are `0`, `intmax_t` arithmetic.
- Why `#if sizeof(...)` fails and `-Wundef` helps.
- Include guards versus `#pragma once`, and what each can get wrong.
- `__has_include`, feature-test macros (`__cpp_lib_*`, `_POSIX_C_SOURCE`, `_GNU_SOURCE` before any include).
- `#error`, `#warning`, `#line`, `#pragma`, `_Pragma`.
- `#if` versus `static_assert` versus `if constexpr`.
