# From source to executable

`gcc main.c` looks like one step, but it runs four separate programs in a row. Each one has its own input, its own output and its own kind of errors. Knowing which stage complains is half of fixing a build.

## The four stages

| Stage | Program | Input | Output | Flag to stop after it |
|---|---|---|---|---|
| Preprocess | `cc1 -E` (built into the compiler) | `.c` + headers | one big `.i` file | `-E` |
| Compile | `cc1` / `cc1plus` | `.i` / `.ii` | assembly `.s` | `-S` |
| Assemble | `as` | `.s` | object file `.o` | `-c` |
| Link | `ld` (through `collect2`) | `.o`, `.a`, `.so` | executable or library | (none, it is the last) |

`gcc` and `g++` are **drivers**: they look at file extensions and flags, run the right programs and pass the right options. `gcc -v main.c` prints every command it runs.

```sh
$ gcc -E main.c -o main.i      # preprocess only
$ gcc -S main.i -o main.s      # compile to assembly
$ gcc -c main.s -o main.o      # assemble
$ gcc main.o -o main           # link
$ gcc -save-temps main.c       # all four, keeping main.i, main.s, main.o
```

> [note] `gcc -c a.c b.c` produces `a.o` and `b.o` and stops. `-o` with `-c` is allowed only for a single input file.

## Translation units

The compiler never sees your project. It sees one **translation unit** at a time: a `.c` or `.cpp` file after the preprocessor has pasted in every `#include` and expanded every macro.

Consequences:

- A function defined in `a.c` is invisible while `b.c` is compiled. `b.c` needs a **declaration** (usually from a header) to call it.
- Types, macros and `static` functions do not exist across translation units. Each unit must get its own copy of a type definition, normally from the same header.
- Nothing checks that two units agree. If `a.c` defines `int f(int)` and `b.c` declares `int f(double)`, both compile and the bug appears at run time.

The **linker** is the first program that looks at all units together, and it sees only names and bytes, not types.

## What the preprocessor produces

The preprocessor works on text (more precisely, on tokens). It knows nothing about C: it does not know what a function or a type is.

```c run
#include <stdio.h>

#define SQUARE(x) ((x) * (x))
#define GREETING "hi"

int main(void) {
    printf("%s %d\n", GREETING, SQUARE(7)); //> hi 49
    printf("%d\n", __LINE__);               //> 8
}
```

After `gcc -E`, this file is several hundred lines long: the whole of `stdio.h` and everything it includes comes first, then your code with `GREETING` replaced by `"hi"` and `SQUARE(7)` by `((7) * (7))`. Lines that start with `#` in `.i` files are **line markers** (`# 5 "main.c"`): they let the compiler report errors at the original file and line.

## What the compiler produces

The compiler proper turns one translation unit into assembly for one target. This is where types are checked, code is optimized and most errors and warnings come from.

```sh
$ gcc -O2 -S square.c -o -
square:
        movl    %edi, %eax
        imull   %edi, %eax
        ret
```

The output still uses **names**: a call to `printf` is `call printf`, a global is referred to by its name. The compiler does not know the final addresses.

## What the assembler produces

The assembler translates assembly into machine code and packs it into an **object file** (ELF on Linux). An object file holds:

- sections of bytes: code (`.text`), initialized data (`.data`), read-only data (`.rodata`), the size of zeroed data (`.bss`);
- a **symbol table**: which names this file defines and which it needs from elsewhere;
- **relocations**: places in the bytes that must be patched once the addresses of those names are known.

```sh
$ gcc -c main.c && nm main.o
0000000000000000 T main
                 U printf
```

`T` means "defined in `.text`", `U` means "undefined here, someone else must provide it". Chapter 6 covers this in detail.

## What the linker does

The linker takes object files and libraries and produces one executable:

1. **Symbol resolution**: every `U` must match exactly one definition somewhere.
2. **Layout**: it concatenates all `.text` sections, all `.data` sections and so on, and assigns final addresses.
3. **Relocation**: it patches every hole with the real address.

Errors at this stage look different from compiler errors: there is no line number, only the name of the object file and the symbol.

```sh
$ gcc main.o -o main
/usr/bin/ld: main.o: in function `main':
main.c:(.text+0x5): undefined reference to `helper'
collect2: error: ld returned 1 exit status
```

`collect2` and `ld` in the message are the sign that the code compiled fine and only linking failed.

## Who calls main

Your program does not start at `main`. The linker adds startup files from the C library: `crt1.o` (`_start`), `crti.o`, `crtn.o`, plus `crtbegin.o` / `crtend.o` from GCC. `_start` sets up the stack and arguments, runs constructors, calls `main`, and passes its return value to `exit`.

```c run
#include <stdio.h>
#include <stdlib.h>

static void bye(void) { puts("atexit handler"); }

int main(void) {
    atexit(bye);
    puts("main");
    return 0;
}
//> main
//> atexit handler
```

Returning from `main` is the same as calling `exit` with that value, so `atexit` handlers and buffer flushing happen after `main` returns.

## gcc versus g++

Both drivers can compile both languages; the extension chooses the language (`.c` is C, `.cpp`, `.cc`, `.cxx` are C++). The real difference is at link time: `g++` adds `-lstdc++` (the C++ standard library) and links with C++ support for exceptions.

```sh
$ gcc prog.cpp            # compiles as C++, but:
undefined reference to `std::cout'
$ g++ prog.cpp            # works
```

> [cpp] Link C++ programs with `g++` (or `gcc ... -lstdc++`), even when most files are C. The language of `main` does not matter; what matters is whether any object needs the C++ runtime.

## Errors by stage

| Message looks like | Stage | Typical cause |
|---|---|---|
| `fatal error: foo.h: No such file or directory` | preprocessor | wrong `-I` path or file name |
| `error: unknown type name 'size_t'` | compiler | a missing `#include` |
| `warning: implicit declaration of function` | compiler (C) | calling a function with no declaration |
| `undefined reference to 'f'` | linker | the definition is not in any linked object |
| `multiple definition of 'x'` | linker | the same global defined in two units |
| `error while loading shared libraries` | dynamic loader, at run time | a `.so` not found |

> [c] In C before C99, calling an undeclared function was allowed and assumed `int f()`. GCC 14 and later make it an error (`-Werror=implicit-function-declaration`), because the guessed signature silently breaks calls with `double`, pointers or `long`.

## Separate compilation in practice

The point of all this is **separate compilation**: change one `.c` file, recompile only that file, then relink. For a project of 1000 files that is the difference between one second and ten minutes.

```sh
$ gcc -c util.c            # util.o
$ gcc -c main.c            # main.o
$ gcc main.o util.o -o app
# edit util.c
$ gcc -c util.c && gcc main.o util.o -o app
```

The cost is that every unit must see consistent declarations, which is the job of headers (chapter 5), and something must remember what to rebuild, which is the job of `make` (chapter 12).

## What to put in your notes

- The four stages, their programs, inputs and outputs, and the flags `-E`, `-S`, `-c`, `-save-temps`, `-v`.
- What a translation unit is and why the compiler cannot see other files.
- What an object file contains: sections, symbol table, relocations; `T` and `U` in `nm`.
- The three jobs of the linker: resolution, layout, relocation.
- How to tell a compiler error from a linker error from a loader error.
- Why C++ programs must be linked with `g++`.
- `_start`, `crt1.o`, and what happens before and after `main`.
