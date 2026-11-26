# Declarations, & and *, the null pointer

## What a pointer is

A **pointer** is an object whose value is the address of another object or function. It has its own address, size and lifetime. A pointer's type carries the knowledge of what is at the address: how many bytes to read, how to interpret them, and how far `p + 1` moves.

```c run
#include <stdio.h>
int main(void) {
    int x = 42;
    int *p = &x;        // p stores the address of x
    printf("%d\n", *p); //> 42
    *p = 7;             // write to x through p
    printf("%d\n", x);  //> 7
    int **pp = &p;      // p has an address too
    **pp = 9;
    printf("%d\n", x);  //> 9
}
```

```mem
0x1000 | x  | 9      | int
0x1008 | p  | 0x1000 | int *  -> x
0x1010 | pp | 0x1008 | int ** -> p
```

## The & and * operators

- `&x` (address-of) yields a value of type "pointer to the type of `x`". The operand must be an lvalue or a function.
- `*p` (dereference) yields an **lvalue**, that is, the object itself. You can read it, modify it, and take its address again.
- The operators are inverses. `*&x` is `x`. `&*p` is `p`, and in C the `&*` combination performs no dereference at all, so `&*p` is valid even for a null `p`.

The asterisk in a declaration and the asterisk in an expression do different jobs. In `int *p = &x;` the asterisk is part of the type, and `p` itself is initialized, not `*p`.

```c
int *p = &x;   // declaration: p receives an address
*p = 5;        // expression: x changes
p = &y;        // p now points to y
```

## Reading declarations

C declarations follow the principle "declaration mirrors use": `int *p` reads as "the expression `*p` has type `int`".

The asterisk belongs to the name, not to the type:

```c
int *a, b;    // a is a pointer, b is a plain int
int *a, *b;   // both are pointers
```

Reading rule: start at the name, go right until you hit `)` or the end, then go left. The `()` and `[]` suffixes bind tighter than `*`.

| Declaration | Reading |
|---|---|
| `int *p` | p is a pointer to int |
| `int *a[10]` | a is an array of 10 pointers to int |
| `int (*a)[10]` | a is a pointer to an array of 10 int |
| `int *f(void)` | f is a function returning a pointer to int |
| `int (*f)(void)` | f is a pointer to a function returning int |
| `int (*a[3])(int)` | a is an array of 3 pointers to functions (int) → int |
| `int (*f(int))(double)` | f is a function taking int, returning a pointer to a function (double) → int |
| `char *const *p` | p is a pointer to a constant pointer to char |
| `int (*(*p)[5])(void)` | p is a pointer to an array of 5 pointers to functions returning int |

Break complex declarations up with `typedef` or `using`:

```cpp
typedef int (*handler_t)(double);   // C and C++
using handler = int (*)(double);    // C++
handler_t table[3];
```

To get a type name without a variable (for `sizeof` and casts), remove the name from the declaration: `int (*a)[10]` becomes `int (*)[10]`.

## Initialization

A local pointer without an initializer contains garbage. It is a **wild** pointer.

```c run ub
#include <stdio.h>
int main(void) {
    int *p = (int *)0x10; // this is what a garbage value looks like
    *p = 1;               // a write into nowhere
    printf("we never get here\n");
}
```

Global and `static` pointers are initialized to null. Local ones are not. The rule is simple: declare a pointer where you already have something to initialize it with, otherwise set it to `NULL` or `nullptr`.

## The null pointer

The **null pointer** is guaranteed to compare unequal to a pointer to any object or function. It means "points to nothing".

| Spelling | Language | What it is |
|---|---|---|
| `0` | C, C++ | the integer constant 0 in a pointer context |
| `NULL` | C, C++ | a macro; in C often `((void *)0)`, in C++ an integer or `__null` |
| `nullptr` | C++11, C23 | a constant of type `std::nullptr_t` |

Why C++ needs `nullptr`:

