# Build systems: make and CMake

Separate compilation needs something that remembers which files depend on which and rebuilds only what changed. `make` has done that since 1976 and still underlies most C and C++ builds; CMake generates its input (or Ninja's) from a higher-level description.

## Rules and timestamps

A `Makefile` is a list of **rules**:

```make
app: main.o util.o
	gcc main.o util.o -o app

main.o: main.c util.h
	gcc -c main.c

util.o: util.c util.h
	gcc -c util.c
```

`target: prerequisites`, then the **recipe**: shell commands, each line starting with a **tab** (spaces give "missing separator"). Running `make app` (or just `make`, which builds the first target):

1. brings every prerequisite up to date first, recursively;
2. rebuilds the target if it does not exist or if any prerequisite has a **newer modification time**;
3. stops at the first failing command.

Edit `util.h`, and `make` rebuilds `main.o`, `util.o` and `app`. Edit `main.c`, and only `main.o` and `app`. Each recipe line runs in its own shell, so `cd dir` on one line does not affect the next; join them with `&&` or `\`.

## Variables and automatic variables

```make
CC      = gcc
CFLAGS  = -std=c17 -O2 -Wall -Wextra
LDLIBS  = -lm
OBJS    = main.o util.o vec.o

app: $(OBJS)
	$(CC) $(LDFLAGS) $^ $(LDLIBS) -o $@

%.o: %.c
	$(CC) $(CPPFLAGS) $(CFLAGS) -c $< -o $@
```

| Variable | Value inside a recipe |
|---|---|
| `$@` | the target |
| `$<` | the first prerequisite |
| `$^` | all prerequisites, without duplicates |
| `$?` | prerequisites newer than the target |
| `$*` | the stem matched by `%` in a pattern rule |

`%.o: %.c` is a **pattern rule**: it says how to make any `.o` from the `.c` with the same stem. Make also has built-in rules (it already knows how to build `x.o` from `x.c` using `$(CC) $(CPPFLAGS) $(CFLAGS) -c`), which is why tiny Makefiles work at all. The conventional names `CC`, `CXX`, `CFLAGS`, `CXXFLAGS`, `CPPFLAGS` (preprocessor flags such as `-I` and `-D`), `LDFLAGS` (linker options such as `-L`) and `LDLIBS` (`-l` libraries, which must come after the objects) let users override settings: `make CFLAGS=-O0`.

Two kinds of assignment matter:

| Form | Meaning |
|---|---|
| `X = $(Y)` | recursive: expanded every time `X` is used, so later changes to `Y` show up |
| `X := $(Y)` | simple: expanded once, now |
| `X ?= value` | only if `X` is not set yet (for example from the environment) |
| `X += more` | append |

## Phony targets

```make
.PHONY: all clean test

all: app

clean:
	rm -f app $(OBJS) $(OBJS:.o=.d)

test: app
	./app --self-test
```

`clean` creates no file named `clean`. Without `.PHONY`, a file called `clean` in the directory would make `make clean` say "is up to date" and do nothing. `.PHONY` also skips the implicit rule search for those names.

## Header dependencies

The rule `main.o: main.c util.h` lists the header by hand, and hand-written lists go stale. GCC can write them:

| Flag | Effect |
|---|---|
| `-MMD` | while compiling, write `main.d` with a rule listing every non-system header used |
| `-MD` | the same, including system headers |
| `-MP` | add an empty rule for each header, so deleting a header does not break the build |
| `-MF file` | choose the name of the dependency file |
| `-MM` / `-M` | only print the dependencies, do not compile |

```make
CPPFLAGS += -MMD -MP
-include $(OBJS:.o=.d)
```

```sh
$ cat main.d
main.o: main.c util.h vec.h
util.h:
vec.h:
```

`-include` (with the dash) ignores the missing `.d` files of the first build: on a clean build everything is compiled anyway. After that, the dependencies are always exact. This four-line pattern is the single most important improvement to a hand-written Makefile.

## A complete small Makefile

```make
CC       = gcc
CFLAGS   = -std=c17 -O2 -g -Wall -Wextra
CPPFLAGS = -Iinclude -MMD -MP
LDLIBS   = -lm

SRCS := $(wildcard src/*.c)
OBJS := $(SRCS:src/%.c=build/%.o)

.PHONY: all clean
all: build/app

build/app: $(OBJS)
	$(CC) $(LDFLAGS) $^ $(LDLIBS) -o $@

build/%.o: src/%.c | build
	$(CC) $(CPPFLAGS) $(CFLAGS) -c $< -o $@

build:
	mkdir -p $@

clean:
	rm -rf build

-include $(OBJS:.o=.d)
```

`| build` is an **order-only prerequisite**: the directory must exist before compiling, but its timestamp (which changes whenever a file is added) must not trigger rebuilds.

## Parallel builds and pitfalls

`make -j8` builds up to 8 independent targets at once. It is only correct if every real dependency is declared; a missing edge works serially and fails randomly in parallel. `make -j$(nproc)` is the normal way to build.

Common problems:

| Symptom | Cause |
|---|---|
| "Nothing to be done" after editing a header | header not in the dependencies; use `-MMD -MP` |
| everything rebuilds every time | a target never gets created (wrong file name), or a prerequisite is always newer (a directory, a generated file) |
| changing `CFLAGS` does not rebuild | make tracks file times, not flags; `make clean` or write flags into a file that objects depend on |
| works with `-j1`, fails with `-j8` | an undeclared dependency, often on a generated header |
| clock skew warnings | files from another machine with times in the future |

## Recursive versus non-recursive make

Large projects once ran `make -C subdir` for each directory. Each sub-make sees only its own part of the graph, so cross-directory dependencies are lost and parallelism is limited. A single make process that includes per-directory fragments (`include src/module.mk`) sees the whole graph. Most new projects instead let CMake or Meson generate the build.

## CMake in one page

CMake describes **targets** and their properties; it generates Makefiles or (better) Ninja files.

```cmake
cmake_minimum_required(VERSION 3.20)
project(gym LANGUAGES C CXX)

set(CMAKE_C_STANDARD 17)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

add_library(gymcore STATIC src/plates.c src/session.c)
target_include_directories(gymcore PUBLIC include)
target_compile_options(gymcore PRIVATE -Wall -Wextra)
target_link_libraries(gymcore PUBLIC m)

add_executable(gym src/main.cpp)
target_link_libraries(gym PRIVATE gymcore)
```

```sh
$ cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release
$ cmake --build build -j
$ cmake --build build -v       # show the real compiler commands
```

The key idea is **usage requirements**:

| Keyword | Applies to the target itself | Propagates to targets that link it |
|---|---|---|
| `PRIVATE` | yes | no |
| `INTERFACE` | no | yes |
| `PUBLIC` | yes | yes |

`gymcore`'s headers in `include/` are `PUBLIC`, so `gym` automatically gets `-Iinclude` and `-lm` just by linking `gymcore`. Its warning flags are `PRIVATE`, so they do not leak. CMake also computes header dependencies and the correct link order of libraries for you.

`CMAKE_BUILD_TYPE` selects flag sets: `Debug` (`-g`), `Release` (`-O3 -DNDEBUG`), `RelWithDebInfo` (`-O2 -g -DNDEBUG`), `MinSizeRel` (`-Os -DNDEBUG`). Build directories are separate from the source (`-B build`), so several configurations can coexist.

## compile_commands.json

`CMAKE_EXPORT_COMPILE_COMMANDS` (or `bear -- make` for plain Makefiles) writes the exact compiler command of every file into `compile_commands.json`. Editors and tools (`clangd`, `clang-tidy`) read it to understand include paths and macros, so navigation and diagnostics match the real build.

## What to put in your notes

- Rule syntax, the tab, and how make decides to rebuild from timestamps.
- `$@`, `$<`, `$^`, `$*`; pattern rules; the conventional variable names, and why `LDLIBS` comes after the objects.
- `=` versus `:=` versus `?=`.
- `.PHONY` and order-only prerequisites.
- `-MMD -MP` with `-include $(OBJS:.o=.d)`.
- `make -j` needs complete dependencies; the table of common symptoms.
- CMake targets, `PRIVATE`/`PUBLIC`/`INTERFACE`, build types, out-of-source builds.
- `compile_commands.json` and what uses it.
