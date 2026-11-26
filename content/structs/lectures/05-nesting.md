# Nesting, arrays of structures, self-reference

## Nested and anonymous members

A structure can contain another structure by value, provided the inner type is already complete. The inner fields sit inline inside the outer object with no extra pointer indirection.

Since C11, a structure or union member with no tag and no declarator name is an **anonymous member**. Its fields are promoted directly into the enclosing structure's scope and are accessed as if they belonged to the outer type.

```c run
#include <stdio.h>

struct rect {
    struct { int x, y; };        // anonymous struct (C11)
    struct { int w, h; } size;   // named nested struct
};

int main(void) {
    struct rect r = {{10, 20}, .size = {30, 40}};
    printf("%d %d %d %d\n", r.x, r.y, r.size.w, r.size.h); //> 10 20 30 40
}
```

> [c] Declaring a tagged inner type inside an outer struct (`struct outer { struct inner { int x; } a; };`) places `struct inner` in the enclosing file or block scope, not inside `struct outer`. In C23, `{}` zero-initializes any nested struct and `nullptr` replaces `NULL`; in C17, an initializer list must contain at least one element (`{0}`).

> [cpp] Standard C++20 supports anonymous **unions**, not anonymous **structs** (GCC accepts anonymous structs only as a GNU extension). A tagged type defined inside `struct Outer` is scoped to `Outer` and must be named `Outer::Inner` outside it.

```c
// C23-only syntax (not executed under -std=gnu17)
struct node { int val; struct node *next; };
struct node empty = {};                  // empty initializer in C23
struct node head = {1, nullptr};         // nullptr keyword in C23
```

## Name conflicts

Promoting fields from an anonymous member into the enclosing structure creates a collision if two anonymous members—or an anonymous member and the outer structure—declare the same identifier.

```c bad
struct point {
    struct { int x, y; };
    struct { int x, z; }; // error: duplicate member 'x'
};

int main(void) { return 0; }
```

To resolve a conflict, give at least one of the nested structures a member name so its fields stay behind `.` (such as `a.x` and `b.x`).

C and C++ also differ on when a field may share the enclosing type's tag name. In C, tags and members live in separate namespaces, so `struct node { int node; };` is always legal. C++ accepts it too, but only while the class has no user-declared constructor: add `node();` and the member `node` becomes an error. Member functions, static members and nested types may never have the class's name.

## Arrays of structures and pointer arithmetic

In `struct T arr[N]`, all `N` elements sit contiguously in memory. Each element occupies `sizeof(struct T)` bytes, which includes both internal padding between fields and **tail padding** at the end so the next element starts at an aligned address. Consequently, `sizeof(struct T)` is always a multiple of `alignof(struct T)`.

On x86-64 Linux, `struct slot { int id; char tag; };` has `alignof` 4 and `sizeof` 8 (3 bytes of tail padding after `tag`):

```mem
0x00 | arr[0].id  | 10   | 4 bytes, offset 0
0x04 | arr[0].tag | 'a'  | 1 byte, offset 4
0x05 | (padding)  | --   | 3 bytes tail padding
0x08 | arr[1].id  | 20   | next element starts at +8
0x0c | arr[1].tag | 'b'  | 1 byte, offset 12
0x0d | (padding)  | --   | 3 bytes tail padding
```

Pointer arithmetic scales by the full element size: `p + 1` advances the address by `sizeof(*p)` bytes, never by the sum of field sizes.

```c run
#include <stdalign.h>
#include <stdio.h>

struct slot {
    int id;
    char tag;
};

int main(void) {
    struct slot arr[3] = {{10, 'a'}, {20, 'b'}, {30, 'c'}};
    struct slot *p = arr;
    long step = (long)((char *)(p + 1) - (char *)p);
    printf("%zu %zu %ld\n", sizeof(struct slot), alignof(struct slot), step); //> 8 4 8
    for (int i = 0; p < arr + 3; p++, i++)
        printf("%s%d:%c", i ? " " : "", p->id, p->tag);
    printf("\n"); //> 10:a 20:b 30:c
}
```

Forming the one-past-the-end pointer `arr + 3` for the loop bound is valid; dereferencing it is UB.

## Two-dimensional tables of structures

A 2D array `struct cell grid[R][C]` is an array of `R` rows, each holding `C` `struct cell` elements in row-major order. When `grid` decays to a pointer, its type is `struct cell (*)[C]` (a pointer to a row of `C` structs), not `struct cell **`.

```c run
#include <stdio.h>

struct cell { int row, col; };

int main(void) {
    struct cell grid[2][3] = {
        {{0, 0}, {0, 1}, {0, 2}},
        {{1, 0}, {1, 1}, {1, 2}},
    };
    struct cell (*r)[3] = grid;
    printf("%zu\n", sizeof(*r)); //> 24
    printf("%d %d\n", r[1][2].row, (*(r + 1))[1].col); //> 1 1
}
```

