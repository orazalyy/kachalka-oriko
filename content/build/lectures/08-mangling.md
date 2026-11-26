# Name mangling and C/C++ interop

The linker knows only flat names. C maps a function `score` to the symbol `score`. C++ cannot do that: `f(int)` and `f(long)` are different functions, and `gym::score` and `game::score` too. So C++ compilers **mangle** names, encoding scopes and parameter types into the symbol. Mixing C and C++ is mostly about controlling this.

## The Itanium scheme

GCC and Clang on Linux and macOS use the mangling of the **Itanium C++ ABI**. Every mangled name starts with `_Z`:

```sh
$ nm mg.o | c++filt         # or nm -C
_Z1fi                     f(int)
_Z1fl                     f(long)
_Z1fj                     f(unsigned int)
_Z1sm                     s(unsigned long)
_Z1gPiRKiPPc              g(int*, int const&, char**)
_ZN3gym5scoreEid          gym::score(int, double)
_ZN3gym3Set3addEPKc       gym::Set::add(char const*)
_ZNK3gym3Set4sizeEv       gym::Set::size() const
_ZN3gym7counterE          gym::counter
_Z5twiceIiET_S0_          int twice<int>(int)
var                       var
plain                     plain
```

The pieces:

| Piece | Meaning |
|---|---|
| `_Z` | a mangled name |
| `1f`, `3gym` | a source name, prefixed with its length |
| `N ... E` | a nested name: `N3gym5scoreE` is `gym::score` |
| `K` after `N` | a `const` member function |
| `v i l j m c d b` | `void`, `int`, `long`, `unsigned int`, `unsigned long`, `char`, `double`, `bool` |
| `P`, `R`, `K` before a type | pointer, lvalue reference, `const` |
| `I ... E` | template arguments |
| `S_`, `S0_`, ... | substitutions: back-references to earlier components |

The return type is **not** part of an ordinary function's mangled name, so you cannot overload on the return type. It is encoded for function template instantiations (`T_` above). Global variables outside a namespace (`var`) are not mangled at all.

`std::size_t` appears as `m` (`unsigned long`): mangling uses the real type, not the typedef. On a platform where `size_t` is `unsigned int`, the same source produces a different symbol, which is one reason C++ libraries are not binary-compatible across platforms.

> [note] MSVC uses a completely different scheme (`?score@gym@@YAHHN@Z`). Objects from MSVC and GCC cannot be linked together, even for the same CPU.

## c++filt and demangling in code

```sh
$ c++filt _ZN3gym5scoreEid
gym::score(int, double)
$ nm -C app.o
$ objdump -d -C app.o
```

Programs can demangle too, which is how crash reporters print readable stack traces:

```cpp run
#include <cxxabi.h>
#include <cstdlib>
#include <iostream>
#include <typeinfo>
#include <vector>

int main() {
    int status = 0;
    char *name = abi::__cxa_demangle("_ZN3gym5scoreEid", nullptr, nullptr, &status);
    std::cout << name << '\n';                       //> gym::score(int, double)
    std::free(name);
    std::cout << typeid(std::vector<int>).name() << '\n';  //> St6vectorIiSaIiEE
}
```

`typeid(T).name()` returns the mangled name of the type (without `_Z`) on GCC: `St` is `std::`, and `SaIiE` is `std::allocator<int>`.

## extern "C"

`extern "C"` tells a C++ compiler to give a function **C language linkage**: an unmangled name and the C calling convention. It is how C++ calls C libraries and how C++ code exposes functions to C, Python's `ctypes`, Rust, or `dlsym`.

```cpp
extern "C" int plain(int x);          // one declaration
extern "C" {                          // a block
    int  c_open(const char *path);
    void c_close(int fd);
}
```

The consequences follow from "no mangling":

- Two `extern "C"` functions with the same name but different parameters cannot coexist: overloading is impossible.
- Namespaces do not change the symbol: `namespace a { extern "C" void f(); }` and `namespace b { extern "C" void f(); }` declare the same function.
- Member functions cannot be `extern "C"`. Use a free function that takes the object pointer.

## Headers for both languages

The standard pattern for a C library header that C++ code can include:

