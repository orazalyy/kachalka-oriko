# Dynamic memory in C++

## new does two things

`new T(args)`:

1. calls `operator new(sizeof(T))`, that is, obtains raw memory;
2. calls the constructor of `T` in that memory.

`delete p`:

1. calls the destructor `~T`;
2. calls `operator delete`.

`malloc` does only the first. So `malloc` for a `std::string` gives memory with no object in it, and using it is UB.

```cpp run
#include <iostream>
struct Noisy {
    int id;
    explicit Noisy(int i) : id(i) { std::cout << "ctor " << id << '\n'; }
    ~Noisy() { std::cout << "dtor " << id << '\n'; }
};
int main() {
    Noisy *p = new Noisy(1); //> ctor 1
    std::cout << p->id << '\n'; //> 1
    delete p;                //> dtor 1
}
```

## Forms of initialization

| Form | Value for `int` | For a class |
|---|---|---|
| `new T` | uninitialized | default constructor |
| `new T()` | 0 | value-initialization |
| `new T{}` | 0 | value or list |
| `new T(5)` | 5 | constructor from 5 |
| `new T[n]` | garbage | n default constructors |
| `new T[n]()` | zeros | same |
| `new T[3]{1, 2}` | 1, 2, 0 | |

## new[] and delete[]

An array needs `delete[]`: it calls the destructors of all elements in reverse order. To do so, an implementation usually stores the element count before the array (an array cookie) if the type has a non-trivial destructor.

```cpp run
#include <iostream>
struct N { int id; static inline int next = 1; N() : id(next++) {} ~N() { std::cout << id << ' '; } };
int main() {
    N *a = new N[3];
    delete[] a;
    std::cout << '\n'; //> 3 2 1
}
```

Pairs must not be mixed. Any combination other than the ones in the table below is UB:

| Allocated with | Release with |
|---|---|
| `malloc`, `calloc`, `realloc` | `free` |
| `new` | `delete` |
| `new[]` | `delete[]` |
| `aligned_alloc` | `free` |
| placement new | an explicit destructor, no `delete` |

```cpp run ub
int main() {
    int *a = new int[10];
    delete a;            // should be delete[]
}
```

> [note] `using Row = int[4]; int *p = new Row;` is `new[]` too, so release it with `delete[] p`, even though no brackets are visible in the expression.

## Allocation failures

When out of memory, `new` throws `std::bad_alloc`, so checking for `nullptr` is pointless. A bad array size throws `std::bad_array_new_length`. The variant without exceptions:

```cpp
int *p = new (std::nothrow) int[n];
if (!p) { /* ... */ }
```

If the constructor throws, the memory is released automatically. The object's destructor is **not** called (the object was never created), but the destructors of already built fields and base classes are.

`std::set_new_handler` sets a function that `new` calls before throwing.

## Exceptions and leaks

```cpp
void f() {
    int *p = new int[100];
    g();              // throws, and p leaks
    delete[] p;
}
```

Any `return`, `throw` or call between `new` and `delete` is a potential leak. The solution is RAII: the resource is owned by an object whose destructor releases it. Application code should contain almost no bare `new` and `delete`: containers, `make_unique` and `make_shared` replace them.

## Placement new

It creates an object in memory that already exists. This is how `std::vector`, `std::optional` and pools work.

```cpp run
#include <iostream>
#include <new>
#include <string>
int main() {
    alignas(std::string) unsigned char buf[sizeof(std::string)]; // raw memory
    std::string *s = new (buf) std::string("placed");            // the object
    std::cout << *s << '\n';                                     //> placed
    s->~basic_string();                                          // destructor by hand
}                                                                // no delete needed
```

Requirements: sufficient size, correct alignment, a manual destructor call, no `delete`.

The standard wrappers in C++17/20: `std::construct_at`, `std::destroy_at`, `std::destroy_n`, `std::uninitialized_copy`, `std::uninitialized_move`.

## Separating memory from object lifetime

`std::vector<T>` holds raw memory of capacity `cap` and `size` live objects. The scheme:

```cpp run
#include <iostream>
#include <memory>
#include <new>
#include <string>
int main() {
    using T = std::string;
    std::size_t cap = 4, size = 0;
    T *data = static_cast<T *>(::operator new(cap * sizeof(T)));  // no objects yet
    std::construct_at(data + size++, "a");
    std::construct_at(data + size++, "b");
    std::cout << data[0] << data[1] << '\n'; //> ab
    std::destroy_n(data, size);              // only the live ones
    ::operator delete(data);
}
```

If `alignof(T)` is greater than `__STDCPP_DEFAULT_NEW_ALIGNMENT__` (16), you need the overload `operator new(size, std::align_val_t{alignof(T)})`.

## Lifetime rules

An object's life begins when there is memory of the right size and alignment and initialization is complete; it ends with the destructor call (for trivial types, when the memory is released or reused by another object).

> [cpp] Since C++20 some functions (`malloc`, `memcpy`, `operator new`) **implicitly create** objects of implicit-lifetime types: scalars, arrays, aggregates with a trivial destructor. So `int *p = (int *)malloc(4); *p = 1;` is now formally legal. This does not apply to `std::string`.

`std::launder` is needed when a new object was created in place of an old one, access goes through the old pointer, and the type contains `const` fields or references (before C++20 this concerned all such types). The pointer returned by placement new does not need laundering.

## Overloading operator new

Allocation can be replaced globally or per class: a pool, counting, debugging.

```cpp run
#include <cstdlib>
#include <iostream>
#include <new>
struct Counted {
    static inline int live = 0;
    static void *operator new(std::size_t n) { ++live; if (void *p = std::malloc(n)) return p; throw std::bad_alloc{}; }
    static void operator delete(void *p) noexcept { --live; std::free(p); }
    int x = 0;
};
int main() {
    auto *a = new Counted, *b = new Counted;
    std::cout << Counted::live << '\n'; //> 2
    delete a; delete b;
    std::cout << Counted::live << '\n'; //> 0
}
```

Distinguish the `new` **expression** (cannot be overloaded, calls the constructor) from the `operator new` **function** (hands out memory, can be overloaded).

## Deleting through a base pointer

> [ub] If `Base` has no virtual destructor, `delete` through a `Base *` of a `Derived` object is UB: the `Derived` destructor is not called and the size passed for release is wrong. A class with virtual functions must have a virtual (or protected non-virtual) destructor.

```cpp run
#include <iostream>
struct Base { virtual ~Base() { std::cout << "~Base\n"; } };
struct D : Base { ~D() override { std::cout << "~D\n"; } };
int main() {
    Base *p = new D;
    delete p;
    //> ~D
    //> ~Base
}
```

## delete this, delete nullptr, delete void*

- `delete nullptr` does nothing.
- `delete` on a `void *` is UB: the destructor is unknown.
- `delete` on a pointer to an incomplete type is UB if the type has a non-trivial destructor. The compiler warns. This is how Pimpl breaks when the destructor is defined in the header.
- `delete this` is legal if the object was created with `new` and is not touched afterwards.

## What to put in your notes

- The two actions of `new` and the two actions of `delete`.
- The table of initialization forms.
- The table of allocation and release pairs.
- What happens on an exception in a constructor.
- Placement new: four requirements.
- The vector scheme: raw memory plus live objects.
- The `new` expression versus the `operator new` function.
- When a virtual destructor is needed.
