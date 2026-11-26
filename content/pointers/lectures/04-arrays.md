# Pointers and arrays

An array and a pointer are **different types**. The confusion comes from one rule: in most expressions an array turns into a pointer to its first element. This conversion is called **decay**.

## An array is the whole object

```c run
#include <stdio.h>
int main(void) {
    int a[4] = {1, 2, 3, 4};
    int *p = a;                                    // decay: p = &a[0]
    printf("%zu %zu\n", sizeof a, sizeof p);       //> 16 8
    printf("%zu\n", sizeof a / sizeof a[0]);       //> 4
}
```

```mem
0x1000 | a[0] | 1      | a is these 16 bytes
0x1004 | a[1] | 2      |
0x1008 | a[2] | 3      |
0x100c | a[3] | 4      |
0x1010 | p    | 0x1000 | a separate object, 8 bytes
```

There is no pointer inside an array: it is just elements in a row. So you cannot assign to an array: `a = p` and `a++` do not compile.

## When decay does not happen

1. `sizeof a` gives the size of the whole array.
2. `&a` gives a pointer to the array, of type `int (*)[4]`.
3. A string literal used to initialize an array: `char s[] = "abc"`.
4. `_Alignof`, `typeof` in C; `decltype(a)`, binding a reference `int (&r)[4] = a`, `auto &` in C++.

In every other case, including passing to a function, what remains is a pointer to the first element.

## a, &a[0] and &a

Numerically all three addresses are the same; the types differ:

| Expression | Type | `+ 1` moves by |
|---|---|---|
| `a` (after decay) | `int *` | 4 bytes |
| `&a[0]` | `int *` | 4 bytes |
| `&a` | `int (*)[4]` | **16 bytes** |
| `*a` | `int` | — |
| `*&a` | `int [4]` | the array again |

```c run
#include <stdio.h>
int main(void) {
    int a[4];
    printf("%td\n", (char *)(a + 1) - (char *)a);   //> 4
    printf("%td\n", (char *)(&a + 1) - (char *)a);  //> 16
    printf("%zu\n", sizeof *&a);                    //> 16
}
```

A classic interview question: `int a[5] = {1,2,3,4,5}; int *p = (int *)(&a + 1); printf("%d", *(p - 1));` prints 5. `&a + 1` points past the whole array, and one step back lands on the last element.

## Arrays as function parameters

The compiler rewrites a parameter of the form `int a[10]` as `int *a`. The number 10 is ignored.

```c run
#include <stdio.h>
void f(int a[10]) { printf("%zu\n", sizeof(a)); } //> 8
int main(void) { int x[10] = {0}; f(x); }
```

So the length is passed separately, or a pair of pointers is passed. The macro `sizeof a / sizeof a[0]` inside a function gives a wrong answer with no compile error (there is a warning).

> [c] C has the form `void f(int a[static 10])`: a promise by the caller that the pointer is not null and has at least 10 elements. The compiler warns about an obvious violation.

> [cpp] In C++ the length can be kept: `template <std::size_t N> void f(int (&a)[N])`, `std::span<int>`, `std::array<int, N>`. For the size use `std::size(a)`: it does not compile for a pointer.

```cpp run
#include <cstddef>
#include <iostream>
#include <span>
template <std::size_t N>
std::size_t len(const int (&)[N]) { return N; }
int total(std::span<const int> s) { int t = 0; for (int x : s) t += x; return t; }
int main() {
    int a[] = {1, 2, 3, 4, 5};
    std::cout << len(a) << ' ' << std::size(a) << ' ' << total(a) << '\n'; //> 5 5 15
}
```

## Pointer to an array

`int (*row)[4]` is a pointer to an array of four int. The parentheses are required; without them you get an array of pointers.

