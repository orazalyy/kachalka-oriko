# Inline functions and templates across translation units

Some code has to live in headers: small functions that should be inlined and, in C++, templates. Both break the simple rule "one definition in one `.c` file", and C and C++ solve that differently.

## The goal and the problem

To inline a call, the compiler needs the function's **body** in the translation unit that makes the call. A body in `util.c` is invisible while compiling `main.c` (unless link-time optimization is on). So the body goes into a header, and every file that includes it gets a definition. Plain definitions would then clash at link time. `inline` exists to allow those repeated definitions.

`inline` is a statement about **linkage and definitions**, not an order to inline. Compilers inline functions without the keyword and ignore it when they decide not to.

## static inline: the simple choice

```c
// vec.h
static inline int dot(int ax, int ay, int bx, int by) { return ax * bx + ay * by; }
```

`static` gives each translation unit its own private copy with internal linkage. No clashes, no special rules. If a unit does not inline a call, it emits a local copy; unused copies are dropped. The costs: several copies of the code in the binary if inlining fails, and a different address of the function in every file. For small helpers that is irrelevant, which is why `static inline` is the usual answer in C.

## C99 inline: the precise rules

Without `static`, C has asymmetric rules:

- `inline int sq(int x) { ... }` in a file, where **every** declaration in that file says `inline` and none says `extern`, is an **inline definition**. It allows inlining in this file but does **not** produce an external symbol.
- Some other file (exactly one) must provide the **external definition**. It does so by having the same body plus a declaration with `extern` (or without `inline`).

When the compiler does not inline a call, for example at `-O0`, it calls the external symbol. If no file provides it, linking fails:

```c bad
#include <stdio.h>

inline int sq(int x) { return x * x; }

int main(void) { printf("%d\n", sq(4)); }
```

```sh
$ gcc -O0 sq.c
/usr/bin/ld: /tmp/ccBrdrUz.o: in function `main':
sq.c:(.text+0xa): undefined reference to `sq'
$ gcc -O2 sq.c && ./a.out      # the call was inlined, nothing to link
16
```

The bug hides in optimized builds and appears in debug builds. The fix is one line in one `.c` file:

```c run
#include <stdio.h>

inline int sq(int x) { return x * x; }   // normally in sq.h
extern inline int sq(int x);             // in exactly one .c file: emit the external definition

int main(void) { printf("%d\n", sq(4)); } //> 16
```

`nm` on that object shows `T sq`. The usual layout: the header has the `inline` definition, and `sq.c` includes the header and adds the `extern inline` declaration.

> [c] GNU C89 (`-std=gnu89`, or the `__gnu_inline__` attribute) has the opposite meaning: plain `inline` emits an external definition and `extern inline` does not. Old Linux kernel and glibc code uses those rules. With any modern `-std`, the C99 rules apply.

## C++ inline

C++ made it simple. A function declared `inline` (and every member function defined inside a class, and every `constexpr` function) may be defined in any number of translation units. Each object file that needs it emits a copy as a **weak COMDAT** symbol, and the linker keeps one:

```cpp
// geometry.hpp
inline int area(int w, int h) { return w * h; }
struct box {
    int w, h;
    int size() const { return w * h; }     // implicitly inline
};
```

```sh
$ nm -C a.o b.o | grep area
0000000000000000 W area(int, int)
0000000000000000 W area(int, int)
```

All copies must be identical (the ODR). If they are not, nothing reports it: the linker keeps whichever copy it sees first, and the program's behavior depends on link order.

```cpp
// a.cpp                                      // b.cpp
inline int limit() { return 10; }             inline int limit() { return 20; }   // ODR violation
int from_a() { return limit(); }              int from_b() { return limit(); }
```

At `-O0` both `from_a` and `from_b` call the single kept copy and return the same value; at `-O2` each may inline its own version and return different values. That is what "no diagnostic required" looks like. A typical real cause is a header compiled with different `-D` options in different files.

