# Pointer to pointer

## Why a second level is needed

1. To modify someone else's pointer inside a function.
2. To work with an array of pointers (`argv`, a string table).
3. To build a matrix out of separate rows.
4. To modify linked structures with no special cases.
5. To sort addresses without moving the data itself.

```mem
0x1000 | x  | 7      | int
0x2000 | p  | 0x1000 | int *
0x3000 | pp | 0x2000 | int **
```

`*pp` is `p`, `**pp` is `x`. `pp + 1` moves by the size of a pointer, 8 bytes.

## An owning output

```c run
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
// 0 on success, -1 when out of memory. The caller frees *out.
int dup_upper(const char *s, char **out) {
    size_t n = strlen(s);
    char *r = malloc(n + 1);
    if (!r) return -1;
    for (size_t i = 0; i < n; i++)
        r[i] = (char)(s[i] >= 'a' && s[i] <= 'z' ? s[i] - 32 : s[i]);
    r[n] = '\0';
    *out = r;             // written only on success
    return 0;
}
int main(void) {
    char *u = NULL;
    if (dup_upper("gym", &u) == 0) printf("%s\n", u); //> GYM
    free(u);
}
```

A related idiom is "free and null out": `void destroy(T **p) { if (p && *p) { free(*p); *p = NULL; } }`.

## A matrix made of rows

```c run
#include <stdio.h>
#include <stdlib.h>
void free_matrix(int **m, size_t r) {
    if (!m) return;
    for (size_t i = 0; i < r; i++) free(m[i]);
    free(m);
}
int **make_matrix(size_t r, size_t c) {
    int **m = calloc(r, sizeof *m);          // null pointers in case of an error
    if (!m) return NULL;
    for (size_t i = 0; i < r; i++) {
        m[i] = calloc(c, sizeof **m);
        if (!m[i]) { free_matrix(m, r); return NULL; }
    }
    return m;
}
int main(void) {
    int **m = make_matrix(2, 3);
    m[1][2] = 8;
    int *t = m[0]; m[0] = m[1]; m[1] = t;    // swapping rows in O(1)
    printf("%d %d\n", m[0][2], m[1][2]);     //> 8 0
    free_matrix(m, 2);
}
```

```mem
m     | m[0] | 0x5000 | -> row 0
m + 8 | m[1] | 0x7000 | -> row 1
0x5000 | row 0 | 0 0 8 | separate block
0x7000 | row 1 | 0 0 0 | separate block
```

Order matters: allocate top down, free bottom up. After `free(m)` you may no longer read `m[i]`.

## A matrix in a single block

The rows are adjacent, and the pointers to them sit at the start of the same block. One `malloc`, one `free`, the data is close together in cache.

```c run
#include <stdio.h>
#include <stdlib.h>
double **make(size_t r, size_t c) {
    size_t head = r * sizeof(double *);
    size_t a = _Alignof(double);
    head = (head + a - 1) / a * a;                    // data alignment
    double **m = malloc(head + r * c * sizeof(double));
    if (!m) return NULL;
    double *data = (double *)((char *)m + head);
    for (size_t i = 0; i < r; i++) m[i] = data + i * c;
    return m;
}
int main(void) {
    double **m = make(3, 4);
    m[2][3] = 1.5;
    printf("%.1f %td\n", m[2][3], m[1] - m[0]); //> 1.5 4
    free(m);
}
```

## Linked lists and the int ** trick

Removing a node the usual way needs a separate case for the head:

```c
struct node *prev = NULL, *cur = head;
while (cur) {
    if (cur->val == x) {
        if (prev) prev->next = cur->next;
        else      head = cur->next;     // special case
        ...
```

With a double pointer the case disappears. We walk not over nodes but over the **addresses of pointers to nodes**: first `&head`, then `&head->next`, and so on.

```c run
#include <stdio.h>
#include <stdlib.h>
struct node { int val; struct node *next; };

void push(struct node **head, int v) {
    struct node *n = malloc(sizeof *n);
    n->val = v;
    n->next = *head;
    *head = n;
}
void remove_all(struct node **head, int x) {
    struct node **pp = head;
    while (*pp) {
        struct node *cur = *pp;
        if (cur->val == x) {
            *pp = cur->next;     // rewrite the pointer that led here
            free(cur);           // do not move pp: a new node is already there
        } else {
            pp = &cur->next;
        }
    }
}
int main(void) {
    struct node *h = NULL;
    int v[] = {1, 2, 1, 3, 1};
    for (int i = 0; i < 5; i++) push(&h, v[i]);   // 1 3 1 2 1
    remove_all(&h, 1);
    for (struct node *p = h; p; p = p->next) printf("%d ", p->val);
    printf("\n"); //> 3 2
    while (h) { struct node *n = h->next; free(h); h = n; }
}
```

Inserting into a sorted list follows the same scheme:

```c
void insert_sorted(struct node **pp, struct node *n) {
    while (*pp && (*pp)->val < n->val) pp = &(*pp)->next;
    n->next = *pp;
    *pp = n;
}
```

The order of assignments is essential: first `n->next`, then `*pp`, otherwise the tail is lost.

## Search tree

```c run
#include <stdio.h>
#include <stdlib.h>
struct t { int key; struct t *l, *r; };
struct t **find(struct t **pp, int key) {           // the slot where the node is or should be
    while (*pp && (*pp)->key != key)
        pp = key < (*pp)->key ? &(*pp)->l : &(*pp)->r;
    return pp;
}
void insert(struct t **root, int key) {
    struct t **slot = find(root, key);
    if (!*slot) { *slot = calloc(1, sizeof **slot); (*slot)->key = key; }
}
void print(const struct t *x) { if (x) { print(x->l); printf("%d ", x->key); print(x->r); } }
void drop(struct t *x) { if (x) { drop(x->l); drop(x->r); free(x); } }
int main(void) {
    struct t *root = NULL;
    int v[] = {5, 2, 8, 1, 5};
    for (int i = 0; i < 5; i++) insert(&root, v[i]);
    print(root); printf("\n"); //> 1 2 5 8
    drop(root);
}
```

One function, `find`, serves lookup, insertion and removal.

## Sorting pointers

When elements are large, sort an array of pointers. The `qsort` comparator receives pointers to the **array elements**, and the elements are themselves pointers, so there is an extra level inside:

```c run
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
int cmp(const void *a, const void *b) {
    const char *x = *(const char *const *)a;
    const char *y = *(const char *const *)b;
    return strcmp(x, y);
}
int main(void) {
    const char *w[] = {"pear", "apple", "fig"};
    qsort(w, 3, sizeof w[0], cmp);
    printf("%s %s %s\n", w[0], w[1], w[2]); //> apple fig pear
}
```

The mistake `strcmp(a, b)` without dereferencing compiles silently: `void *` converts to anything.

## Three stars and more

`T ***` appears, for example, as an output parameter for a matrix: `int make(int ***out, ...)`. Beyond two levels code reads poorly. Better define a structure `struct matrix { size_t r, c; int **rows; };`.

## What to put in your notes

- The five cases for `T **`.
- The order of allocating and freeing a matrix, and handling an error halfway.
- A matrix in a single block: a sketch and the alignment.
- `remove_all` using `struct node **` from memory, with a sketch of what exactly `*pp = cur->next` rewrites.
- `find` for a tree, returning a slot.
- The comparator for an array of strings and why it dereferences twice.
