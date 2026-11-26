# Smart pointers

## RAII

A resource is acquired in a constructor and released in a destructor. Destructors of local objects run on any exit from the block: `return`, `break`, an exception. A smart pointer applies this to memory.

| Type | Ownership | Size | Copyable |
|---|---|---|---|
| `unique_ptr<T>` | exclusive | 8 | no, move only |
| `shared_ptr<T>` | shared, counted | 16 | yes |
| `weak_ptr<T>` | observes a shared | 16 | yes |
| `T *`, `T &` | does not own | 8 | yes |

## unique_ptr

```cpp run
#include <iostream>
#include <memory>
struct Res { int id; ~Res() { std::cout << "free " << id << '\n'; } };
std::unique_ptr<Res> make(int id) { return std::make_unique<Res>(id); }
int main() {
    auto a = make(1);
    auto b = std::move(a);                         // ownership moved
    std::cout << (a == nullptr) << b->id << '\n';  //> 11
    b.reset(new Res{2});                           //> free 1
    Res *raw = b.release();                        // no longer owns it
    std::cout << (b == nullptr) << '\n';           //> 1
    delete raw;                                    //> free 2
}
```

| Operation | What it does |
|---|---|
| `get()` | a raw pointer, ownership stays |
| `release()` | hands over the pointer, becomes empty, **does not delete** |
| `reset(p)` | deletes the old one, takes `p` |
| `swap` | swaps |
| `*u`, `u->x`, `if (u)` | as with a pointer |

A common mistake is to call `release()` and throw the result away. That is a leak.

With arrays: `std::unique_ptr<int[]>` calls `delete[]` and has `operator[]` instead of `*` and `->`. Usually `std::vector` is better.

Conversion: `unique_ptr<Derived>` → `unique_ptr<Base>` works if `Base` has a virtual destructor.

## Custom deleters

```cpp run
#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <memory>
struct Free { void operator()(void *p) const { std::free(p); } };
int main() {
    std::unique_ptr<char, Free> s(static_cast<char *>(std::malloc(16)));
    std::unique_ptr<FILE, int (*)(FILE *)> f(std::tmpfile(), &std::fclose);
    std::cout << sizeof s << ' ' << sizeof f << '\n'; //> 8 16
}
```

The deleter is part of the type. An empty class takes no space (empty base optimization), a function pointer adds 8 bytes. The deleter is called only if the pointer is not null.

## make_unique and make_shared

Why they are better than `new`:

- the type is written once, with no bare `new`;
- no leak on an exception in a neighbouring argument (before C++17 the order could interleave);
- `make_shared` does one allocation instead of two.

Downsides of `make_shared`: the object's memory is not released while any `weak_ptr` is alive (the block is shared); no custom deleter; does not work with private constructors.

## shared_ptr

```mem
sp1 | ptr, ctrl | -> object, -> block | shared_ptr
sp2 | ptr, ctrl | -> object, -> block | shared_ptr
block | strong = 2 | weak = 1 | deleter, allocator
object | T | data | lives while strong > 0
```

The control block lives while there is at least one `shared_ptr` or `weak_ptr`.

```cpp run
#include <iostream>
#include <memory>
int main() {
    auto a = std::make_shared<int>(5);
    std::cout << a.use_count() << '\n';   //> 1
    {
        auto b = a;
        *b = 6;
        std::cout << a.use_count() << '\n'; //> 2
    }
    std::cout << a.use_count() << ' ' << *a << '\n'; //> 1 6
}
```

> [ub] Do not create two independent `shared_ptr` from one raw pointer: there will be two control blocks and a double delete.

```cpp run ub
#include <memory>
int main() {
    int *p = new int(1);
    std::shared_ptr<int> a(p);
    std::shared_ptr<int> b(p);   // a second counter for the same object
}
```

The deleter of `shared_ptr` is not part of its type; it is stored in the block. So a `shared_ptr<Base>` from `make_shared<Derived>` deletes correctly even without a virtual destructor. `shared_ptr<void>` works too.

