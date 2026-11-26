# Object files and symbols

An object file is the contract between the compiler and the linker. Reading one with `nm`, `readelf` and `objdump` answers most "why does it not link" questions in seconds. On Linux the format is **ELF** (Executable and Linkable Format); executables and shared libraries use it too.

## The example

All output in this chapter comes from this file, compiled with `gcc -O0 -fno-pie -c obj.c` on x86-64 Linux:

```c
#include <stdio.h>
int counter = 5;
int zeroed;
static int hidden = 7;
const char banner[] = "gym";
extern int shared;
__attribute__((weak)) int tune = 1;
__attribute__((weak)) void hook(void);
static void helper(void) { puts(banner); }
int run(void) {
    helper();
    if (hook) hook();
    return counter + hidden + shared + tune;
}
```

## Sections

An object file is a set of named **sections**, each a block of bytes with a purpose:

| Section | Holds | Takes space in the file | At run time |
|---|---|---|---|
| `.text` | machine code | yes | read + execute |
| `.data` | initialized writable globals and statics (`counter`, `hidden`, `tune`) | yes | read + write |
| `.bss` | zero-initialized globals and statics (`zeroed`) | **no**, only the size | read + write, zeroed by the loader |
| `.rodata` | constants and string literals (`banner`, `"gym"`) | yes | read only |
| `.rela.text` | relocations for `.text` | yes | not loaded |
| `.symtab`, `.strtab` | symbol table and names | yes | not loaded |
| `.eh_frame` | unwind tables for exceptions and debuggers | yes | read only |
| `.debug_*` | DWARF debug info, with `-g` | yes | not loaded |

```sh
$ size obj.o
   text    data     bss     dec     hex filename
    213      12       4     229      e5 obj.o
$ readelf -S -W obj.o        # every section with offset, size and flags
```

`.bss` explains why `static int big[1 << 20];` does not make the executable 4 MiB larger, while `static int big[1 << 20] = {1};` does.

> [note] A `const` global in C goes to `.rodata`, so writing through a cast pointer crashes with `SIGSEGV`, just like writing to a string literal.

## The symbol table and nm

Every named function and global becomes a **symbol**: a name, a section, an offset in that section, a size, a binding (local, global, weak) and a type (function, object).

```sh
$ nm obj.o
0000000000000000 R banner
0000000000000000 D counter
0000000000000000 t helper
0000000000000004 d hidden
                 w hook
                 U puts
0000000000000011 T run
                 U shared
0000000000000008 V tune
0000000000000000 B zeroed
```

| Letter | Meaning |
|---|---|
| `T` / `t` | defined in `.text` (code) |
| `D` / `d` | defined in `.data` |
| `B` / `b` | defined in `.bss` |
| `R` / `r` | defined in `.rodata` |
| `U` | undefined: used here, must be defined elsewhere |
| `W` / `w` | weak function: defined / undefined |
| `V` / `v` | weak object: defined / undefined |
| `C` | common symbol (only with `-fcommon`) |

**Uppercase is global, lowercase is local.** `helper` and `hidden` are `static`, so they are local (`t`, `d`): the linker never uses them to resolve another file's references. Two files may each have a local `helper` without conflict.

Useful options: `nm -C` demangles C++ names, `nm -u` shows only undefined symbols, `nm --defined-only`, `nm -S` adds sizes, `nm -D` reads the dynamic symbol table of a `.so`.

> [note] `static` functions often vanish from `nm` at `-O2`: the compiler inlined them and deleted the body. In `-O1` output of this file, `helper` and `hidden` do not appear at all, and `7` is folded into the arithmetic.

## Strong and weak symbols

A normal global definition is **strong**. Two strong definitions of one name are a link error. A **weak** definition loses to a strong one without an error, and an undefined weak reference does not need a definition at all: its address is then `0`.

```c run
#include <stdio.h>

__attribute__((weak)) void plugin_init(void);     // undefined weak: may be absent
__attribute__((weak)) int log_level = 1;          // weak definition: a default

int main(void) {
    if (plugin_init) plugin_init();
    else puts("no plugin linked");   //> no plugin linked
    printf("%d\n", log_level);       //> 1
}
```

If another object file defined `int log_level = 3;` (strong), the linker would silently pick it, and the program would print `3`. Libraries use this for overridable defaults (`malloc` hooks, `__attribute__((weak))` handlers in embedded startup code), and `if (hook)` tests whether an optional component was linked in.