Stepping `r + 1` advances by `sizeof(*r)` = `3 * sizeof(struct cell)` = 24 bytes.

For heap-allocated tables with runtime dimensions `R` and `C`, prefer a single flat allocation (`struct cell *p = malloc(R * C * sizeof *p)`) indexed by `p[r * C + c]`. It keeps all structs contiguous in one block and needs one `free`. In C, a pointer to a VLA row (`struct cell (*p)[C] = malloc(R * sizeof *p)`) gives `p[r][c]` syntax with one allocation; standard C++ has no VLAs, so use a flat `std::vector<cell>` of size `R * C`.

## Sorting and searching arrays of structures

Standard C provides `qsort` and `bsearch` in `<stdlib.h>`. `qsort` takes `void *` to the array, the element count, the element size `sizeof(arr[0])`, and a comparator `int cmp(const void *pa, const void *pb)`. `bsearch` first takes `const void *key`, the value to find, then `const void *` to the array and the same count, size and comparator.

Write comparators carefully:

- Cast `pa` and `pb` to `const struct T *` (explicit `static_cast` is required in C++).
- Never return `a->key - b->key` for signed integers: large differences overflow and trigger UB. Use `(a->key > b->key) - (a->key < b->key)`.
- Break ties on secondary fields so ordering is deterministic.
- Only call `bsearch` on an array already sorted by the **same** comparator, and pass `&key` of the same `struct T` type.

```c run
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

struct entry { int score; const char *name; };

static int by_score_desc(const void *pa, const void *pb) {
    const struct entry *a = pa, *b = pb;
    if (a->score != b->score)
        return (b->score > a->score) - (b->score < a->score);
    return strcmp(a->name, b->name);
}

int main(void) {
    struct entry t[] = {{50, "bob"}, {90, "amy"}, {90, "ada"}};
    size_t n = sizeof(t) / sizeof(t[0]);
    qsort(t, n, sizeof(t[0]), by_score_desc);
    printf("%s %s %s\n", t[0].name, t[1].name, t[2].name); //> ada amy bob
    struct entry key = {90, "amy"};
    struct entry *found = bsearch(&key, t, n, sizeof(t[0]), by_score_desc);
    printf("%d\n", found ? (int)(found - t) : -1); //> 1
}
```

> [cpp] `qsort` swaps elements by copying raw bytes, so in C++ it is UB on types that are not trivially copyable (such as structs containing `std::string`). `bsearch` only reads, but neither function is type-safe. In C++20, use `std::sort` (or `std::ranges::sort`) and `std::lower_bound`, which are type-safe and inline the comparator.

## Forward declarations, incomplete types, mutual recursion

Writing `struct T;` without braces introduces an **incomplete type**: the compiler knows the type exists, not its size or fields.

| Operation on incomplete `struct T` | Allowed? |
|---|---|
| Declare `struct T *p` or `typedef struct T T` | Yes |
| Declare a function prototype using `struct T` | Yes |
| Define a variable or struct field of type `struct T` | No |
| Apply `sizeof`, `alignof`, `*p`, `p->m`, or `p + 1` | No |

Two types cannot contain each other by value because their sizes would be infinite. Mutually recursive structures break the cycle with pointers: forward-declare one type, define the second holding a pointer to the first, then complete the first.

```c run
#include <stdio.h>

struct team;

struct player {
    const char *name;
    struct team *club;
};

struct team {
    const char *title;
    struct player *captain;
};

int main(void) {
    struct player p = {"Mia", NULL};
    struct team t = {"Reds", &p};
    p.club = &t;
    printf("%s -> %s -> %s\n", p.name, p.club->title, p.club->captain->name); //> Mia -> Reds -> Mia
}
```

> [c] In C17, redeclaring `struct team { ... };` in the same scope is an error. In C23, two struct definitions in the same translation unit with the same tag and identical members are compatible.

> [cpp] In C++, `struct Team;` lets you use `Team` without repeating `struct`. `std::unique_ptr<Node>` (since C++11) and `std::vector<Node>` (since C++17) may be declared as members of `struct Node` while `Node` is still incomplete.

## Lists and trees as aggregates

Recursive aggregates like linked lists and binary trees usually link nodes via pointers (`struct node *next`, `struct node *left, *right`). An alternative in both C and C++ is an **index-based pool**: store all nodes in one array of structs and replace pointers with integer indices (`-1` for empty).

```c run
#include <stdio.h>

struct tnode { int val, left, right; };

static void inorder(const struct tnode *pool, int idx, int *first) {
    if (idx < 0) return;
    inorder(pool, pool[idx].left, first);
    printf("%s%d", *first ? "" : " ", pool[idx].val);
    *first = 0;
    inorder(pool, pool[idx].right, first);
}

int main(void) {
    struct tnode pool[] = {
        {20, 1, 2},
        {10, -1, -1},
        {30, -1, -1},
    };
    int first = 1;
    inorder(pool, 0, &first);
    printf("\n"); //> 10 20 30
}
```