### Threads

The counters are atomic: copying and destroying **different** `shared_ptr` to one object from different threads is fine. Modifying **one and the same** `shared_ptr` instance from different threads is not, without `std::atomic<std::shared_ptr<T>>`. The object `T` itself is not protected at all.

### Cost

Copying is an atomic increment, tens of cycles under contention. Pass `const T &` or `T *` to functions that do not need ownership.

### Aliasing constructor

`std::shared_ptr<int> f(owner, &owner->field)` points to a field but keeps the whole object alive.

```cpp run
#include <iostream>
#include <memory>
struct S { int a = 1, b = 2; ~S() { std::cout << "~S\n"; } };
int main() {
    std::shared_ptr<int> f;
    {
        auto s = std::make_shared<S>();
        f = std::shared_ptr<int>(s, &s->b);
    }
    std::cout << *f << '\n'; //> 2
    f.reset();               //> ~S
}
```

## weak_ptr and cycles

Two objects with `shared_ptr` to each other are never released: the counters never reach zero. The back reference is made weak.

```cpp run
#include <iostream>
#include <memory>
struct Node {
    std::shared_ptr<Node> next;
    std::weak_ptr<Node> prev;          // with shared_ptr this would leak
    ~Node() { std::cout << "~Node\n"; }
};
int main() {
    auto a = std::make_shared<Node>(), b = std::make_shared<Node>();
    a->next = b;
    b->prev = a;
    std::cout << a.use_count() << ' ' << b.use_count() << '\n'; //> 1 2
    if (auto p = b->prev.lock()) std::cout << (p == a) << '\n'; //> 1
    std::weak_ptr<Node> w = a;
    a.reset();                 //> ~Node
    std::cout << w.expired() << '\n'; //> 1
    b.reset();                 //> ~Node
}
```

`lock()` atomically returns a `shared_ptr` or an empty one. Checking `expired()` and then calling `lock()` is a race in multithreaded code: the object may die in between. Check the result of `lock()`.

Uses: back references, caches, observers.

## enable_shared_from_this

To get a `shared_ptr` to yourself from a method, inherit from `std::enable_shared_from_this<T>` and call `shared_from_this()`. `std::shared_ptr<T>(this)` would create a second block. If the object is not yet owned by a `shared_ptr` (for example, in the constructor), since C++17 `std::bad_weak_ptr` is thrown.

## Ownership in signatures

| Parameter | Meaning |
|---|---|
| `unique_ptr<T>` by value | I take ownership |
| `unique_ptr<T> &` | I may replace the object |
| `const unique_ptr<T> &` | almost never, use `T *` |
| `shared_ptr<T>` by value | I become a co-owner |
| `const shared_ptr<T> &` | I may become a co-owner |
| `T &`, `const T &` | I just use it |
| `T *` | I just use it, it may be absent |

A factory returns `unique_ptr`. It implicitly converts to `shared_ptr`, but not the other way.

## Recursive destruction

A list built from `unique_ptr<Node> next` calls destructors nested on deletion, and a million nodes overflow the stack. The cure is a loop in the destructor:

```cpp
~List() { while (head) head = std::move(head->next); }
```

`head = std::move(head->next)` is safe: `unique_ptr::operator=` first does `release()` on the source, then `reset()` on the destination.

## How to write your own unique_ptr

You need: no copying, moves marked `noexcept`, a destructor, `reset` with the right order (first store the new pointer, then delete the old one, so that a destructor that accesses the pointer again does not see a dead address), `release`, `explicit operator bool`. Self-move must not break the object.

## What to put in your notes

- RAII and the table of four kinds of ownership.
- `get`, `release`, `reset`: the difference.
- The deleter: when it is part of the type and the size.
- A sketch of the control block; when the object dies and when the block dies.
- Why two `shared_ptr` from one raw pointer are a disaster.
- A cycle and `weak_ptr`, why `lock` and not `expired`.
- What is thread-safe in `shared_ptr`.
- The signature table.