## Templates are instantiated where they are used

A template is not code; it is a recipe. The compiler generates (**instantiates**) `max<int>` in each translation unit that uses `max<int>`, so the template's **definition** must be visible there. That is why templates live in headers.

Putting the definition in a `.cpp` file gives a classic error:

```cpp
// stack.hpp
template <class T> struct stack { void push(const T &v); /* ... */ };
// stack.cpp
template <class T> void stack<T>::push(const T &v) { /* ... */ }
// main.cpp
stack<int> s; s.push(1);
```

```sh
$ g++ main.cpp stack.cpp
undefined reference to `stack<int>::push(int const&)'
```

`main.cpp` saw only the declaration and emitted a call. `stack.cpp` saw the definition but no use of `stack<int>`, so it instantiated nothing.

Two ways out:

1. Put the definitions in the header (the normal way).
2. Keep them in the `.cpp` and **explicitly instantiate** the types you support:

```cpp
// stack.cpp, after the definitions
template struct stack<int>;              // explicit instantiation definition
template struct stack<std::string>;
```

The second option hides implementation details and speeds up compilation, at the cost of supporting only the listed types.

## extern template

When `vector<int>`-like templates are used in hundreds of files, each file instantiates and compiles the same code, and the linker throws away all but one copy. C++11 lets you say "do not instantiate here, someone else does":

```cpp
// matrix.hpp
template <class T> class matrix { /* full definition */ };
extern template class matrix<double>;     // explicit instantiation declaration

// matrix.cpp
#include "matrix.hpp"
template class matrix<double>;            // the one explicit instantiation definition
```

Files that include `matrix.hpp` still can inline small member functions, but they do not emit their own out-of-line copies. libstdc++ itself does this for `std::basic_string<char>` and the iostream classes, which is why using `std::string` costs little compile time.

## Code size and COMDAT folding

Every distinct instantiation is a separate function: `sort<int>`, `sort<long>`, `sort<unsigned>`. Large templates instantiated for many types bloat the binary. Remedies:

- move type-independent code into a non-template base or helper (`void *`-based core, typed thin wrapper);
- link with identical code folding: `-Wl,--icf=all` (gold, lld) merges functions with identical machine code;
- check what takes space: `nm -C --size-sort -S app | tail`.

## Link-time optimization

`-flto` changes the picture: the compiler stores its intermediate representation in the object files, and the linker runs the optimizer over the whole program. Functions in `util.c` can then be inlined into `main.c` without being in a header.

```sh
$ gcc -O2 -flto -c main.c util.c
$ gcc -O2 -flto main.o util.o -o app
```

LTO also catches some type mismatches between translation units (`-Wlto-type-mismatch`, `-Wodr` in C++). It makes builds slower and needs every object compiled with `-flto` to benefit.

## Choosing

| Situation | C | C++ |
|---|---|---|
| Small helper used in many files | `static inline` in a header | `inline` (or `constexpr`) in a header |
| A function with one shared address, inlinable | C99 `inline` in header + `extern inline` in one `.c` | `inline` in a header |
| Generic code | macros or `void *` | templates in headers |
| Generic code for a fixed set of types, hidden implementation | | templates in `.cpp` + explicit instantiation |
| Cross-file inlining without moving code | `-flto` | `-flto` |

## What to put in your notes

- `inline` controls definitions and linkage, not whether calls are inlined.
- `static inline` in C: private copies, no traps.
- C99 inline: an inline definition emits no symbol; one file needs `extern inline`; the `-O0` undefined reference.
- GNU89 inline means the opposite.
- C++ inline: weak COMDAT copies, the linker keeps one, ODR violations are silent and can differ by optimization level.
- Why templates live in headers; the undefined reference from a template in a `.cpp`; explicit instantiation.
- `extern template` to stop repeated instantiation.
- Template bloat, `--icf`, and `-flto` for cross-file inlining.