Index-based aggregates offer three advantages over pointer-linked nodes on x86-64:

- Reallocating the pool (`realloc` or `std::vector::push_back`) never invalidates indices.
- Two 32-bit `int` links take 8 bytes instead of 16 bytes for two 64-bit pointers.
- Contiguous nodes improve cache locality and are trivial to copy or serialize.

## Poor man's inheritance and the first-member rule

In C, single inheritance is simulated by placing the base structure as the **first member** of the derived structure. The **first-member rule** guarantees zero padding before the initial member (`offsetof(struct derived, base) == 0`). A pointer to the enclosing structure, suitably cast, points to its first member, and a pointer to that first member can be cast back to the enclosing structure.

```c run
#include <stddef.h>
#include <stdio.h>

struct shape { int kind, x, y; };
struct circle { struct shape base; int r; };

static void move_shape(struct shape *s, int dx, int dy) {
    s->x += dx;
    s->y += dy;
}

int main(void) {
    struct circle c = {{1, 10, 20}, 5};
    move_shape((struct shape *)&c, 3, -4);
    struct circle *cp = (struct circle *)&c.base;
    printf("%zu %d %d %d\n", offsetof(struct circle, base), cp->base.x, cp->base.y, cp->r); //> 0 13 16 5
}
```

> [cpp] In C++20, pointer-interconvertibility between a struct and its first non-static data member holds only when the struct is **standard-layout** (no virtual functions, no mixed public/private data, and at most one class in the hierarchy with non-static data members).

> [ub] The first-member rule applies to single objects, never to arrays. Walking `struct circle arr[N]` through a `struct shape *p` is UB because `p + 1` steps by `sizeof(struct shape)`, not `sizeof(struct circle)`.

When a sub-struct is **not** the first member—for instance, a second embedded `struct link` in an intrusive list—simple casting breaks because its offset is non-zero. As covered in Pointers, recover the enclosing object with `container_of(ptr, type, member)`, which subtracts `offsetof(type, member)` from `(char *)ptr`.

## Ownership trees

When a tree node owns its children in C (allocated via `malloc`), every edge implies cleanup responsibility. A shallow copy (`struct node b = a;`) duplicates owning pointers and leads to double-free. Teardown must visit children in post-order—freeing every child subtree before calling `free(node)`.

In C++20, express an ownership tree directly in the struct definition with `std::vector<Node>` or `std::unique_ptr<Node>`. Destructors free children automatically, while non-owning links such as `parent` remain raw pointers. The order in which a `std::vector` destroys its elements is not specified.

```cpp run
#include <iostream>
#include <string>
#include <vector>

struct Node {
    std::string name;
    Node *parent = nullptr;
    std::vector<Node> children;
};

int sum_nodes(const Node &n) {
    int total = 1;
    for (const Node &ch : n.children) total += sum_nodes(ch);
    return total;
}

int main() {
    Node root{"root", nullptr, {{"left", nullptr, {}}, {"right", nullptr, {}}}};
    for (Node &ch : root.children) ch.parent = &root;
    std::cout << sum_nodes(root) << ' ' << root.children[1].parent->name << '\n'; //> 3 root
}
```

> [note] Pushing more children into `root.children` later can reallocate its buffer and move the child `Node`s. Their own `parent` pointers still point at `root`, which did not move, but every pointer *to* a moved child becomes dangling, including the `parent` pointers of its own children; use `std::vector<std::unique_ptr<Node>>` if node addresses must stay stable across insertions. Very deep ownership trees can also overflow the call stack during recursive destruction unless flattened iteratively.

## What to put in your notes

- Anonymous structs (C11, no tag, no name) vs anonymous unions only in standard C++20; tag scoping differences between C and C++.
- Name conflict rules for anonymous members and C tag vs member namespaces.
- Array of structs layout: tail padding, `sizeof(T)` as a multiple of `alignof(T)`, and `p + 1` step size.
- 2D tables: `struct cell (*r)[C]` decay vs `struct cell **`; flat dynamic allocation.
- Safe `qsort`/`bsearch` comparators (`(a > b) - (a < b)`, tie-breaking, same-type key) vs C++ `std::sort`/`std::lower_bound`.
- Incomplete types table and breaking mutual recursion with pointers.
- Pointer-linked vs index-based aggregate trees.
- First-member rule (`offsetof == 0`, standard-layout limit in C++, array-stepping UB) and `container_of` when offset is non-zero.
- Ownership trees: post-order `free` in C vs `std::vector<Node>` / `std::unique_ptr<Node>` with non-owning raw back-pointers in C++20.
