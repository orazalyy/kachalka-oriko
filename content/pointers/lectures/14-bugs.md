# Pointer bugs and how to find them

## Undefined behavior

**UB** means the standard places no requirements on the program at all. Not "platform dependent" but "anything may happen", including before the point of the error. The compiler builds its optimizations on UB never happening.

| Term | Meaning | Example |
|---|---|---|
| undefined | any behavior | dereferencing null |
| unspecified | one of several options, which one is not documented | order of argument evaluation |
| implementation-defined | the implementation chooses and documents | `sizeof(int)`, signedness of `char` |

Why "it works on my machine" proves nothing: a different optimization level, compiler version or allocation order changes the result.

## Catalogue of bugs

### 1. Null pointer

```c run ub
#include <stdio.h>
struct s { int a, b; };
int main(void) {
    struct s *p = NULL;
    printf("%d\n", p->b);
}
```

A crash at address 4: the offset of field `b`. A small address in an error message almost always means a field accessed through null.

### 2. Out of bounds

```c run ub
#include <stdio.h>
int main(void) {
    int a[4] = {1, 2, 3, 4};
    int s = 0;
    for (int i = 0; i <= 4; i++) s += a[i];  // <= instead of <
    printf("%d\n", s);
}
```

### 3. Use after free

```c run ub
#include <stdio.h>
#include <stdlib.h>
int main(void) {
    int *p = malloc(sizeof *p);
    *p = 1;
    free(p);
    printf("%d\n", *p);
}
```

Worse than a crash is that the memory may already belong to another object. Then a write through the old pointer corrupts someone else's data. Many exploits are built on this.

### 4. Returning the address of a local variable

Covered in chapter 7.

### 5. Leaving the scope

```c run ub
#include <stdio.h>
int main(void) {
    int *p = NULL;
    for (int i = 0; i < 1; i++) { int x = 5; p = &x; }
    printf("%d\n", *p);   // x no longer exists
}
```

### 6. Uninitialized pointer

A local `int *p; *p = 1;`. ASan does not see it as a separate class; it is caught by `-Wall -Wmaybe-uninitialized`, MemorySanitizer (Clang) and Valgrind.

### 7. Double free and freeing what is not yours

`free(p); free(p);`, `free(p + 1)`, `free(&x)`, `delete` instead of `delete[]`.

### 8. Leak

The program is correct, but memory grows. For servers this is fatal.

### 9. No room for the terminator

`malloc(strlen(s))` instead of `malloc(strlen(s) + 1)`.

### 10. sizeof of a pointer instead of an array

```c
void clear(int *a) { memset(a, 0, sizeof a); }   // 8 bytes
int *p = malloc(sizeof p);                       // the size of a pointer
```

### 11. Swapped arguments

`memset(p, sizeof *p, 0)` does nothing. `calloc(n, size)` and `qsort` are easy to mix up too.

### 12. Invalidation

A pointer into a `vector` after `push_back`; a pointer into a block after `realloc`; `c_str()` after the string changes; a `string_view` of a temporary string.

### 13. Data race

Two threads access the same address, at least one of them writes, and there is no synchronization. This is UB. ThreadSanitizer catches it.

## Tools

### Warnings

```
gcc -std=c17 -Wall -Wextra -Wpedantic -Wshadow -Wconversion -g prog.c
```

`-Wall` enables far from everything. GCC's `-fanalyzer` looks for leaks and double frees along execution paths.

### AddressSanitizer and UBSan

```
gcc -g -O1 -fsanitize=address,undefined -fno-omit-frame-pointer prog.c
```

ASan surrounds blocks and variables with poisoned zones (redzones), keeps shadow memory (1 byte per 8) and holds freed blocks in quarantine. The slowdown is about 2 times. It catches: out-of-bounds on the heap, the stack and global arrays, use-after-free, use-after-scope, double free, leaks (LeakSanitizer).

What ASan does not catch: running over inside a single structure (from an array into a neighbouring field), a miss far beyond the redzone into another live block, reading uninitialized memory.

How to read a report:

```
ERROR: AddressSanitizer: heap-use-after-free on address 0x602000000010
READ of size 4 at 0x602000000010        <- what was done
    #0 main prog.c:7                    <- where
freed by thread T0 here:                <- who freed it
    #1 main prog.c:6
previously allocated by thread T0 here: <- who allocated it
    #1 main prog.c:4
```

The judge on this site builds your solutions with exactly these flags.

### Valgrind

Run `valgrind --leak-check=full ./prog`. It needs no recompilation, sees reads of uninitialized values, and slows things down 20–50 times. It does not see out-of-bounds on the stack. It does not work together with ASan.

### GDB

```
gdb ./prog
(gdb) run
(gdb) bt                 call stack after a crash
(gdb) frame 2            go to a frame
(gdb) p p                value of the pointer
(gdb) p *p               the object
(gdb) p p->next->val
(gdb) p *arr@10          10 array elements
(gdb) x/16xb ptr         16 bytes in hex
(gdb) watch *ptr         stop on change
(gdb) info locals
```

`watch` answers the question "who is corrupting this variable".

## How UB breaks logic

```c
void f(int *p) {
    int x = *p;          // therefore p != NULL
    if (p == NULL)       // always false, the code is removed
        return;
    use(x);
}
```

```c
int table[4];
bool exists(int v) {
    for (int i = 0; i <= 4; i++)     // at i == 4 there would be UB
        if (table[i] == v) return true;
    return false;                    // unreachable, the function is always true
}
```

In the second example GCC really can fold the function into `return true`: to reach `return false` you would have to read `table[4]`.

## What to do when a program crashes

1. Build with `-g -fsanitize=address,undefined` and reproduce it.
2. Read the first error; the rest are often its consequences.
3. Identify the owner of the memory: who allocated, who freed, who holds a copy.
4. Draw the memory on paper at the moment of the error.
5. Reduce the input to a minimum.
6. Check the edge cases: empty, one element, head, tail, null pointer, equal arguments.

## Habits that prevent bugs

- Initialize at the declaration.
- One owner per block; ownership is visible in the signature.
- The length travels together with the pointer.
- Half-open ranges.
- `const` wherever you do not modify.
- No bare `new` in C++.
- Tests always run under sanitizers.

## What to put in your notes

- The difference between undefined, unspecified and implementation-defined.
- The bug catalogue: for each, the cause, a one-line example, the tool.
- What ASan catches and what it does not.
- The structure of an ASan report.
- Eight GDB commands.
- Two examples of how the optimizer uses UB.
- What to do when a program crashes.
