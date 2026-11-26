# Advanced techniques and summary

## Pointers and the cache

Reading memory that is not in cache costs about 100 ns; from L1, about 1 ns. The processor loads lines of 64 bytes and predicts sequential access.

A linked list is the worst case: each step `p->next` depends on the previous read, so the address cannot be predicted. That is why `std::vector` is almost always faster than `std::list`, even with insertions in the middle.

```cpp run
#include <chrono>
#include <iostream>
#include <list>
#include <numeric>
#include <vector>
template <class C> long long time_sum(const C &c) {
    auto t = std::chrono::steady_clock::now();
    volatile long long s = std::accumulate(c.begin(), c.end(), 0LL);
    (void)s;
    return std::chrono::duration_cast<std::chrono::microseconds>(std::chrono::steady_clock::now() - t).count();
}
int main() {
    std::vector<int> v(300000, 1);
    std::list<int> l(v.begin(), v.end());
    std::cout << "vector, us: " << time_sum(v) << "\nlist, us:   " << time_sum(l) << '\n';
}
```

Instead of pointers, **indices** into an array are often stored: 4 bytes instead of 8, they survive reallocation and are easy to save to a file.

## Arena

A linear allocator: one large block, allocating moves a pointer, releasing happens all at once.

```c run
#include <stdio.h>
#include <stddef.h>
#include <stdint.h>
struct arena { unsigned char *cur, *end; };
void *arena_alloc(struct arena *a, size_t n, size_t align) {
    uintptr_t p = (uintptr_t)a->cur;
    size_t pad = (align - p % align) % align;           // distance to a multiple
    if (pad > (size_t)(a->end - a->cur) || n > (size_t)(a->end - a->cur) - pad) return NULL;
    void *r = a->cur + pad;
    a->cur += pad + n;
    return r;
}
int main(void) {
    static _Alignas(max_align_t) unsigned char mem[64];
    struct arena a = {mem, mem + sizeof mem};
    char *c = arena_alloc(&a, 1, 1);
    double *d = arena_alloc(&a, sizeof *d, _Alignof(double));
    printf("%td\n", (unsigned char *)d - (unsigned char *)c); //> 8
    printf("%d\n", arena_alloc(&a, 1000, 1) == NULL);         //> 1
}
```

The check is written with subtraction rather than `cur + pad + n > end`: that way nothing goes out of bounds during the computation.

Rounding up to a multiple of a power of two: `(p + align - 1) & ~(align - 1)`.

## A pool with an intrusive list

Blocks of the same size. A free block stores inside itself a pointer to the next free one: no bookkeeping memory is needed.

```c run
#include <stdio.h>
#include <stddef.h>
union slot { union slot *next; max_align_t pad; unsigned char raw[32]; };
struct pool { union slot *free; };
void pool_init(struct pool *p, union slot *mem, size_t n) {
    p->free = NULL;
    while (n--) { mem[n].next = p->free; p->free = &mem[n]; }
}
void *pool_get(struct pool *p) {
    union slot *s = p->free;
    if (s) p->free = s->next;
    return s;
}
void pool_put(struct pool *p, void *x) {
    union slot *s = x;
    s->next = p->free;
    p->free = s;
}
int main(void) {
    static union slot mem[2];
    struct pool p; pool_init(&p, mem, 2);
    void *a = pool_get(&p), *b = pool_get(&p);
    printf("%d %d\n", a != b, pool_get(&p) == NULL); //> 1 1
    pool_put(&p, a);
    printf("%d\n", pool_get(&p) == a);               //> 1
}
```

## Tagged pointers

The address of an object aligned to 8 has three zero low bits. Flags are hidden in them: the color of a red-black tree node, the kind of a value in an interpreter, a deletion mark. Always mask before dereferencing, and work through `uintptr_t`.

## XOR list

A doubly linked list with a single field `link = prev ^ next` (through `uintptr_t`). Knowing the previous node, we get the next: `next = link ^ prev`. It saves 8 bytes, but a node cannot be removed given only its pointer, and debuggers and garbage collectors break. Useful as an exercise.

## std::span, string_view, mdspan

A "pointer + length" pair with no ownership. It replaces `(T *p, size_t n)` in interfaces. The rule: fine as parameters, store in fields only with a clear lifetime, return only for data that outlives the call.

## addressof, to_address, pointer_traits

- `std::addressof(x)` gives the address even if `operator&` is overloaded.
- `std::to_address(p)` extracts the raw address from a smart or fancy pointer.
- `std::pointer_traits` lets an allocator use its own pointers, for example offsets in shared memory.

## operator-> and chaining

For a class, `p->x` calls `p.operator->()`, and if what comes back is not a raw pointer, the call is repeated. Proxy objects are built this way.

```cpp run
#include <iostream>
struct Data { int v = 3; };
struct Log { Data *d; Data *operator->() { std::cout << "access "; return d; } };
struct Ptr { Data *d; Log operator->() { return Log{d}; } };
int main() {
    Data d; Ptr p{&d};
    std::cout << p->v << '\n'; //> access 3
}
```

The order of evaluation here has been defined since C++17: the left operand of `<<` is evaluated before the right one, but `std::cout` itself prints nothing, so "access" appears before the number.

## Relative pointers

Instead of an address, an offset from the field itself or from the start of the file is stored. Such data can be mapped with `mmap` at any address and used without parsing. Some database formats and Boost's `offset_ptr` work this way.

## Atomic pointers

`std::atomic<T *>` gives atomic reads, writes, `fetch_add` and `compare_exchange`. Lock-free structures are built on it. The main difficulties are the ABA problem and the question of when a node may be freed (hazard pointers, RCU).

## Pointers in other languages

References in Java and Python are pointers without arithmetic and with a garbage collector. In Rust the ownership and borrowing rules from chapters 9 and 15 are checked by the compiler. Understanding the C model explains what happens inside all of them.

## Summary: choosing a tool in C++

1. A value on the stack.
2. A container: `vector`, `string`, `array`.
3. `unique_ptr`, if you need the heap and a single owner (polymorphism, a large object, Pimpl).
4. `shared_ptr`, only if there really are several owners.
5. `T &` for a mandatory borrow, `T *` for an optional one.
6. `span` and `string_view` for sequences.
7. A bare `new` only inside an owning class.

## Summary: questions for every pointer

1. What does it point to, and of what type?
2. Can it be null?
3. How many elements are there?
4. Who is the owner?
5. How long does the object live?
6. May you write?
7. Who else points there?
8. Is the address aligned?

If all eight have an answer, the pointer will not cause a bug.

## Self-check before the quiz

Answer out loud, without peeking:

- How do `a`, `&a`, `&a[0]` differ?
- Why can't `int m[2][3]` be passed to an `int **`?
- What does `*p++` return and what changes?
- Why is `int **` → `const int **` forbidden?
- What are the three outcomes of `realloc`?
- What does `new` do besides allocating?
- Through which types may you look at another object?
- How do you remove a list node with no special case for the head?
- When does the control block of a `shared_ptr` die?
- What will ASan not catch?

## What to put in your notes

- Why a list is slower than a vector.
- The arena: the alignment formula and the safe room check.
- The pool: where the free list is kept.
- Tagged pointers and the XOR list: the idea and the drawbacks.
- The "choosing a tool" list and the eight questions.