```c
// gymlib.h
#ifndef GYMLIB_H
#define GYMLIB_H

#ifdef __cplusplus
extern "C" {
#endif

struct gym_session;                                   // opaque type
struct gym_session *gym_open(const char *name);
int  gym_add(struct gym_session *s, int kg);
void gym_close(struct gym_session *s);

#ifdef __cplusplus
}
#endif

#endif
```

A C compiler never sees the `extern "C"` lines because `__cplusplus` is not defined there. A C++ compiler sees them, so `gym_open` is looked up as `gym_open`, not `_Z8gym_openPKc`.

Forgetting this is the classic cross-language link error:

```sh
$ g++ main.cpp gymlib.o
undefined reference to `gym_open(char const*)'
$ nm gymlib.o | grep gym_open
0000000000000000 T gym_open
$ nm -u main.o | grep gym
                 U _Z8gym_openPKc
```

The C++ side wants the mangled name, the C side defines the plain one. Whenever an undefined reference shows a parameter list in the message, the caller was compiled as C++; if the definition has no parameter list in `nm -C`, it was compiled as C.

## Exposing C++ to C

C cannot call member functions, take references, or catch exceptions. A C++ library offers a C interface by wrapping:

```cpp
// counter.cpp, compiled with g++
#include <new>
#include <vector>

struct counter { std::vector<int> values; };   // the C side sees only a pointer

extern "C" {
counter *counter_new() noexcept {
    return new (std::nothrow) counter{};
}
int counter_push(counter *c, int v) noexcept {
    try { c->values.push_back(v); return 0; }
    catch (...) { return -1; }                  // never let an exception reach C
}
void counter_free(counter *c) noexcept { delete c; }
}
```

The rules:

- Only C types cross the boundary: integers, pointers, plain structs, opaque pointers to incomplete types.
- **Exceptions must not cross into C code.** C frames have no unwind information unless built with `-fexceptions`; an exception unwinding through them calls `std::terminate` or worse. Catch everything at the boundary and return an error code. Marking the functions `noexcept` turns a missed case into a clean `terminate`.
- Memory allocated by C++ (`new`) is freed by C++ (`counter_free`), never by C `free`.
- The final link must include the C++ runtime: link with `g++`, or add `-lstdc++`.

## Callbacks across the boundary

A C library that takes a function pointer (`qsort`, `pthread_create`, `atexit`) formally needs a function with C language linkage. In practice GCC and Clang use the same calling convention for both, so passing a normal C++ function or a captureless lambda works. Static member functions are fine too. A lambda **with captures** is not a function pointer at all; pass the state through the `void *` argument that well-designed C APIs provide:

```cpp run
#include <cstdio>
#include <cstdlib>

struct ctx { int calls; };

extern "C" int by_value(const void *a, const void *b) {
    int x = *static_cast<const int *>(a), y = *static_cast<const int *>(b);
    return (x > y) - (x < y);
}

int main() {
    int v[] = {5, 2, 9, 1};
    std::qsort(v, 4, sizeof v[0], by_value);
    std::printf("%d %d %d %d\n", v[0], v[1], v[2], v[3]); //> 1 2 5 9

    ctx c{0};
    auto visit = [](void *p, int x) { static_cast<ctx *>(p)->calls += x; };
    void (*fp)(void *, int) = visit;          // captureless lambda converts to a pointer
    fp(&c, 3); fp(&c, 4);
    std::printf("%d\n", c.calls);             //> 7
}
```

## Linkage of variables and the main function

- `extern "C" int counter;` gives a variable C linkage too, so C and C++ can share globals.
- `main` is never mangled and must not be declared `extern "C"` or overloaded.
- C++ `inline` functions and templates cannot be called from C at all; give C a non-inline wrapper.

## What to put in your notes

- Why C++ mangles, and that the linker only compares strings.
- How to read `_ZN3gym5scoreEid`: `_Z`, `N ... E`, length-prefixed names, type codes, `K` for const members.
- Return types are not mangled for ordinary functions; typedefs are replaced by real types.
- `c++filt`, `nm -C`, `abi::__cxa_demangle`, `typeid(...).name()`.
- `extern "C"`: no overloading, namespaces ignored, no member functions.
- The `#ifdef __cplusplus extern "C" {` header pattern and the error you get without it.
- Exposing C++ to C: opaque pointers, catching every exception, matching allocation and deallocation, linking with `g++`.
- Callbacks: captureless lambdas convert to function pointers; state goes through `void *`.
