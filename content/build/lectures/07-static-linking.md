# Static linking and archives

The linker's algorithm is simple, and most "undefined reference" puzzles come from not knowing it. This chapter follows `ld` (GNU binutils); `gold`, `lld` and `mold` are compatible in the cases that matter here, with one exception noted below.

## Objects are always linked whole

Every `.o` file named on the command line is included completely: all its sections, all its symbols, whether anything uses them or not. If two of them define the same strong symbol, the link fails:

```sh
$ gcc main.o util.o util_copy.o
/usr/bin/ld: util_copy.o: in function `parse':
util_copy.c:(.text+0x0): multiple definition of `parse'; util.o:util.c:(.text+0x0): first defined here
```

## Archives are searched, not linked

A **static library** (`libfoo.a`) is an **archive**: a bundle of `.o` files with an index of the symbols they define, built with `ar`.

```sh
$ ar rcs libcube.a cube.o un.o     # r: insert, c: create, s: write the symbol index
$ ar t libcube.a                    # list members
cube.o
un.o
$ nm -A libcube.a                   # symbols, prefixed with member name
```

The linker takes a member out of an archive **only if it defines a symbol that is currently undefined**. Members nobody needs are not linked at all. That is the whole reason archives exist: link against the C library and get only the functions you call.

## The algorithm

The linker processes the command line **left to right**, keeping a set `U` of symbols that are referenced but not yet defined:

1. An object file: add all its definitions; add its undefined references to `U`; remove from `U` what it defines.
2. An archive: repeatedly look for members that define something in `U`; extract each such member as if it were an object file (which may add new symbols to `U`), until no member helps. Then **forget the archive**.
3. At the end, anything left in `U` is an "undefined reference" error (weak undefined symbols excepted).

The rule "forget the archive" is the source of all link-order problems.

## Link order

Suppose `main.o` calls `cube`, `cube` lives in `libcube.a` and calls `sq`, and `sq` lives in `libsq.a`:

```sh
$ gcc main.o -L. -lcube -lsq -o app     # works
$ ./app
27
$ gcc main.o -L. -lsq -lcube -o app
/usr/bin/ld: ./libcube.a(cube.o): in function `cube':
cube.c:(.text+0x11): undefined reference to `sq'
```

In the second order, when `libsq.a` is scanned, `U = {cube}`: nobody needs `sq` yet, so nothing is taken. Then `libcube.a` provides `cube`, which adds `sq` to `U`, but `libsq.a` is already behind. The rule:

> A library must come **after** everything that uses it.

The same applies to object files versus libraries. Putting libraries first is a classic mistake:

```sh
$ gcc -L. -lcube -lsq main.o
/usr/bin/ld: main.o: in function `main':
main.c:(.text+0xa): undefined reference to `cube'
```

When the libraries were scanned, `U` was empty. This is why `gcc -lm prog.c` can fail while `gcc prog.c -lm` works.

> [note] `lld` (LLVM's linker) and `mold` remember every archive's symbols and do not depend on order in this way. A project that links fine with `lld` may fail with GNU `ld`, so keep the correct order anyway.

## Circular dependencies

If `liba.a` needs `libb.a` and `libb.a` needs `liba.a`, no single order works. Options:

```sh
$ gcc main.o -la -lb -la                                # repeat a library
$ gcc main.o -Wl,--start-group -la -lb -Wl,--end-group  # rescan the group until nothing changes
```

`--start-group` costs more link time for large groups. A cycle between libraries usually means the split is wrong; consider merging them or extracting the shared part into a third library.

## --whole-archive

Sometimes you need a member that nobody references, for example a file whose only purpose is a static constructor that registers a plugin. The search rule never pulls it in:

```sh
$ gcc main.o -Wl,--whole-archive -lplugins -Wl,--no-whole-archive -o app
```

Every member of `libplugins.a` is now linked as if it were a `.o` file. Close the option with `--no-whole-archive`, or the C library will be pulled in whole too and produce duplicate symbols.

## Reading linker errors

```text
/usr/bin/ld: ./libcube.a(cube.o): in function `cube':
cube.c:(.text+0x11): undefined reference to `sq'
```

- The **first line** names the object that needs the symbol (here a member of an archive) and the function containing the reference.
- `(.text+0x11)` is the offset of the reference inside that section; with `-g`, a line number appears instead.
- The **symbol** at the end is what is missing.

Checklist for "undefined reference to X":

| Check | How |
|---|---|
| Is X defined anywhere? | `nm -A *.o *.a \| grep ' T X$'` |
| Is that object or library on the command line? | read the link command (`make V=1`, `cmake --build . -v`) |
| Does the library come after its users? | reorder |
| C++ name versus C name? | `nm` shows `_Z...` on one side and plain `X` on the other: missing `extern "C"` (chapter 8) |
| Different parameter types in C++? | `nm -C` shows `f(int)` needed and `f(long)` defined: the declaration does not match the definition |
| Is the function `static` or `inline` (C99 inline) in its file? | it has no external symbol (chapter 10) |
| A template defined in a `.cpp` file? | it was never instantiated (chapter 10) |

## The map file

To see what the linker actually did, ask for a map:

```sh
$ gcc main.o -L. -lcube -lsq -Wl,-Map=app.map -o app
$ less app.map
Archive member included to satisfy reference by file (symbol)

./libcube.a(cube.o)           main.o (cube)
./libsq.a(sq.o)               ./libcube.a(cube.o) (sq)
...
```

The first part explains **why** each archive member was linked. The rest lists every section with its final address and size, which answers "what takes space in my binary". `-Wl,--trace-symbol=sq` (`-y sq`) prints every file that defines or references `sq`, and `-Wl,--verbose` shows which library files were tried.

## Fully static executables

By default `gcc` links the C library dynamically (chapter 9). `-static` links everything from `.a` files:

```sh
$ gcc -static main.o -o app && ldd app
        not a dynamic executable
```

Static executables start faster and run on any Linux with a compatible kernel, which is why they are popular for containers and tools. The costs: a larger file, no security updates from the system's libraries, and glibc's functions that load modules at run time (`getpwnam`, `getaddrinfo` with NSS) warn that they still need the shared libraries. musl libc is designed for static linking.

## What to put in your notes

- Objects are linked whole; archive members only when they define a currently undefined symbol.
- The left-to-right algorithm with the set `U` and "forget the archive".
- Why libraries go after their users, with the failing and working command lines.
- Circular dependencies: repeating the library or `--start-group`.
- `--whole-archive` for members nobody references.
- How to read an undefined reference message, and the checklist.
- `-Wl,-Map=`, `--trace-symbol`, `--verbose`.
- What `-static` gives and costs.
