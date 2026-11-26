# Modules, common bugs and summary

The textual `#include` model is fifty years old. C++20 adds modules as its replacement; C keeps headers. This last chapter covers modules briefly, then collects the build and link bugs from the whole topic into one diagnostic guide.

## C++20 modules in brief

A **module** is compiled once into a binary interface file; importers read that instead of re-parsing header text.

```cpp
// gym.cppm: the module interface unit
export module gym;               // this file defines module "gym"

import <vector>;                 // header units, or: import std; (C++23)

export int total(const std::vector<int> &plates);   // exported: visible to importers
int helper(int kg) { return kg * 2; }               // not exported: invisible outside

// main.cpp
import gym;
int main() { return total({20, 25}) == 45 ? 0 : 1; }
```

```sh
$ g++ -std=c++20 -fmodules -c gym.cppm      # also writes gcm.cache/gym.gcm
$ g++ -std=c++20 -fmodules -c main.cpp
$ g++ main.o gym.o -o app
```

What changes compared to headers:

| | Headers | Modules |
|---|---|---|
| Parsed | once per including file | once, then imported |
| Macros | leak into every includer | do not leak out of a module |
| Include order | can change meaning | irrelevant |
| Non-exported names | visible if declared in the header | invisible to importers |
| ODR violations from different `-D` flags | silent | the module is compiled once, with one set of flags |
| Build order | any | the module interface must be compiled before its importers |

The last row is the practical difficulty: the build system must scan sources for `import` and build modules in dependency order. CMake 3.28+ with Ninja does this; support in compilers and tools is still maturing, and most codebases in 2026 still use headers. Symbols are still mangled and linked as before; modules change compilation, not linking.

## Diagnosing a failed build

| Symptom | Stage | First thing to check |
|---|---|---|
| `No such file or directory` for a header | preprocessor | `-I` paths; `gcc -E -H` prints the include tree |
| `unknown type name` / `was not declared in this scope` | compiler | the missing `#include`; a header that depends on another being included first |
| Error points into a macro | compiler | `gcc -E` to see the expansion |
| `undefined reference to X` | linker | the checklist in chapter 7: is it defined, is it on the command line, order, C versus C++ name, `static` or C99 `inline`, a template in a `.cpp` |
| `multiple definition of X` | linker | a definition in a header (not `inline`/`static`), `int x;` in two files with `-fno-common`, the same `.o` twice |
| `relocation ... recompile with -fPIC` | linker | an object without `-fPIC` linked into a `.so` |
| `relocation truncated to fit` | linker | more than 2 GiB of static data, or a non-PIC model; use `-mcmodel=medium` or the heap |
| `error while loading shared libraries` | loader | `ldd prog`; `RUNPATH`; `LD_LIBRARY_PATH`; `ldconfig` |
| `version 'GLIBC_2.xx' not found` | loader | built on a newer system than the one it runs on |
| `symbol lookup error: undefined symbol` | loader, during a lazy call | the `.so` found at run time is older than the one linked against |
| Works in `-O0`, breaks in `-O2` | your code | UB; build with sanitizers |
| Behavior changes with link order | your code | ODR violation or static initialization order |
| Stale behavior after editing a header | build system | missing header dependencies (`-MMD -MP`) |

## Bugs that compile and link fine

These pass every stage and fail at run time, which is what makes them expensive:

- **Mismatched declarations across files** (`extern int x;` versus `double x;`): no stage checks types across translation units. Always include the declaring header in the defining file.
- **ODR violations** in C++: two different definitions of an inline function, class or template, often caused by different `-D` flags or `#pragma pack`. One copy wins silently.
- **Static initialization order**: a global reads another file's global before its constructor ran.
- **Weak symbols and interposition**: a misspelled override leaves the weak default in place; an executable's function silently replaces a library's.
- **Macros with side effects**: `MAX(i++, j)` increments twice; `assert(f())` disappears with `NDEBUG`.
- **ABI drift**: a program built against one version of a library header runs with another version's `.so` that changed a struct.

## A build hygiene checklist

- One header per module, with include guards, including what it uses and nothing more.
- Every `.c`/`.cpp` file includes its own header first: this proves the header is self-contained and checks the declarations against the definitions.
- Everything that is not part of an interface is `static` (or in an anonymous namespace) and hidden from the dynamic symbol table.
- No object definitions in headers; C++ uses `inline` variables when it must.
- Automatic header dependencies; out-of-source builds; parallel builds tested in CI.
- Warnings on, `-Werror` in CI, sanitizers in test builds, `-Wundef` for `#if` typos.
- Libraries after their users on the link line; static libraries without cycles.
- Shared libraries with a soname, hidden visibility by default, and an ABI-checking step for releases.

## Summary tables

The life of a name:

| Stage | What exists | Tool to look |
|---|---|---|
| Preprocessor | tokens and macros | `gcc -E`, `gcc -dM -E` |
| Compiler | types, scopes, overloads, templates | compiler errors, `-S` |
| Object file | sections, symbols (`T`, `U`, `W`), relocations | `nm`, `readelf`, `objdump -dr` |
| Static linker | one symbol per name, final layout | `-Wl,-Map=`, `--trace-symbol` |
| Dynamic loader | sonames, search paths, global symbol scope, versions | `ldd`, `LD_DEBUG`, `readelf -d` |

C versus C++ in this topic:

| Topic | C | C++ |
|---|---|---|
| `int x;` at file scope | tentative definition | definition |
| `const int N = 1;` at file scope | external linkage | internal linkage |
| `inline` without `static` | needs one `extern inline` external definition | weak copies merged by the linker |
| Static initializers | constant expressions only | any expression, order across files unspecified |
| Symbol names | plain | mangled (Itanium), `extern "C"` to turn off |
| Header-defined globals | `extern` + one definition | `inline` variables (C++17) |
| Alternatives to headers | none | modules (C++20) |

## What to put in your notes

- What C++20 modules change (parsing once, no macro leaks, export control) and what they do not (linking, mangling); the build-order requirement.
- The diagnostic table: map a message to its stage and to the first thing to check.
- The six bugs that survive compilation and linking.
- The build hygiene checklist.
- The two summary tables, rewritten in your own words.
