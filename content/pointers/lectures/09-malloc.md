# Dynamic memory in C

## Four functions

| Function | What it does | Contents |
|---|---|---|
| `malloc(n)` | allocates `n` bytes | garbage |
| `calloc(k, n)` | allocates `k * n` bytes, checks for overflow | zeros |
| `realloc(p, n)` | changes the block size | old data kept up to the smaller size |
| `free(p)` | releases | — |

There is also `aligned_alloc(align, size)` (C11), released with the same `free`. C23 added `free_sized` and `strdup`.

The correct form of a call:

```c
int *a = malloc(n * sizeof *a);
if (a == NULL) { /* handle it */ }
```

- `sizeof *a` rather than `sizeof(int)`: if the type changes, there is one place to edit.
- No need to cast the result in C: `void *` converts by itself. In C++ the cast is required, but there `new` or a container is better.
- The check is mandatory. On Linux, because of overcommit, `malloc` rarely returns `NULL`, but with huge sizes or limits it does.

## Size overflow

> [ub] With a huge `n`, `malloc(n * sizeof *a)` overflows: unsigned multiplication wraps around, a small block is allocated, and writes run out of bounds. This is a classic vulnerability.

```c run
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
int main(void) {
    size_t n = SIZE_MAX / 4 + 2;                 // an attacker's "number of elements"
    printf("%zu\n", n * sizeof(int));            //> 4
    int *p = calloc(n, sizeof(int));             // calloc notices the overflow
    printf("%s\n", p ? "allocated" : "NULL");    //> NULL
    free(p);
}
```

Either `calloc`, or an explicit check: `if (n > SIZE_MAX / sizeof *a) return NULL;`.

## malloc(0)

It may return `NULL` or a unique pointer that must not be dereferenced but must be freed. The check `if (!p)` in this case does not mean an error.

## realloc

There are three outcomes: the block is extended in place; a new one is allocated, the data copied and the old one freed; failure, `NULL` is returned and the **old block is still alive**.

```c
p = realloc(p, n);          // bug: on NULL the old block is lost forever

void *tmp = realloc(p, n);  // correct
if (!tmp) { free(p); return -1; }
p = tmp;
```

After a successful `realloc` all previous pointers into the block are invalid, even if the address looks the same. `realloc(NULL, n)` is equivalent to `malloc(n)`. `realloc(p, 0)` is declared UB in C23; do not use it.

A dynamic array with doubling:

```c run
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
struct vec { int *data; size_t len, cap; };

int push(struct vec *v, int x) {
    if (v->len == v->cap) {
        size_t cap = v->cap ? v->cap * 2 : 4;
        if (cap > SIZE_MAX / sizeof *v->data) return -1;
        int *d = realloc(v->data, cap * sizeof *d);
        if (!d) return -1;            // v is not damaged
        v->data = d;
        v->cap = cap;
    }
    v->data[v->len++] = x;
    return 0;
}
int main(void) {
    struct vec v = {0};
    for (int i = 0; i < 10; i++) push(&v, i * i);
    printf("%zu %zu %d\n", v.len, v.cap, v.data[9]); //> 10 16 81
    free(v.data);
}
```

Why doubling: the total number of copies for `n` appends is less than `2n`, that is amortized O(1). Growing by a constant would give O(n²).

The self-reference problem: `push(&v, v.data[0])` is safe, because the value is copied into the parameter before `realloc`. If the parameter were a `const int *` pointer, it would dangle after `realloc`.

## free

- The argument: exactly the pointer the allocator returned, or `NULL`.
- `free(p + 1)`, `free(&local)`, a repeated `free(p)` are UB.
- `free` does not null out `p`; it receives a copy.
- Memory is usually not returned to the system right away; it stays in the allocator's lists.

```c run ub
#include <stdlib.h>
int main(void) {
    int *p = malloc(4 * sizeof *p);
    int *q = p;
    free(p);
    p = NULL;      // does not help: q still stores the address
    free(q);       // double free
}
```

Assigning `p = NULL` after `free` is useful if the pointer lives on, but it does not save other copies of the address.

## Leaks

A leak happens when the last pointer to a block is lost. Typical places:

```c run ub
#include <stdlib.h>
#include <string.h>
char *make(const char *a) {
    char *buf = malloc(64);
    char *copy = malloc(32);
    if (strlen(a) > 10) return NULL;  // buf and copy are lost
    strcpy(copy, a);
    strcpy(buf, copy);
    free(copy);
    return buf;
}
int main(void) { free(make("a very long string")); }
```

A single exit point through `goto` is accepted practice in C:

```c
int work(void) {
    int rc = -1;
    char *a = NULL, *b = NULL;
    a = malloc(100); if (!a) goto done;
    b = malloc(200); if (!b) goto done;
    /* ... */
    rc = 0;
done:
    free(b);
    free(a);
    return rc;
}
```

Initializing to `NULL` and the legality of `free(NULL)` make cleanup identical on every path.

## Ownership

The owner of a block is obliged to free it. The language does not track this, so the agreement is written in comments and names: `create/destroy`, `open/close`. At any moment there is one owner. Other pointers **borrow**: they look, but do not free and do not outlive the owner.

## A flexible array at the end of a structure

```c run
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
struct str { size_t len; char data[]; };   // flexible array member, C99
struct str *str_new(const char *s) {
    size_t n = strlen(s);
    struct str *r = malloc(sizeof *r + n + 1);
    if (!r) return NULL;
    r->len = n;
    memcpy(r->data, s, n + 1);
    return r;
}
int main(void) {
    struct str *s = str_new("flex");
    printf("%zu %s %zu\n", s->len, s->data, sizeof(struct str)); //> 4 flex 8
    free(s);
}
```

One block instead of two: fewer calls and better locality. Such a structure must not be copied by assignment or kept in an array. Standard C++ has no such thing.

## How an allocator works

Simplified: a header with the block size lies before the returned address. That is why `free` does not need a size.

```mem
p - 16 | header    | size, flags            | bookkeeping
p      | data      | what malloc returned   | yours
p + n  | tail      | rounding up to 16      | not yours
```

Free blocks are linked into lists by size. On release, adjacent free blocks are merged (coalescing). Writing past the end damages the neighbour's header, and the crash comes later, in another `malloc` or `free`. So the place of the crash often differs from the place of the bug.

**Internal fragmentation**: a block is larger than requested. **External**: there is enough free memory, but it is split into pieces.

Large blocks (from 128 KB in glibc, the threshold varies) are taken with `mmap` and returned to the system immediately.

## alloca and VLA

`alloca(n)` allocates on the caller's stack and releases on leaving the **function**, not the block. A VLA is released on leaving the block. Neither reports a stack overflow error.

## What to put in your notes

- The table of four functions and the correct form of `malloc`.
- Overflow of `n * sizeof` and two ways to protect against it.
- The three outcomes of `realloc`, the correct pattern with `tmp`.
- The dynamic array from memory, and why doubling.
- The list of what must not be passed to `free`.
- The cleanup pattern with `goto`.
- A sketch of a block with its header; why the crash is "somewhere else".
- The flexible array.
