# ABI, API and versioning

A library has two contracts with its users. The **API** is what source code relies on: names, types, function signatures, semantics. The **ABI** is what already-compiled code relies on: symbol names, calling conventions, the size and layout of every type that crosses the boundary. A change can keep the API and still break every binary built against the old version.

## API versus ABI

| Change | Source still compiles? | Old binaries still work? |
|---|---|---|
| Add a new function | yes | yes |
| Add a field at the end of a public struct | yes | **no** if users allocate it or embed it |
| Reorder fields of a public struct | yes | **no** |
| Change `int` to `long` in a parameter | usually yes | **no** (different register use or mangled name) |
| Add a parameter with a default value (C++) | yes | **no**: the mangled name changes |
| Add a virtual function to a class | yes | **no**: vtable slots move |
| Make an inline function do something else | yes | old binaries keep the old inlined code |
| Rename a function, keep a macro alias | yes | **no**: the old symbol is gone |
| Change a `#define` constant | yes | old binaries keep the old value |

The common thread: anything the **compiler of the user's code** turned into constants (sizes, offsets, vtable positions, inline bodies, enum and macro values) is frozen inside their binary.

## Why struct layout is ABI

```c
// gym.h, version 1
struct session { int id; int kg; };
void session_init(struct session *s);
```

A user writes `struct session s; session_init(&s);`. Their compiler reserves 8 bytes on the stack. Version 2 adds `char note[64];` at the end and `session_init` writes 72 bytes: the old binary's stack is now overwritten. Recompiling the user's program fixes it, but the point of a shared library is that users do not recompile.

## Opaque types

The C answer is to never show the layout:

```c
// gym.h
struct session;                                  // incomplete: users cannot see inside
struct session *session_open(int id);            // the library allocates
int  session_add(struct session *s, int kg);
int  session_total(const struct session *s);
void session_close(struct session *s);           // the library frees
```

Users only hold pointers, and all access goes through functions. The library can add, remove and reorder fields freely. `FILE` in `<stdio.h>`, `sqlite3`, `pthread_t` handles and most stable C libraries work this way. The cost is a heap allocation per object and a function call per access.

When a struct must be public (performance, stack allocation), common tricks are a leading `size` field that the caller sets to `sizeof(struct ...)` so the library knows which version it got, and reserved fields for future use.

## The pimpl idiom in C++

C++ classes expose their private members in the header, so changing them changes `sizeof` and breaks the ABI. **Pimpl** ("pointer to implementation") moves them out:

```cpp
// counter.hpp
#include <memory>
class counter {
public:
    counter();
    ~counter();                       // must be defined in the .cpp, where impl is complete
    counter(counter &&) noexcept;
    counter &operator=(counter &&) noexcept;
    void add(int v);
    int total() const;
private:
    struct impl;                      // declared only
    std::unique_ptr<impl> p;          // the layout of counter is now one pointer, forever
};

// counter.cpp
struct counter::impl { std::vector<int> values; long cache = 0; };
counter::counter() : p(std::make_unique<impl>()) {}
counter::~counter() = default;        // here impl is complete, so unique_ptr can delete it
counter::counter(counter &&) noexcept = default;
counter &counter::operator=(counter &&) noexcept = default;
```

The destructor and move operations are declared in the header and defaulted in the `.cpp`, because `std::unique_ptr<impl>` needs the complete type to delete it. Pimpl also cuts compile times: users of `counter.hpp` do not include `<vector>` or anything else the implementation needs.

Other C++ ABI rules: do not add virtual functions to a released class (append-only is still risky with derived classes), do not change inline functions' behavior in incompatible ways, and keep exceptions and STL types out of interfaces that must survive compiler upgrades.

## soname bumps

On Linux the soname carries the ABI version (chapter 9). The policy:

- compatible change (new functions, bug fixes): same soname, new real name `libgym.so.1.4`;
- incompatible change: new soname `libgym.so.2`; old programs keep using `libgym.so.1`, which stays installed.

Libtool's `-version-info current:revision:age` and CMake's `VERSION`/`SOVERSION` properties compute these names for you. Tools such as `abi-compliance-checker` and `libabigail` (`abidiff`) compare two builds of a library and report ABI breaks automatically.