```cpp run
#include <iostream>
void f(int)   { std::cout << "int\n"; }
void f(int *) { std::cout << "pointer\n"; }
int main() {
    f(0);        //> int
    f(nullptr);  //> pointer
    // f(NULL);  ambiguous or int, depending on the implementation
}
```

`nullptr_t` converts to any pointer and to a pointer to member, but not to `int`. It also helps in templates: `nullptr` keeps its type, while `0` turns into `int`.

> [c] Before C23, pass `(char *)NULL` rather than `NULL` to a variadic function: if the macro expands to `0`, an `int` is passed instead of an 8-byte pointer. The classic example is `execl("/bin/ls", "ls", (char *)NULL)`.

The standard does not require the bit representation of a null pointer to be all zeros. On every ordinary platform it is, so `memset` and `calloc` produce null pointers in practice, but only assignment is portably guaranteed to.

## Checking

```c
if (p)            // same as p != NULL
if (!p)           // same as p == NULL
if (p && *p > 0)  // safe: && evaluates left to right and stops early
if (*p > 0 && p)  // bug: the check comes too late
```

> [ub] Dereferencing a null pointer does not have to crash. The compiler may assume it never happens. If you write `int v = *p; if (!p) return;`, the optimizer may delete the check, because after `*p` the pointer is "certainly not null".

`free(NULL)` and `delete nullptr` are legal and do nothing, so there is no need to check before them.

## Pointer types and assignment

Pointers to different types are incompatible. C gives a warning (an error in recent GCC versions), C++ always gives an error.

```cpp bad
int main() {
    double d = 1.5;
    int *p = &d;
    return *p;
}
```

Exceptions that work without a cast:

- any object pointer → `void *`;
- `void *` → any object pointer (**C only**);
- `T *` → `const T *`;
- `Derived *` → `Base *` (C++);
- null pointer constant → any pointer.

## Printing and comparing

Use `printf("%p", (void *)p)` in C. In C++ `std::cout << p` prints the address, but for `char *` it prints the **string**. To see the address, cast it: `static_cast<const void *>(s)`.

```cpp run
#include <iostream>
int main() {
    const char *s = "hello";
    std::cout << s << "\n";            //> hello
    std::cout << *s << "\n";           //> h
    std::cout << (s + 1) << "\n";      //> ello
    std::cout << (void *)nullptr << "\n"; //> 0
}
```

The comparison `p == q` compares addresses, `*p == *q` compares values. Two equal `int` values in different variables give unequal pointers.

## Copying

Assigning a pointer copies the address; there is still only one object.

```c run
#include <stdio.h>
int main(void) {
    int a = 1, b = 2;
    int *p = &a, *q = &b;
    *p = *q;                   // copy the value: a = 2
    printf("%d %d %d\n", a, b, p == q); //> 2 2 0
    a = 5;
    p = q;                     // copy the address
    *p = 10;
    printf("%d %d %d\n", a, b, p == q); //> 5 10 1
}
```

When two pointers refer to the same object, we speak of **aliasing**. A write through one is visible through the other.

## Pointers versus references in C++

| | Pointer | Reference |
|---|---|---|
| can be empty | yes | no |
| can be rebound | yes | no, bound forever |
| must be initialized | no | yes |
| own address and `sizeof` | yes | `&r` gives the object's address, `sizeof r` the object's size |
| arithmetic | yes | no |
| array of them | yes | no |
| access syntax | `*p`, `p->x` | `r`, `r.x` |

A reference is a second name for an object. The compiler usually stores it as a pointer, but in the language it is a different entity: there is no pointer to a reference, while a reference to a pointer, `int *&r`, exists and is useful.

## What to put in your notes

- The definition of a pointer and what exactly its type stores.
- `*p` is an lvalue; `&*p` and `*&x`.
- The declaration reading table; work through at least five examples yourself.
- `int *a, b` and why the asterisk sticks to the name.
- How `0`, `NULL`, `nullptr` differ; the overload example.
- The difference between `p = q` and `*p = *q`.
- The list of implicit conversions and how C and C++ differ for `void *`.
- The "pointer versus reference" table.
