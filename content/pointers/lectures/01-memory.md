# Memory, addresses and objects

A pointer stores an address. To understand pointers you first need to understand what lives at addresses: bytes, objects, their size, alignment and lifetime.

## Bytes and addresses

To a program, its memory looks like a long tape of numbered cells. The number of a cell is its **address**. Each cell is one **byte**: the smallest unit that has its own address. A byte has `CHAR_BIT` bits, which is 8 on every ordinary machine.

A single bit has no address. That is why you cannot take the address of a bit-field, and why `bool` occupies a whole byte.

On x86-64 an address takes 64 bits, but only the low 48 (or 57) are used in practice. Hence addresses like `0x7ffd5c3a1b2c`: 12 hex digits, that is 48 bits.

```mem
0x1000 | a   | 2A | int, byte 0
0x1001 |     | 00 | byte 1
0x1002 |     | 00 | byte 2
0x1003 |     | 00 | byte 3
0x1004 | c   | 41 | char 'A'
0x1005 |     | ?? | padding
```

The address of a multi-byte object is the address of its **first** (lowest-numbered) byte.

## Virtual memory

The addresses a program sees are virtual. The operating system and the processor translate them to physical ones through page tables. A page is usually 4096 bytes.

Consequences that matter for pointers:

- The same address means different memory in two processes. You cannot hand a pointer to another process.
- Most of the address space is not mapped to anything. Touching it raises a processor exception, and the kernel sends the process a `SIGSEGV` signal.
- Protection applies to whole pages. Running one element past an array usually lands in the same page, so the program does not crash, it silently corrupts neighbouring data.
- A page can be read-only. That is exactly why writing to a string literal crashes.
- Addresses differ on every run: ASLR places segments at random.

> [note] Not crashing does not prove the code is correct. A segmentation fault means you missed every mapped page, and most bugs miss by a little.

## Process memory map

```mem
high addresses | stack       | local variables, grows down | automatic
...            | mmap        | libraries, large mallocs    | dynamic
...            | heap        | malloc / new, grows up      | dynamic
...            | .bss        | statics, zeroed             | static
...            | .data       | statics with an initial value | static
...            | .rodata     | literals, const tables      | read-only
low addresses  | .text       | machine code                | read and execute
0x0            | unmapped    | null points here            | SIGSEGV
```

```c run
#include <stdio.h>
#include <stdlib.h>

int initialized = 1;   // .data
int zeroed;            // .bss
const int table = 5;   // .rodata

int main(void) {
    int local = 2;
    static int counter = 3;
    int *heap = malloc(sizeof *heap);
    printf("code   %p\n", (void *)main);
    printf("rodata %p\n", (void *)&table);
    printf("data   %p\n", (void *)&initialized);
    printf("static %p\n", (void *)&counter);
    printf("bss    %p\n", (void *)&zeroed);
    printf("heap   %p\n", (void *)heap);
    printf("stack  %p\n", (void *)&local);
    free(heap);
}
```

Run the example several times and see what changes. `%p` requires an argument of type `void *`, hence the casts.

## Objects

An **object**, according to the standard, is a region of storage that has:

1. a **size**, returned by `sizeof`;
2. an **alignment**, returned by `_Alignof` in C and `alignof` in C++;
3. a **lifetime**;
4. a **type**, which determines how to read the bytes;
5. a **value**;
6. possibly a **name**. An object from `malloc` has no name and can only be reached through a pointer.

The word "object" here has nothing to do with OOP. A variable `int x` is an object too. A function is not an object, although it does have an address.

## Type sizes

The standard fixes only `sizeof(char) == 1` and minimum ranges. Everything else depends on the platform.

| Type | Linux x86-64 (LP64) | Windows x64 (LLP64) | 32-bit |
|---|---|---|---|
| `char` | 1 | 1 | 1 |
| `short` | 2 | 2 | 2 |
| `int` | 4 | 4 | 4 |
| `long` | **8** | **4** | 4 |
| `long long` | 8 | 8 | 8 |
| `float` / `double` | 4 / 8 | 4 / 8 | 4 / 8 |
| any `T *` | 8 | 8 | 4 |
| `size_t` | 8 | 8 | 4 |

When size matters, use `<stdint.h>`: `int32_t`, `uint8_t`. Use `size_t` for sizes and indices, `ptrdiff_t` for pointer differences, `uintptr_t` for an address as a number.

```c run
#include <stdio.h>
int main(void) {
    char *pc; int *pi; double *pd; void *pv;
    printf("%zu %zu %zu %zu\n", sizeof pc, sizeof pi, sizeof pd, sizeof pv); //> 8 8 8 8
    printf("%zu %zu\n", sizeof *pc, sizeof *pd);                             //> 1 8
}
```

