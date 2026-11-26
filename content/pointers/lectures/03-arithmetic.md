# Pointer arithmetic

## Steps are measured in elements

If `p` has type `T *`, then `p + n` points `n` elements of `T` further. In bytes that is `n * sizeof(T)`.

```c run
#include <stdio.h>
int main(void) {
    int a[5] = {10, 20, 30, 40, 50};
    int *p = a;
    printf("%d\n", *(p + 2));                      //> 30
    printf("%td\n", (char *)(p + 2) - (char *)p);  //> 8
    double d[3]; double *q = d;
    printf("%td\n", (char *)(q + 2) - (char *)q);  //> 16
}
```

```mem
0x1000 | a[0] | 10 | p
0x1004 | a[1] | 20 | p + 1
0x1008 | a[2] | 30 | p + 2
0x100c | a[3] | 40 | p + 3
0x1010 | a[4] | 50 | p + 4
0x1014 |      | —  | p + 5, one past the end
```

So the type becomes the unit of measurement. That is why arithmetic on `void *` is forbidden by the standard: the size is unknown. GCC allows it as an extension, treating the size as 1; in C++ it is an error. Arithmetic on function pointers and on pointers to incomplete types is forbidden.

## Indexing

`a[i]` means `*(a + i)` by definition. That gives some amusing but true identities:

```c run
#include <stdio.h>
int main(void) {
    int a[] = {1, 2, 3, 4};
    int *mid = a + 2;
    printf("%d %d %d\n", a[2], *(a + 2), 2[a]); //> 3 3 3
    printf("%d %d\n", mid[-1], mid[1]);         //> 2 4
    printf("%d\n", &a[3] == a + 3);             //> 1
}
```

A negative index is legal as long as the result stays inside the array.

## What you can do

| Operation | Result | Condition |
|---|---|---|
| `p + n`, `n + p`, `p - n` | `T *` | the result is inside the array or one past the end |
| `++p`, `--p`, `p += n` | `T *` | same |
| `p - q` | `ptrdiff_t` | both in the same array |
| `p < q` and similar | `int` / `bool` | both in the same array |
| `p == q` | `int` / `bool` | almost any |
| `p + q` | — | forbidden: a sum of addresses has no meaning |
| `p * 2`, `p % 8` | — | forbidden, you need `uintptr_t` |

`p - q` is measured in elements and its type is signed. Print it with `%td`.

## One past the end

The standard allows a pointer to the position right **after** the last element. You may store it, compare it and subtract it. You may not dereference it.

Half-open ranges `[begin, end)` are built on this:

```c run
#include <stdio.h>
int sum(const int *begin, const int *end) {
    int s = 0;
    for (const int *p = begin; p != end; ++p) s += *p;
    return s;
}
int main(void) {
    int a[] = {1, 2, 3, 4};
    printf("%d\n", sum(a, a + 4));     //> 10
    printf("%d\n", sum(a + 1, a + 3)); //> 5
    printf("%d\n", sum(a, a));         //> 0
}
```

Advantages: the length is `end - begin`, an empty range is `begin == end`, and adjacent ranges join without overlapping. The whole STL works this way.

For arithmetic, a single object counts as an array of one element: `&x + 1` is legal, `&x + 2` is not.

> [ub] Leaving `[a, a + n]` is UB as soon as the address is **computed**, with no dereference. `a - 1` is UB too, so the backward loop `for (p = a + n - 1; p >= a; --p)` is wrong: at the end it computes `a - 1`.

The correct backward traversal:

```c run
#include <stdio.h>
int main(void) {
    int a[] = {1, 2, 3};
    for (int *p = a + 3; p != a; ) {
        --p;
        printf("%d ", *p);
    }
    printf("\n"); //> 3 2 1
}
```

## Comparing pointers to different objects