```c run
#include <stdio.h>
int main(void) {
    int m[2][4] = {{1, 2, 3, 4}, {5, 6, 7, 8}};
    int (*row)[4] = m;               // decay: m -> pointer to the first row
    printf("%d\n", (*row)[2]);       //> 3
    row++;                           // moves by a whole row
    printf("%d\n", (*row)[0]);       //> 5
    printf("%d %d\n", row[-1][3], *(*(m + 1) + 2)); //> 4 7
}
```

## Two-dimensional arrays

`int m[R][C]` is an array of `R` arrays of `C` int each. In memory it is one contiguous block, row after row (row-major).

Address of an element: `&m[i][j] == (char *)m + (i * C + j) * sizeof(int)`. The number of rows is not part of the formula, so in a parameter the first dimension may be omitted but the second may not:

```c
void f(int m[][4], int rows);     // correct
void f(int (*m)[4], int rows);    // the same thing
void f(int **m, int rows);        // a different type! int[2][4] cannot be passed here
```

> [ub] `int m[2][4]` does not turn into `int **`. Decay removes only one level. At the address `m` there are the numbers themselves, not pointers to rows. A forced cast `(int **)m` would read a pair of numbers as an address.

Three ways to build a matrix:

| Way | Type | Memory | Access |
|---|---|---|---|
| built-in array | `int m[R][C]` | contiguous | one multiplication |
| array of row pointers | `int **m` | separate rows | two memory reads |
| flat array | `int *m` | contiguous | `m[i * C + j]` by hand |

> [c] C99 has VLA parameters: `void f(size_t r, size_t c, int m[r][c])`. The type of `m` is `int (*)[c]` with a size known at run time. It works on the heap too: `int (*m)[c] = malloc(sizeof(int[r][c]));`. C++ has no VLAs.

```c run
#include <stdio.h>
#include <stdlib.h>
int trace(size_t n, int m[n][n]) {
    int t = 0;
    for (size_t i = 0; i < n; i++) t += m[i][i];
    return t;
}
int main(void) {
    size_t n = 3;
    int (*m)[n] = malloc(sizeof(int[n][n]));
    for (size_t i = 0; i < n; i++)
        for (size_t j = 0; j < n; j++) m[i][j] = (int)(i * n + j);
    printf("%d\n", trace(n, m)); //> 12
    free(m);
}
```

## Running past a row

> [ub] `m[0][4]` with `int m[2][4]` is UB, even though `m[1][0]` physically sits there. The bound applies to the inner array. Walking the whole matrix with one pointer, `int *p = &m[0][0]; p[7]`, formally breaks the rule too; it works in practice, but a flat array is safer for a linear walk.

## Array of pointers

```c run
#include <stdio.h>
int main(void) {
    const char *names[] = {"zero", "one", "two"};
    printf("%zu\n", sizeof names / sizeof names[0]); //> 3
    printf("%s\n", names[2]);                        //> two
    const char **p = names;                          // decay: pointer to pointer
    printf("%s\n", *++p);                            //> one
}
```

Here `names` really does turn into `const char **`, because its elements are pointers.

## extern and a classic bug

The definition `char buf[100];` in one file and the declaration `extern char *buf;` in another each compile separately and even link. But the second file reads the first 8 bytes of the array as an address. Correct: `extern char buf[];`.

## std::array and containers

`std::array<int, 4>` stores the same 16 bytes, but does not decay to a pointer, can be copied by assignment, and knows its size. `.data()` gives a pointer to the data. `std::vector` has `.data()` as well; it points into the heap and becomes invalid after reallocation.

## What to put in your notes

- The definition of decay and the list of exceptions.
- The `a`, `&a[0]`, `&a` table: types and steps.
- The `(int *)(&a + 1)` puzzle and its explanation.
- Why `sizeof` lies inside a function, and four ways to pass the length.
- The address formula in a two-dimensional array; why the second size is required.
- Why `int[2][4]` is not `int **`; a memory sketch of both.
- The difference between `int *a[4]` and `int (*a)[4]`.