Weak symbols are a GNU/ELF feature, not standard C. Use them deliberately: a typo in the name of the strong override does not produce an error, the default just stays in place.

## Relocations

The compiler does not know where `counter`, `shared` or `puts` will end up, so it emits zeros in the instruction bytes and a **relocation** for each: "at offset X in this section, put the address of symbol S plus addend A, in format T".

```sh
$ objdump -d -r obj.o          # disassembly with relocations, gcc -O1 build
   18:  e8 00 00 00 00        call   1d <run+0x1d>
                19: R_X86_64_PLT32  hook-0x4
   1d:  8b 15 00 00 00 00     mov    0x0(%rip),%edx
                1f: R_X86_64_PC32   counter-0x4
   23:  8b 05 00 00 00 00     mov    0x0(%rip),%eax
                25: R_X86_64_PC32   shared-0x4
```

The four zero bytes at offset `0x1f` will hold the distance from the end of the instruction to `counter`. The common x86-64 types:

| Type | Value written | Size | Typical use |
|---|---|---|---|
| `R_X86_64_64` | `S + A` | 8 bytes | a pointer stored in data: `int *p = &x;` |
| `R_X86_64_32` / `32S` | `S + A`, must fit in 32 bits (unsigned / signed) | 4 bytes | absolute address in code, non-PIE only |
| `R_X86_64_PC32` | `S + A - P` | 4 bytes | `%rip`-relative data access |
| `R_X86_64_PLT32` | `L + A - P` (`L` = PLT entry or the function) | 4 bytes | `call` |
| `R_X86_64_GOTPCREL(X)` | address of the GOT slot of `S`, relative to `P` | 4 bytes | address of a symbol that may come from a shared library |

`S` is the symbol's final address, `A` the addend, `P` the address of the place being patched. The addend `-4` appears because `%rip` points to the end of the instruction, four bytes after the start of the field.

`R_X86_64_32` only fits addresses below 4 GiB. That is why non-PIE executables are loaded at `0x400000`, and why linking large static data with `-mcmodel=small` can fail with "relocation truncated to fit". Position-independent code (the default for executables on modern distributions) uses `PC32` and the GOT instead.

## Inspecting the result

| Question | Command |
|---|---|
| Which symbols does this object define or need? | `nm obj.o`, `nm -u obj.o` |
| Which sections, how big? | `size obj.o`, `readelf -S -W obj.o` |
| What machine code, and which holes? | `objdump -d -r obj.o` (add `-S` with `-g` to interleave source) |
| What strings are inside? | `strings -a obj.o` |
| Which file in a library defines `foo`? | `nm -A libx.a 2>/dev/null \| grep ' T foo$'` |
| Is it 32 or 64-bit, PIE or not? | `file prog`, `readelf -h prog` |

## Sections per function and garbage collection

By default all functions of a file share one `.text` section, so the linker can only keep or drop the whole file. With `-ffunction-sections -fdata-sections`, each function and object gets its own section (`.text.run`, `.data.counter`), and linking with `-Wl,--gc-sections` drops every section that nothing references:

```sh
$ gcc -Os -ffunction-sections -fdata-sections -c lib.c
$ gcc -Wl,--gc-sections -Wl,--print-gc-sections main.o lib.o -o app
/usr/bin/ld: removing unused section '.text.unused_helper' in file 'lib.o'
```

This is standard practice for embedded firmware, where every kilobyte counts.

## C++ symbols

C++ functions get **mangled** names that encode their namespace and parameter types (chapter 8). `nm` shows the raw form, `nm -C` the readable one:

```sh
$ nm app.o
0000000000000000 T _ZN3gym5scoreEid
$ nm -C app.o
0000000000000000 T gym::score(int, double)
```

Inline functions and template instantiations appear as weak symbols (`W`) in **every** object that uses them, inside special COMDAT groups. The linker keeps one copy and discards the rest, which is how the C++ ODR is implemented in practice.

## What to put in your notes

- The main sections and what goes into each; why `.bss` costs no file space.
- `nm` letters, uppercase versus lowercase, `-C`, `-u`, `-D`.
- Strong versus weak symbols, `__attribute__((weak))`, and what an undefined weak symbol evaluates to.
- What a relocation is, the formula `S + A - P`, and the main x86-64 relocation types.
- Why `-4` appears as an addend in `%rip`-relative code.
- `objdump -d -r`, `readelf -S`, `size`, `strings`.
- `-ffunction-sections -fdata-sections` with `--gc-sections`.
- C++ inline functions and templates as weak COMDAT symbols.
