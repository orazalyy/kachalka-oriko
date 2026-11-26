# Pointers as function parameters and results

## Everything is passed by value

In C, arguments are always copied. A function receives a copy of the pointer, but the copied address leads to the same object.

```c run
#include <stdio.h>
void broken(int a, int b) { int t = a; a = b; b = t; (void)a; (void)b; }
void swap(int *a, int *b) { int t = *a; *a = *b; *b = t; }
int main(void) {
    int x = 1, y = 2;
    broken(x, y);  printf("%d %d\n", x, y); //> 1 2
    swap(&x, &y);  printf("%d %d\n", x, y); //> 2 1
}
```

For a function to modify a variable of type `T`, it needs a `T *`. The rule applies to any `T`, including a pointer: to modify an `int *` from inside, you need an `int **`.

```c run
#include <stdio.h>
#include <stdlib.h>
void wrong(int *p)  { p = malloc(sizeof *p); *p = 1; free(p); } // modifies the copy
void right(int **p) { *p = malloc(sizeof **p); **p = 42; }
int main(void) {
    int *q = NULL;
    wrong(q);  printf("%d\n", q == NULL); //> 1
    right(&q); printf("%d\n", *q);        //> 42
    free(q);
}
```

```mem
main:  | q | 0x5000 | int *
right: | p | &q     | int ** -> q
```

## Output parameters

A function returns one value. The rest is handed back through pointers. The usual scheme in C: an error code is returned, and data is written to output parameters.

```c run
#include <stdio.h>
#include <stdbool.h>
bool divmod(int a, int b, int *quot, int *rem) {
    if (b == 0) return false;          // output parameters untouched
    if (quot) *quot = a / b;           // optional output
    if (rem)  *rem  = a % b;
    return true;
}
int main(void) {
    int q, r;
    printf("%d\n", divmod(17, 5, &q, &r));      //> 1
    printf("%d %d\n", q, r);                    //> 3 2
    printf("%d\n", divmod(1, 0, &q, NULL));     //> 0
}
```

Document four things about a function: whether the pointer may be null; who owns the memory; how long it must live; how many elements there are.

## Returning a pointer

You **may** return:

- a pointer to a static object;
- a pointer to dynamic memory (ownership moves to the caller);
- a pointer received as a parameter, or a pointer into the same object;
- `NULL` as a sign of failure.

You **may not** return the address of a local variable or parameter.

```c run ub
#include <stdio.h>
int *bad(void) {
    int local = 42;
    int *p = &local;
    return p;        // local dies here
}
int main(void) { printf("%d\n", *bad()); }
```

Why it sometimes "works": the stack memory physically remains until the next call takes it over.

A static buffer is a trap too: every call overwrites the previous result, and the function is neither reentrant nor thread-safe.

```c run
#include <stdio.h>
#include <string.h>
const char *label(int n) {
    static char buf[16];
    snprintf(buf, sizeof buf, "#%d", n);
    return buf;
}
int main(void) {
    const char *a = label(1), *b = label(2);
    printf("%s %s %d\n", a, b, a == b); //> #2 #2 1
}
```

## Dangling references and pointers in C++

```cpp
const std::string &f() { return std::string("tmp"); }   // dangling reference
std::string_view g() { std::string s = "x"; return s; } // dangling view
int *h() { std::vector<int> v{1, 2}; return v.data(); } // dangling pointer
auto l() { int x = 1; return [&] { return x; }; }       // lambda with a dangling reference
```

A temporary's lifetime is extended only when a reference is bound **directly** to the temporary in the same scope: `const std::string &s = std::string("ok");`. It does not work through a function return or a structure field.

## Pointer or reference in C++ parameters

| Situation | What to use |
|---|---|
| small type, read only | `T` |
| large type, read only | `const T &` |
| modify the argument | `T &` |
| the argument may be absent | `T *` (or `const T *`) |
| array | `std::span<T>` |
| string to read | `std::string_view` |
| take ownership | `std::unique_ptr<T>` by value or `T` + `move` |
| share ownership | `std::shared_ptr<T>` by value |

A raw pointer in modern C++ means "I look but do not own, and it may be empty".

## Reference to a pointer

Instead of `int **`, C++ offers the convenient `int *&`:

```cpp run
#include <iostream>
void advance_to(const char *&p, char c) { while (*p && *p != c) ++p; }
int main() {
    const char *s = "path/to/file";
    advance_to(s, '/');
    std::cout << s << '\n'; //> /to/file
}
```

## Passing structures

Structures are copied whole. Pass large ones as `const struct S *`. For small ones (up to 16 bytes on x86-64) passing by value goes through registers and is often faster, because there is no memory access and no aliasing question.

## Parameter aliasing

A function with two pointers must account for the possibility that they are equal.

```c run
#include <stdio.h>
void xor_swap(int *a, int *b) { *a ^= *b; *b ^= *a; *a ^= *b; }
int main(void) {
    int x = 5, y = 7;
    xor_swap(&x, &y); printf("%d %d\n", x, y); //> 7 5
    xor_swap(&x, &x); printf("%d\n", x);       //> 0
}
```

XOR-swapping a value with itself zeroes it. A swap through a temporary variable does not suffer from this.

## What happens at the machine level

On x86-64 (System V ABI) the first six integer and pointer arguments go in the registers `rdi, rsi, rdx, rcx, r8, r9`, and the result in `rax`. A pointer parameter is one 64-bit number in a register. If you take the address of a parameter, the compiler has to put it on the stack: a register has no address.

## What to put in your notes

- Arguments are always copied; to modify a `T` you need a `T *`.
- `wrong(int *)` and `right(int **)` explained with a sketch.
- What may and may not be returned.
- The static buffer problem.
- Four examples of dangling references in C++.
- The parameter type table.
- Aliasing: the `xor_swap(&x, &x)` example.