The size of a pointer does not depend on what it points to. On the second line `sizeof *pd` does not dereference the uninitialized pointer: the operand of `sizeof` (except for a VLA) is not evaluated, only its type is needed.

## Byte order

An `int` with the value `0x11223344` takes four bytes. The architecture decides in which order they are stored.

- **Little-endian** (x86, almost all ARM): the low byte goes at the low address, `44 33 22 11`.
- **Big-endian** (network order, some processors): `11 22 33 44`.

```c run
#include <stdio.h>
int main(void) {
    unsigned x = 0x11223344u;
    const unsigned char *p = (const unsigned char *)&x;
    for (size_t i = 0; i < sizeof x; i++) printf("%02x ", p[i]);
    printf("\n"); //> 44 33 22 11
}
```

Looking at the bytes of any object through `unsigned char *` is legal. It is an exception to the strict aliasing rule, covered in chapter 12.

## Alignment

An object of type `T` must live at an address divisible by `alignof(T)`. The processor reads memory in words, and a value that straddles a word boundary costs two accesses or raises a hardware fault. The compiler also relies on alignment when vectorizing.

This is why **padding** appears in structures:

```c run
#include <stdio.h>
#include <stddef.h>
struct A { char c; int i; char d; };   // 1 + 3 + 4 + 1 + 3
struct B { int i; char c; char d; };   // 4 + 1 + 1 + 2
int main(void) {
    printf("%zu %zu\n", sizeof(struct A), sizeof(struct B));  //> 12 8
    printf("%zu %zu %zu\n", offsetof(struct A, c), offsetof(struct A, i), offsetof(struct A, d)); //> 0 4 8
    printf("%zu\n", _Alignof(struct A)); //> 4
}
```

Rules:

- the offset of a field is a multiple of its alignment;
- the alignment of a structure is the maximum of its fields' alignments;
- the size of a structure is a multiple of its alignment, so that every element of an array is placed correctly;
- there is no padding before the first field, so the address of a structure equals the address of its first field;
- the compiler does not reorder fields.

Padding bytes have unspecified values. So `memcmp` on two structures can report a difference even when all fields are equal.

`malloc` returns an address aligned for any fundamental type (`max_align_t`, 16 on x86-64). For larger alignments, such as AVX or a cache line, there is `aligned_alloc` in C11 and `alignas` in C and C++.

## Lifetime

Storage duration determines when memory exists:

| Kind | How to get it | Begins | Ends |
|---|---|---|---|
| automatic | local variable | block entry | block exit |
| static | global, `static` | before `main` | after `main` |
| dynamic | `malloc`, `new` | the call | `free`, `delete` |
| thread | `_Thread_local`, `thread_local` | thread start | thread end |

A pointer to an object whose lifetime has ended is called **dangling**. The pointer's own value does not change: the old address is still in it. The compiler will not warn you, and there is no way to check at run time whether a pointer is "alive".

> [ub] Accessing an object outside its lifetime is undefined behavior. In C even reading the value of the dangling pointer itself is undefined, so formally you may not print it with `%p` after `free`.

## Stack and heap

The **stack** allocates by moving the `rsp` register. It is nearly free and memory is released automatically, but its size is limited (8 MB by default on Linux) and the frame size must be known in advance.

The **heap** requires calling an allocator. That takes tens or hundreds of cycles, may fragment, and may fail, but the size is arbitrary and you control the lifetime.

```c bad
int main(void) {
    int n = 3;
    static int a[n]; // the size of a static array must be a constant
    return a[0];
}
```

A large array such as `int a[10000000]` inside a function overflows the stack. It belongs in the heap or in static memory.

## lvalues and addresses

Not everything has an address. An **lvalue** is an expression that designates an object, and you can take its address: `x`, `a[i]`, `*p`, `s.field`. Temporary values such as `x + 1`, `42`, or a function result returned by value have no address.

```c bad
int main(void) {
    int x = 1;
    int *p = &(x + 1);
    return *p;
}
```

You cannot take the address of a bit-field, or of a `register` variable in C. The literal `"abc"` is an lvalue, an array in static memory, so `&"abc"` is allowed.

## What to put in your notes

- The definition of an object and its six properties.
- The process memory map and which storage duration lives in which segment.
- The LP64 size table and why `sizeof(int *) == sizeof(char *)`.
- Little-endian using `0x11223344`.
- The three structure alignment rules and `sizeof` worked out for a couple of examples.
- The four storage durations and the definition of a dangling pointer.
- Why running past an array often does not crash.
