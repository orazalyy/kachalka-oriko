# Shared libraries

A **shared library** (`.so`, "shared object") is linked when the program **starts**, not when it is built. Many processes map the same file into memory, a fixed library helps every program that uses it without relinking, and plugins can be loaded at run time. The price is a second linker, the **dynamic loader**, with its own rules and its own errors.

## Building and using one

Everything in this chapter uses this library:

```c
// gym.c
#include <stdio.h>
int lifted = 0;
__attribute__((visibility("hidden"))) int internal_helper(int kg) { return kg * 2; }
int add_plate(int kg) { lifted += internal_helper(kg) / 2; return lifted; }
const char *gym_name(void) { return "libgym"; }
int report(void) { printf("%s %d\n", gym_name(), lifted); return 0; }
```

```sh
$ gcc -fPIC -shared -Wl,-soname,libgym.so.1 gym.c -o libgym.so.1.0
$ ln -s libgym.so.1.0 libgym.so.1      # the name the loader looks for
$ ln -s libgym.so.1 libgym.so          # the name the build-time linker looks for
$ gcc main.c -L. -lgym -o app
$ ./app
./app: error while loading shared libraries: libgym.so.1: cannot open shared object file: No such file or directory
$ LD_LIBRARY_PATH=. ./app
libgym 45
```

The link succeeded, but the program does not start: building used `-L.`, which the loader knows nothing about. The program only recorded that it **needs** `libgym.so.1`.

## Position-independent code

A shared library is mapped at a different address in every process, so its code must work wherever it lands. `-fPIC` makes the compiler produce **position-independent code**:

- its own functions and data are reached `%rip`-relative (`PC32`), so moving the whole library does not matter;
- addresses of symbols that may come from another module are read from the **Global Offset Table** (GOT), a table of pointers the loader fills in;
- calls to such functions go through the **Procedure Linkage Table** (PLT), small stubs that jump through the GOT.

Modern distributions also build executables as PIE (`-fPIE -pie`, the default of the GCC they ship) so that ASLR can place the program itself at a random address. Linking non-PIC objects into a `.so` fails with "relocation R_X86_64_32 against ... can not be used when making a shared object; recompile with -fPIC".

## soname and versions

```sh
$ readelf -d libgym.so.1.0 | grep SONAME
 0x000000000000000e (SONAME)             Library soname: [libgym.so.1]
$ readelf -d app | grep NEEDED
 0x0000000000000001 (NEEDED)             Shared library: [libgym.so.1]
 0x0000000000000001 (NEEDED)             Shared library: [libc.so.6]
```

Three names, three purposes:

| Name | Used by | Example |
|---|---|---|
| real name | the file itself | `libgym.so.1.0` |
| **soname** | the loader at run time; recorded in `NEEDED` of every program linked against it | `libgym.so.1` |
| linker name | `-lgym` at build time | `libgym.so` |

The soname's number is the **ABI version**. Compatible updates (`1.0` → `1.1`) keep the soname, so existing programs pick up the new file through the `libgym.so.1` symlink. An incompatible change gets a new soname `libgym.so.2`; old programs keep loading `.so.1`, and both versions can be installed at once. `ldconfig` creates the soname symlinks in system directories.

## Where the loader searches

For each `NEEDED` entry without a slash, the loader `ld-linux-x86-64.so.2` tries, in order:

1. `DT_RPATH` of the program (deprecated, used only if there is no `DT_RUNPATH`);
2. `LD_LIBRARY_PATH` (ignored for setuid programs);
3. `DT_RUNPATH` of the object that needs the library;
4. the cache `/etc/ld.so.cache`, built by `ldconfig` from `/etc/ld.so.conf`;
5. the default directories `/lib64`, `/usr/lib64` (on some distributions `/lib`, `/usr/lib`).

Embedding a search path in the executable is cleaner than an environment variable. `$ORIGIN` means "the directory of this file", which makes relocatable application bundles possible:

```sh
$ gcc main.c -L. -lgym -Wl,-rpath,'$ORIGIN' -o app
$ readelf -d app | grep RUNPATH
 0x000000000000001d (RUNPATH)            Library runpath: [$ORIGIN]
$ ldd app
        linux-vdso.so.1 (0x00007f1fce102000)
        libgym.so.1 => /home/me/gym/libgym.so.1 (0x00007f1fce0c0000)
        libc.so.6 => /usr/lib/libc.so.6 (0x00007f1fcde00000)
        /lib64/ld-linux-x86-64.so.2 => /usr/lib64/ld-linux-x86-64.so.2
```

`ldd` shows what the loader would pick. Do not run `ldd` on untrusted binaries: it may execute them. `LD_DEBUG=libs ./app` prints the search in detail, `LD_DEBUG=help` lists other topics.

## Lazy binding and the PLT

The first call to `report` through the PLT jumps into the loader, which looks up `report`, writes its address into the GOT slot and jumps there. Later calls go straight through the GOT. This **lazy binding** speeds up startup for programs that call only a few of many functions.

| Option | Effect |
|---|---|
| `LD_BIND_NOW=1` or `-Wl,-z,now` | resolve everything at startup: missing symbols fail immediately, not in the middle of a run |
| `-Wl,-z,relro -Wl,-z,now` ("full RELRO") | resolve at startup, then make the GOT read-only, so a memory bug cannot overwrite it |
| `-fno-plt` | call through the GOT directly, without PLT stubs |

