# Compiler flags and diagnostics

GCC has more than a thousand options, but a dozen decide whether your build finds bugs early, runs fast and can be debugged. This chapter is the short list, with the reasons behind each choice.

## Optimization levels

| Flag | What you get |
|---|---|
| `-O0` | the default: no optimization, every variable lives in memory, best for stepping in a debugger, slowest code |
| `-Og` | optimizations that do not hurt debugging; a good default for development |
| `-O1` | basic optimizations: register allocation, dead code removal, simple inlining |
| `-O2` | almost everything that does not trade size for speed; the usual release level |
| `-O3` | adds aggressive inlining, loop unrolling and more vectorization; sometimes faster, sometimes larger and slower |
| `-Os` / `-Oz` | optimize for size (`-Oz` more aggressively) |
| `-Ofast` | `-O3` plus `-ffast-math`: breaks IEEE rules (assumes no NaN or infinity, reorders floating-point sums) |

`gcc -Q --help=optimizers -O2` lists what a level turns on.

Optimization does not change the meaning of a **correct** program. It changes what happens to programs with undefined behavior, because the optimizer assumes UB never occurs. A bug that "appears only with `-O2`" is almost always UB that `-O0` happened to tolerate: an uninitialized variable, signed overflow, a strict aliasing violation, a dangling pointer.

## Debug information

`-g` adds DWARF debug info: line numbers, variable names and types. It does **not** change the generated code, so `-O2 -g` is normal for release builds, with debug info later split off (`objcopy --only-keep-debug`) or kept in a separate package. `-g3` also records macro definitions, so `gdb` can expand them. `-fno-omit-frame-pointer` makes profilers and stack traces reliable at a small cost.

## Warnings worth turning on

`-Wall` is not "all warnings"; it is a historical set. A good baseline for C and C++:

```sh
-Wall -Wextra -Wpedantic -Wshadow -Wconversion -Wformat=2 -Wundef -Wnull-dereference
```

| Warning | Catches |
|---|---|
| `-Wall` | unused variables, missing returns, `printf` format mismatches, `if (x = 0)`, and much more |
| `-Wextra` | unused parameters, signed/unsigned comparisons, missing field initializers |
| `-Wpedantic` | extensions that are not ISO C/C++ (add `-pedantic-errors` to make them errors) |
| `-Wshadow` | a local variable hiding another variable |
| `-Wconversion` | implicit conversions that can change a value (`long` to `int`, `double` to `float`) |
| `-Wsign-conversion` | signed/unsigned conversions (noisy, but finds real bugs) |
| `-Wformat=2` | non-literal format strings and more format checks |
| `-Wundef` | undefined identifiers in `#if` (chapter 4) |
| `-Wcast-align=strict` | casts that increase alignment requirements |
| `-Wvla` | variable-length arrays (stack overflow risk) |
| `-Wdouble-promotion` | `float` silently promoted to `double` (embedded code) |

Some important warnings only work with optimization, because they rely on the analysis the optimizer does: `-Wmaybe-uninitialized`, `-Wnull-dereference`, `-Warray-bounds`, `-Wstringop-overflow`. Building once with `-O2` and warnings shows more than `-O0`.

## -Werror

`-Werror` turns warnings into errors. Use it in CI and in your own development builds. Do **not** ship it in a build script that other people use with other compilers: a new compiler version adds warnings, and your released source suddenly fails to build. `-Werror=format-security -Werror=implicit-function-declaration` makes only selected warnings fatal.

## Language standard

| Flag | Meaning |
|---|---|
| `-std=c17`, `-std=c23` | ISO C; extensions that conflict with the standard are off |
| `-std=gnu17`, `-std=gnu23` | the same plus GNU extensions; `gnu23` is the default since GCC 15 |
| `-std=c++20`, `-std=gnu++20` | the same for C++; `gnu++20` is the default since GCC 16 (`g++ -dM -E -x c++ /dev/null \| grep __cplusplus` shows yours) |

With `-std=c17`, POSIX functions such as `strdup` or `fileno` may become undeclared unless you also define `_POSIX_C_SOURCE` (chapter 4). The `gnu` modes allow things like `typeof` (standard in C23), statement expressions and zero-length arrays.

## assert and NDEBUG

`assert(cond)` from `<assert.h>` aborts with the file, line and expression if `cond` is false. If the macro `NDEBUG` is defined when `<assert.h>` is included, `assert` expands to nothing:

```c run
#include <stdio.h>
#define NDEBUG
#include <assert.h>

static int checks;
static int count_check(void) { checks++; return 1; }

int main(void) {
    assert(count_check());     // removed entirely: count_check is never called
    assert(1 == 2);            // removed too
    printf("%d\n", checks);    //> 0
}
```

