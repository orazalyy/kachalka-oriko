# Pointers to structures and objects

## The -> operator

`p->x` is `(*p).x`. The parentheses are needed because the dot binds tighter than the asterisk.

```c run
#include <stdio.h>
struct point { int x, y; };
int main(void) {
    struct point a = {1, 2}, *p = &a;
    p->x += 10;
    (*p).y++;
    int *py = &p->y;         // address of a field: &(p->y)
    *py *= 5;
    printf("%d %d\n", a.x, a.y); //> 11 15
    printf("%d\n", ++p->x);  //> 12
}
```

Precedence: `++p->x` is `++(p->x)`; `(++p)->x` moves the pointer; `*p->s` is `*(p->s)`; `p->s++` is `(p->s)++`.

## Incomplete types and self-reference

A structure cannot contain itself (its size would be infinite), but it can contain a pointer to itself: the size of a pointer is known.

```c
struct node {
    int val;
    struct node *next;       // at this point struct node is an incomplete type
};
struct a; struct b;          // mutual references
struct a { struct b *pb; };
struct b { struct a *pa; };
```

With an incomplete type you may declare a pointer and pass it around. You may not use `sizeof`, dereference, access fields, or do arithmetic.

## Opaque pointer

An encapsulation technique in C: the header has only the declaration, and the definition is hidden in the `.c` file.

```c
// stack.h
typedef struct stack stack;
stack *stack_new(void);
void   stack_push(stack *, int);
int    stack_pop(stack *);
void   stack_free(stack *);
```

The user cannot see the fields and cannot create the object on the stack. The implementation can change without recompiling its users. `FILE *` is built similarly. In C++ this is Pimpl: `std::unique_ptr<Impl>`, with the destructor defined in the `.cpp`, where `Impl` is complete.

## Singly linked list

```c run
#include <stdio.h>
#include <stdlib.h>
struct node { int val; struct node *next; };
struct node *reverse(struct node *head) {
    struct node *prev = NULL;
    while (head) {
        struct node *next = head->next;  // 1. remember
        head->next = prev;               // 2. turn around
        prev = head;                     // 3. advance prev
        head = next;                     // 4. advance head
    }
    return prev;
}
int main(void) {
    struct node c = {3, NULL}, b = {2, &c}, a = {1, &b};
    for (struct node *p = reverse(&a); p; p = p->next) printf("%d ", p->val);
    printf("\n"); //> 3 2 1
}
```

Walking while freeing: the next address must be read **before** `free`.

```c
while (p) { struct node *next = p->next; free(p); p = next; }
for (; p; p = p->next) free(p);   // bug: read after free
```