- `==` and `!=` are defined for any pointers. One subtlety: a one-past-the-end pointer of one object may happen to equal the address of the next object.
- `<`, `>` on pointers into different objects: UB in C, unspecified result in C++.
- In C++ `std::less<T *>` guarantees a total order, so `std::set<T *>` works.
- Inside a structure, fields declared later have higher addresses, and comparing them is legal.

Subtracting pointers from different arrays is UB in both languages.

## Precedence: ++ and *

Postfix operators (`p++`, `[]`, `()`, `->`, `.`) bind tighter than unary ones (`*`, `&`, `++p`, casts, `sizeof`). Unary operators bind tighter than arithmetic.

| Expression | Parsed as | What it does |
|---|---|---|
| `*p++` | `*(p++)` | reads `*p`, then moves `p` |
| `(*p)++` | | reads `*p`, then increments the value |
| `*++p` | `*(++p)` | moves `p`, then reads |
| `++*p` | `++(*p)` | increments the value and returns the new one |
| `*p + 1` | `(*p) + 1` | the value plus one |
| `*(p + 1)` | | the next element |
| `&a[1]` | `&(a[1])` | the address of an element |
| `*a.p` | `*(a.p)` | dereferences a field |
| `-*p` | | minus the value |
| `*p.x` | `*(p.x)` | not `(*p).x` |

```c run
#include <stdio.h>
int main(void) {
    int a[] = {5, 10, 15, 20};
    int *p = a;
    printf("%d\n", *p++);   //> 5
    printf("%d\n", *p);     //> 10
    printf("%d\n", (*p)++); //> 10
    printf("%d\n", *p);     //> 11
    printf("%d\n", *++p);   //> 15
    printf("%d\n", ++*p);   //> 16
    printf("%td\n", p - a); //> 2
}
```

The classic string copy idiom:

```c
while ((*dst++ = *src++)) ;
```

Breakdown: `*src++` yields a character and moves `src`; the character is written to `*dst` and `dst` moves; the value of the assignment is the character written; the loop ends on the zero, which has already been copied.

## Order of evaluation

```c
a[i] = i++;          // UB in C, and in C++ before C++17
*p = *p++;           // same
f(*p++, *p++);       // C: UB; C++17: argument order is unspecified
*p++ = *q++;         // fine: p and q are different objects
```

> [ub] Do not modify and read the same pointer twice in one expression without a sequence point (`;`, `&&`, `||`, `,`, `?:`).

## Why this is UB and not "just an address"

The compiler exploits the ban on leaving bounds: from `p + i` it infers that `i` is inside the array and drops checks. For example, the overflow check `if (p + len < p)` is removed entirely: by the standard that never happens. The right way is to compare lengths: `if (len > (size_t)(end - p))`.

The same goes for `nullptr + 0`: in C++ it is allowed and yields `nullptr`; in C before C2y it is formally UB.

## Byte arithmetic

To move by bytes, cast to `char *` or `unsigned char *`:

```c run
#include <stdio.h>
#include <stddef.h>
struct S { int id; double w; };
int main(void) {
    struct S s = {1, 2.5};
    char *raw = (char *)&s;
    double *pw = (double *)(raw + offsetof(struct S, w));
    printf("%.1f %zu\n", *pw, offsetof(struct S, w)); //> 2.5 8
}
```

## Looping by pointer or by index

A modern compiler generates the same code. Choose whichever reads better. Pointers are convenient for pairs of ranges, partitioning, merging and parsing text. Indices are convenient when you need the element number.

Watch out for unsigned types: `size_t i; for (i = n - 1; i >= 0; i--)` never ends, because `i >= 0` is always true.

## What to put in your notes

- `p + n` in elements; the formula in bytes.
- `a[i] ≡ *(a + i) ≡ i[a]`; negative indices.
- The table of allowed operations and result types.
- The "one past the end" rule, half-open ranges, the correct backward traversal.
- The `*p++`, `(*p)++`, `*++p`, `++*p` table: learn it by heart.
- The breakdown of `while ((*dst++ = *src++))`.
- Why `p + len < p` does not work as a check.