So never put side effects inside `assert`: the release build (`-DNDEBUG`, which CMake's Release adds) deletes them. Release builds have no assertions at all, which is why checks on untrusted input must be real `if`s.

## Sanitizers

Sanitizers instrument the code to catch bugs at run time, with a stack trace at the exact place:

| Flag | Finds | Cost |
|---|---|---|
| `-fsanitize=address` | out-of-bounds, use-after-free, double free, leaks (with LeakSanitizer) | about 2x time, 3x memory |
| `-fsanitize=undefined` | signed overflow, invalid shifts, misaligned pointers, null dereference, out-of-range enum and bool loads | small |
| `-fsanitize=thread` | data races | 5-15x; cannot be combined with ASan |
| `-fsanitize=memory` | reads of uninitialized memory (Clang only) | needs every library instrumented |

```c run ub
#include <limits.h>
#include <stdio.h>

int main(int argc, char **argv) {
    (void)argv;
    int big = INT_MAX;
    big += argc;            // signed overflow: UBSan reports it at run time
    printf("%d\n", big);
}
```

The judge on this site builds every solution with `-fsanitize=address,undefined`, which is why leaks and UB fail tests. Add `-fno-omit-frame-pointer -g` for good stack traces, and `-fno-sanitize-recover=all` to stop at the first UBSan report instead of continuing.

## Hardening flags

| Flag | Effect |
|---|---|
| `-D_FORTIFY_SOURCE=3` | checked versions of `memcpy`, `strcpy`, `sprintf` when sizes are known (needs `-O1` or higher) |
| `-fstack-protector-strong` | canaries that detect stack buffer overflows on return |
| `-fstack-clash-protection` | probes large stack allocations page by page |
| `-D_GLIBCXX_ASSERTIONS` | bounds checks in `std::vector::operator[]` and other libstdc++ preconditions |
| `-fPIE -pie`, `-Wl,-z,relro,-z,now` | ASLR for the executable and a read-only GOT (chapter 9) |

Linux distributions build packages with most of these on by default.

## Target and link-time options

- `-march=native` uses every instruction set of the build machine (AVX2, AVX-512...). The binary may crash with "illegal instruction" on an older CPU. Releases use a baseline such as `-march=x86-64-v2` or `-v3`, plus `-mtune=` to tune scheduling without new instructions.
- `-flto` enables link-time optimization across files (chapter 10); `-flto=auto` runs it in parallel.
- `-fPIC` for shared libraries, `-static` for static executables.

## Reading error messages

- Fix the **first** error first. Later errors are often consequences ("unknown type" leads to dozens of "expected `;`").
- GCC prints notes after an error: "in expansion of macro", "required from here" (template instantiation chain), "previous declaration was here". The actual cause is often in a note.
- Template errors list the instantiation stack from the innermost failure outwards; look for the first line that points into **your** code.
- `-fmax-errors=5` stops the flood; `-fdiagnostics-color=always` keeps colors when piping to `less -R`.
- When an error makes no sense, check what the compiler actually saw with `gcc -E`.

## Reproducible builds

Two builds of the same source with the same compiler should produce identical bytes, so that anyone can verify a binary. Things that break it: `__DATE__` and `__TIME__`, absolute paths in debug info and `__FILE__`, file order from `readdir`, random temporary names. Fixes: avoid `__DATE__` (or set `SOURCE_DATE_EPOCH`, which GCC honors), use `-ffile-prefix-map=$(pwd)=.`, sort file lists.

## A sensible set

```make
# development
CFLAGS = -std=c17 -Og -g3 -Wall -Wextra -Wpedantic -Wshadow -Wconversion -Wundef \
         -fsanitize=address,undefined -fno-omit-frame-pointer
# release
CFLAGS = -std=c17 -O2 -g -DNDEBUG -Wall -Wextra -D_FORTIFY_SOURCE=3 -fstack-protector-strong
```

## What to put in your notes

- The optimization levels, and why bugs that appear only at `-O2` are almost always UB.
- `-g` does not change the code; `-g3`, `-fno-omit-frame-pointer`.
- The warning baseline and what each warning catches; warnings that need optimization.
- `-Werror` in CI, not in released build scripts.
- `-std=c17` versus `gnu17`/`gnu23` (the defaults change between GCC versions), and feature-test macros.
- `assert`, `NDEBUG`, and never putting side effects in `assert`.
- The four sanitizers, what they find and their costs.
- Hardening flags, `-march`, `-flto`.
- How to read compiler errors and notes.
