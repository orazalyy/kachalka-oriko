# Static initialization and program start

Objects with static storage duration (globals, `static` locals, static data members) exist before `main` runs and after it returns. When exactly they are initialized, and in which order, is one of the few places where C and C++ differ sharply, and where large C++ programs break in ways that depend on link order.

## C: everything is a constant

In C, a static object can only be initialized with a **constant expression**. The value is computed by the compiler and stored in `.data` (or the object goes to `.bss` if it is zero). Nothing runs at startup:

```c bad
#include <stdlib.h>

int size = 16;
int *buffer = malloc(16);     // error: initializer element is not constant

int main(void) { return buffer == 0; }
```

Addresses of static objects and functions are constants, so `int *p = &size;` and tables of function pointers are fine. Everything that needs code goes into an explicit `init()` called from `main`. This is why C has no "initialization order" problem at all.

## C++: constant and dynamic initialization

C++ allows any expression:

```cpp
int table_size = 64;                       // constant initialization
std::string app_name = "gym";              // dynamic: a constructor runs
std::vector<int> primes = compute_primes(); // dynamic: a function runs
```

Every static object goes through two phases:

1. **Static initialization**, at compile time: zero-initialization of everything, then **constant initialization** where the initializer is a constant expression. These values are in the binary's `.data` and `.bss`.
2. **Dynamic initialization**, at run time before `main`: constructors and initializer functions, compiled into a function that the startup code calls (through `.init_array`).

Within one translation unit, dynamic initialization happens **in order of definition**. Across translation units, the order is **unspecified**. With GNU `ld` it usually follows the order of object files on the command line, but nothing guarantees that, and LTO or a different linker can change it.

## The static initialization order problem

```cpp
// log.cpp
std::string log_prefix = "[gym] ";

// config.cpp
extern std::string log_prefix;
std::string banner = log_prefix + "ready";     // reads another file's global
```

If `config.cpp` is initialized first, `log_prefix` is still zero-initialized memory, not a constructed `std::string`. Reading it is undefined behavior: it may give an empty string, crash, or work until someone reorders the link line. This is the "static initialization order fiasco".

The same issue exists in destruction: globals are destroyed in reverse order of construction, so a destructor that uses a global from another file may find it already destroyed.

## Fix 1: construct on first use

A `static` local variable is initialized the first time control passes through its declaration. Wrapping the global in a function makes the dependency explicit and the order correct:

```cpp
const std::string &log_prefix() {
    static const std::string prefix = "[gym] ";
    return prefix;
}
std::string banner = log_prefix() + "ready";    // always initialized first
```

Since C++11 this initialization is **thread-safe**: if two threads call `log_prefix()` at once, one constructs and the other waits. GCC implements it with a guard variable and `__cxa_guard_acquire`. The check costs a load and a branch on every call after the first.

To avoid destruction-order problems too, the object can be intentionally leaked: `static auto *p = new std::string("[gym] "); return *p;`. It is never destroyed, so no destructor can run too early.

## Fix 2: make it constant

If the value can be computed at compile time, it never needs dynamic initialization:

```cpp
constexpr int max_plates = 18;                  // constant, internal linkage
constexpr std::string_view prefix = "[gym] ";   // constant: string_view has a constexpr constructor
constinit int counter = 0;                      // C++20: must be constant-initialized, stays mutable
```

`constinit` (C++20) does not make the variable `const`; it makes the compiler **reject** the code if initialization would be dynamic. It turns a silent ordering bug into a compile error:

```cpp bad
#include <string>

std::string make() { return "x"; }
constinit std::string name = make();   // error: not a constant initializer

int main() {}
```

## Order before and after main

```cpp run
#include <cstdio>
#include <cstdlib>

struct Noisy {
    const char *n;
    Noisy(const char *s) : n(s) { std::printf("construct %s\n", n); }
    ~Noisy() { std::printf("destroy %s\n", n); }
};

Noisy first("global 1");
Noisy second("global 2");

Noisy &config() {
    static Noisy c("local static");
    return c;
}

static void bye() { std::puts("atexit"); }

int main() {
    std::puts("main starts");
    std::atexit(bye);
    config();
    config();
    std::puts("main ends");
}
//> construct global 1
//> construct global 2
//> main starts
//> construct local static
//> main ends
//> destroy local static
//> atexit
//> destroy global 2
//> destroy global 1
```

The rules visible here:

- globals of one file are constructed in definition order before `main`;
- a function-local static is constructed once, at the first call;
- after `main` returns, `exit` runs `atexit` handlers and destructors of static objects **in the reverse order of registration or construction**, interleaved. `config`'s object was constructed after `bye` was registered, so it is destroyed before `bye` runs.

`std::quick_exit` and `_Exit` skip destructors; `abort` and a crash skip everything, including flushing `stdio` buffers.

## GCC constructor attributes

C code can run functions before `main` with a GCC extension:

```c run
#include <stdio.h>

__attribute__((constructor)) static void setup(void) { puts("before main"); }
__attribute__((destructor)) static void teardown(void) { puts("after main"); }

int main(void) { puts("main"); }
//> before main
//> main
//> after main
```

They are called through the same `.init_array` / `.fini_array` mechanism as C++ global constructors. `constructor(101)` takes a priority (101 to 65535, lower runs first) for ordering within a binary; across files and relative to C++ global constructors without priorities, the order is not something to rely on. Shared libraries use constructors to initialize themselves when loaded.

## Where the startup code lives

1. The kernel maps the program and the loader, and jumps to the loader.
2. The loader maps `NEEDED` libraries, performs relocations, and runs each library's initializers, dependencies first.
3. It jumps to `_start` in `crt1.o`, which calls `__libc_start_main`.
4. That runs the executable's `.init_array` (C++ dynamic initialization, constructor attributes), then calls `main(argc, argv, envp)`.
5. When `main` returns, `exit` runs `atexit` handlers and destructors, flushes `stdio`, runs `.fini_array`, and calls `_exit`.

Because a library's initializers run before the executable's, a library's global can safely be used by the program's globals. The reverse is not true.

## Static objects in shared libraries and threads

- Each `dlopen` runs the library's initializers; `dlclose` may run its destructors, if the library is really unloaded.
- `thread_local` variables are initialized per thread, on first use in that thread (or at thread start for constant ones), and destroyed when the thread exits.
- Function-local statics are shared by all threads; only their initialization is synchronized, not later access.

## What to put in your notes

- C: static initializers must be constants; no code runs before `main` (except extensions).
- C++: zero and constant initialization first, then dynamic initialization in definition order within a file and unspecified order across files.
- The order fiasco for construction and destruction, with an example.
- Construct on first use; thread-safe local statics since C++11; the intentional leak.
- `constexpr` and C++20 `constinit`.
- Destruction in reverse order, interleaved with `atexit`; `quick_exit`, `_Exit`, `abort`.
- `__attribute__((constructor/destructor))` and priorities.
- The startup sequence from the kernel to `main` and back.