Many distributions build with full RELRO by default.

## Symbol interposition

All global symbols of the executable and the loaded libraries live in one **global scope**, searched in load order: the executable first, then its `NEEDED` libraries breadth-first. The first definition wins, **even for calls inside the library itself**:

```c
// override.c
const char *gym_name(void) { return "interposed"; }
```

```sh
$ gcc main.c override.c -L. -lgym -Wl,-rpath,'$ORIGIN' -o app3 && ./app3
interposed 45
$ gcc -fPIC -shared override.c -o libover.so
$ LD_PRELOAD=./libover.so ./app
interposed 45
```

`report` inside `libgym.so` calls `gym_name`, and the call went to the executable's (or the preloaded) version. This is **interposition**. It is how `LD_PRELOAD` tools replace `malloc` (jemalloc, tcmalloc), add tracing, or fake time in tests.

It also costs speed: the compiler may not inline or optimize calls between public functions of a library, because any of them could be replaced at run time. GCC's `-fno-semantic-interposition` gives up that guarantee for calls within the library:

```sh
$ gcc -O2 -fPIC -fno-semantic-interposition -shared -Wl,-soname,libgym.so.1 gym.c -o libgym.so.1.0
$ ./app3
libgym 45
```

Now `report` calls its own `gym_name` directly (here inlined), and the executable's definition no longer affects it.

## Visibility

By default every global symbol of a `.so` is exported. That makes the dynamic symbol table large, slows loading, blocks optimization and exposes internals that users then depend on.

```sh
$ nm -D --defined-only libgym.so.1.0
0000000000001127 T add_plate
0000000000001166 T gym_name
000000000000401c B lifted
0000000000001173 T report
```

`internal_helper` is missing: it was declared `visibility("hidden")`, so it is global inside the library but not exported. The usual policy is the reverse: hide everything and export a chosen API.

```c
// gym_api.h
#if defined(BUILDING_GYM)
#  define GYM_API __attribute__((visibility("default")))
#else
#  define GYM_API
#endif
GYM_API int add_plate(int kg);
```

```sh
$ gcc -fPIC -shared -fvisibility=hidden -DBUILDING_GYM gym.c -o libgym.so.1.0
```

Hidden symbols cannot be interposed, so the compiler optimizes calls to them freely. A version script (`-Wl,--version-script=gym.map`) gives the same control at link time and also adds symbol versions (chapter 14).

| Visibility | Exported | Can be interposed |
|---|---|---|
| `default` | yes | yes |
| `protected` | yes | no (calls inside the library always bind locally) |
| `hidden` | no | no |
| `internal` | no | no, and never called from outside even through a pointer (rarely used) |

## Loading at run time: dlopen

`dlopen` loads a library while the program runs; `dlsym` finds a symbol in it. This is how plugins work, and how a program can use a library only if it is installed:

```c run
#include <dlfcn.h>
#include <stdio.h>

int main(void) {
    void *lib = dlopen("libm.so.6", RTLD_NOW | RTLD_LOCAL);
    if (!lib) { printf("dlopen: %s\n", dlerror()); return 1; }
    double (*cosine)(double) = (double (*)(double))dlsym(lib, "cos");
    printf("%.1f\n", cosine(0.0));        //> 1.0
    void *missing = dlsym(lib, "no_such_function");
    printf("%s\n", missing ? "found" : "not found"); //> not found
    dlclose(lib);
}
```

- `RTLD_NOW` resolves all symbols immediately, `RTLD_LAZY` on first call.
- `RTLD_LOCAL` (the default) keeps the plugin's symbols out of the global scope, so two plugins can define the same names. `RTLD_GLOBAL` adds them, so later plugins can use them.
- `dlsym` returns `void *`. Converting it to a function pointer is not allowed by ISO C, but POSIX requires it to work.
- A C++ plugin must export its entry points as `extern "C"`, or `dlsym` needs the mangled name.
- Since glibc 2.34 these functions are in libc itself; older systems need `-ldl`.

## Static versus shared

| | Static (`.a`) | Shared (`.so`) |
|---|---|---|
| When linked | build time | every program start |
| Executable size | larger | smaller |
| Memory | a copy per program | one copy of the code for all processes |
| Updates | relink every program | replace one file |
| Deployment | one self-contained file | the right `.so` versions must be present |
| Startup | faster | symbol lookup and relocation cost |
| Interposition, plugins | no | yes |

## What to put in your notes

- What `-fPIC` changes, and what the GOT and PLT are for.
- Real name, soname, linker name, and how soname versions express ABI compatibility.
- The loader's search order; `LD_LIBRARY_PATH`, `RUNPATH`, `$ORIGIN`, `ldconfig`, `ldd`, `LD_DEBUG`.
- Lazy binding, `-z now`, full RELRO.
- Interposition and `LD_PRELOAD`, and what `-fno-semantic-interposition` changes.
- `-fvisibility=hidden` with an export macro; the four visibility kinds.
- `dlopen`/`dlsym`/`dlclose`, `RTLD_NOW`/`LAZY`/`LOCAL`/`GLOBAL`, `extern "C"` for plugins.