## Symbol versioning

glibc never bumps its soname (`libc.so.6` since 1997). Instead every symbol carries a **version**, and one library can contain several implementations of the same function:

```sh
$ objdump -T /usr/lib/libc.so.6 | grep -E ' (memcpy|realpath)$'
00000000000465c0 g    DF .text  00000000000009ea  GLIBC_2.3   realpath
00000000001ae050 g    DF .text  0000000000000021 (GLIBC_2.2.5) realpath
00000000001b1a30 g    DF .text  0000000000000033 (GLIBC_2.2.5) memcpy
00000000000c2c60 g   iD  .text  00000000000000b6  GLIBC_2.14  memcpy
```

When `memcpy` stopped promising to work for overlapping buffers, glibc 2.14 added a new version; programs linked earlier still bind to `memcpy@GLIBC_2.2.5`, which keeps the old behavior. New programs get the default version (`@@`, shown without parentheses).

The same works for your library, with a version script and `.symver`:

```c
// v.c
int old_add(int a, int b) { return a + b; }
int new_add(int a, int b, int c) { return a + b + c; }
__asm__(".symver old_add, gym_add@GYM_1.0");      // the old ABI, for old binaries
__asm__(".symver new_add, gym_add@@GYM_2.0");     // @@ marks the default for new links
int gym_ver(void) { return 2; }
```

```text
# v.map
GYM_1.0 { global: gym_ver; gym_add; local: *; };
GYM_2.0 { global: gym_add; } GYM_1.0;
```

```sh
$ gcc -fPIC -shared -Wl,--version-script=v.map v.c -o libgym.so
$ readelf --dyn-syms -W libgym.so | grep gym_ | awk '{print $8}'
gym_ver@@GYM_1.0
gym_add@GYM_1.0
gym_add@@GYM_2.0
```

`local: *` also hides every symbol not listed, which is the link-time equivalent of `-fvisibility=hidden`.

A side effect: a program built on a new distribution may need `GLIBC_2.38` and refuse to start on an older one ("version `GLIBC_2.38' not found"). That is why portable binaries are built on the **oldest** system they must support, or linked statically against musl.

## The libstdc++ dual ABI

C++11 required changes to `std::string` (no copy-on-write) and `std::list` (O(1) `size()`), which changed their layout. GCC 5 kept both versions: the new ones live in an inline namespace `std::__cxx11`, so their mangled names differ (`NSt7__cxx1112basic_stringIcSt11char_traitsIcESaIcEEE`). The macro `_GLIBCXX_USE_CXX11_ABI` (default `1`) selects which one a translation unit uses.

Mixing objects compiled with different settings gives link errors mentioning `__cxx11`, or worse, if `std::string` is passed between them. The lesson generalizes: a C++ interface that passes standard library types ties both sides to the same standard library ABI.

## Designing a stable C interface

A checklist used by long-lived libraries (SQLite, zlib, libcurl):

- Opaque handles with create/destroy functions; no public structs that users allocate.
- Fixed-width types (`int32_t`, `uint64_t`, `size_t`) instead of `long` where layout matters.
- Every function returns an error code; no `errno`-only signaling, no exceptions, no `longjmp` across the boundary.
- The library frees what it allocates; provide `lib_free()` instead of letting users call `free` (they may use another allocator).
- A version function (`gym_version()`) and version macros, so users can check both at compile time and at run time.
- Functions are only added, never changed. A changed behavior gets a new name (`gym_open2`) or a symbol version.
- Exported symbols use a prefix (`gym_`) and everything else is hidden.

## What to put in your notes

- API versus ABI, and the table of changes that keep one but break the other.
- Why struct size and layout are part of the ABI.
- Opaque types in C, the `size` field trick, and pimpl in C++ (with destructor in the `.cpp`).
- soname bumps for incompatible changes; `abidiff`.
- Symbol versioning: `@` versus `@@`, version scripts, `.symver`, why glibc never changes its soname, and the "GLIBC_x.y not found" error.
- The libstdc++ dual ABI and `__cxx11`.
- The stable C interface checklist.