Fast and slow pointers find the middle and a cycle (Floyd's algorithm):

```c run
#include <stdio.h>
struct node { int val; struct node *next; };
struct node *cycle_start(struct node *h) {
    struct node *slow = h, *fast = h;
    while (fast && fast->next) {
        slow = slow->next;
        fast = fast->next->next;
        if (slow == fast) {                 // met inside the cycle
            for (slow = h; slow != fast; slow = slow->next) fast = fast->next;
            return slow;
        }
    }
    return NULL;
}
int main(void) {
    struct node n[5];
    for (int i = 0; i < 5; i++) n[i] = (struct node){i, i < 4 ? &n[i + 1] : &n[2]};
    printf("%d\n", cycle_start(n)->val); //> 2
}
```

## Doubly linked list with a sentinel

A sentinel node closes the list into a ring. There are no special cases for "first" and "last".

```c run
#include <stdio.h>
struct link { struct link *prev, *next; };
static void init(struct link *s) { s->prev = s->next = s; }
static void insert_after(struct link *pos, struct link *n) {
    n->prev = pos; n->next = pos->next;
    pos->next->prev = n;
    pos->next = n;
}
static void unlink_node(struct link *n) {
    n->prev->next = n->next;
    n->next->prev = n->prev;
}
int main(void) {
    struct link s, a, b;
    init(&s); insert_after(&s, &a); insert_after(&a, &b);
    unlink_node(&a);
    printf("%d %d\n", s.next == &b, b.prev == &s); //> 1 1
}
```

## Intrusive lists and container_of

Instead of "a node holds the data", the data holds a node. From the address of the field we find the address of the structure by subtracting the offset.

```c run
#include <stdio.h>
#include <stddef.h>
#define container_of(ptr, type, member) \
    ((type *)((char *)(ptr) - offsetof(type, member)))
struct link { struct link *next; };
struct task { int id; struct link by_time; struct link by_prio; };
int main(void) {
    struct task t = {42, {NULL}, {NULL}};
    struct link *l = &t.by_prio;
    struct task *back = container_of(l, struct task, by_prio);
    printf("%d\n", back->id); //> 42
}
```

Advantages: zero extra allocations, an object can be in several lists, removal in O(1) without a search. This is how the Linux kernel works (`list_head`).

## Deep and shallow copying

Assigning a structure copies its fields. If a field is an owning pointer, you end up with two owners of one block.

```c run ub
#include <stdlib.h>
#include <string.h>
struct str { char *s; };
int main(void) {
    struct str a = {malloc(8)};
    strcpy(a.s, "gym");
    struct str b = a;      // the address was copied, not the text
    free(a.s);
    free(b.s);             // second free of the same block
}
```

In C++ this leads to the **rule of five**: if a class owns a resource itself, it needs a destructor and copy and move constructors and assignments. The **rule of zero**: better embed ready-made owners (`vector`, `unique_ptr`) and write nothing.

```cpp run
#include <algorithm>
#include <cstddef>
#include <iostream>
#include <utility>
class Buf {
    std::size_t n_ = 0;
    int *p_ = nullptr;
public:
    explicit Buf(std::size_t n) : n_(n), p_(new int[n]()) {}
    ~Buf() { delete[] p_; }
    Buf(const Buf &o) : n_(o.n_), p_(new int[o.n_]) { std::copy(o.p_, o.p_ + n_, p_); }
    Buf(Buf &&o) noexcept : n_(std::exchange(o.n_, 0)), p_(std::exchange(o.p_, nullptr)) {}
    Buf &operator=(Buf o) noexcept { std::swap(n_, o.n_); std::swap(p_, o.p_); return *this; }
    int &operator[](std::size_t i) { return p_[i]; }
    std::size_t size() const { return n_; }
};
int main() {
    Buf a(3); a[0] = 5;
    Buf b = a; b[0] = 9;
    Buf c = std::move(a);
    std::cout << c[0] << ' ' << b[0] << ' ' << a.size() << '\n'; //> 5 9 0
}
```

Assignment by value (copy-and-swap) replaces both copy and move assignment at once and is safe under self-assignment.

## this

Inside a non-static method `this` is a pointer to the object, a prvalue of type `T *` (`const T *` in a `const` method). You cannot assign to `this`. Calling a method through a null pointer is UB even if the method does not touch fields: the compiler may delete an `if (!this)` check.

## Polymorphism and slicing

A virtual call works only through a pointer or a reference. Passing by value **slices off** the derived part.

```cpp run
#include <iostream>
#include <memory>
#include <vector>
struct Animal { virtual ~Animal() = default; virtual const char *say() const { return "..."; } };
struct Dog : Animal { const char *say() const override { return "woof"; } };
void by_value(Animal a) { std::cout << a.say() << '\n'; }
void by_ref(const Animal &a) { std::cout << a.say() << '\n'; }
int main() {
    Dog d;
    by_value(d); //> ...
    by_ref(d);   //> woof
    std::vector<std::unique_ptr<Animal>> zoo;
    zoo.push_back(std::make_unique<Dog>());
    std::cout << zoo[0]->say() << '\n'; //> woof
}
```

> [ub] An array of `Derived` must not be walked through a `Base *`: `p + 1` moves by `sizeof(Base)`, not `sizeof(Derived)`. The compiler will not warn you.

## Pointers to container elements

| Container | When pointers to elements become invalid |
|---|---|
| `vector`, `string` | on reallocation, on insertion and removal before the element |
| `deque` | pointers survive insertion at the ends, iterators do not |
| `list`, `forward_list` | only when the element itself is removed |
| `map`, `set` | only when the element itself is removed |
| `unordered_map` | pointers survive a rehash, iterators do not |

```cpp run ub
#include <iostream>
#include <vector>
int main() {
    std::vector<int> v{1, 2, 3};
    int *p = &v[0];
    v.resize(1000);          // reallocation
    std::cout << *p << '\n'; // reads freed memory
}
```

## What to put in your notes

- The precedence of `->`, `*`, `++` on four examples.
- What you can do with an incomplete type; the opaque pointer.
- `reverse` step by step with a sketch.
- The sentinel in a doubly linked list: the four insertion assignments in the right order.
- `container_of`: derive the formula.
- The rules of five and zero, copy-and-swap.
- Slicing; why an array of Derived cannot be walked through Base pointers.
- The invalidation table.
