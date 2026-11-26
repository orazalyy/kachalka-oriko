# Structures in C++: aggregates, trivial and standard-layout types

## struct vs class

In C++, `struct` and `class` define the same kind of type. Both can hold methods, constructors, destructors, virtual functions, templates, and base classes. The only language difference is default access: `public` for `struct` (both members and base classes) and `private` for `class`.

```cpp
struct S { int x; };          // x is public; struct D : S {} inherits publicly
class  C { int x; };          // x is private; class  D : C {} inherits privately
```

An empty class or struct in C++ has `sizeof == 1` so two distinct objects always have distinct addresses.

> [c] C has no `class` keyword, no member functions, and no inheritance. In C, `struct point` requires the `struct` tag unless `typedef`'d; in C++, `point` is a type name automatically. Standard C17 and C23 forbid empty structs (GCC allows them as an extension with `sizeof == 0`).

## Aggregates and aggregate initialization

A C++20 **aggregate** is an array or a class type with:

- no user-declared or inherited constructors (even `= default` or `= delete` disqualifies it in C++20),
- no `private` or `protected` direct non-static data members,
- no virtual functions,
- no virtual, `private`, or `protected` base classes (`public` non-virtual bases are allowed).

Aggregates can have `static` members, non-virtual methods, default member initializers, and a non-virtual destructor. You initialize them member-by-member with braces `{...}`, or in C++20 with parentheses `(...)` (which do not perform brace elision or narrowing checks). **Brace elision** omits inner braces for nested subaggregates and public bases.

C++20 also adds **designated initializers** (`.field = value`). Any omitted member uses its default member initializer if it has one, or is value-initialized (zero for scalars).

```cpp run
#include <iostream>
#include <type_traits>

struct Vec { int x = 1; int y = 2; };
struct Box { Vec min, max; };
struct NonAgg { int x = 1; NonAgg() = default; }; // user-declared ctor

int main() {
    Vec a{.y = 9};                 // x gets default member initializer 1
    Box b{10, 20, 30, 40};         // brace elision for nested aggregates
    std::cout << a.x << ' ' << a.y << '\n';        //> 1 9
    std::cout << b.max.x << ' ' << b.max.y << '\n'; //> 30 40
    std::cout << std::is_aggregate_v<Vec> << ' '
              << std::is_aggregate_v<NonAgg> << '\n'; //> 1 0
}
```

> [c] C++20 designated initializers are stricter than C17/C23: fields must appear in declaration order, you cannot mix designated and positional arguments, array designators (`{[0] = 1}`) are invalid, and nested designators (`.min.x = 1`) must be written `.min = {.x = 1}`. Standard C17 also forbids empty `{}` initializers; C23 adds `{}` for zero-initialization.

Default member initializers (`int x = 1;`) exist only in C++. In C23, `constexpr` objects and `{}` are supported, while default values still belong at the initialization site rather than in the struct definition:

```c
// C23 (plain block: not compiled under -std=gnu17)
struct vec { int x, y; };
constexpr struct vec origin = {};
struct vec flipped = {.y = 5, .x = 2}; // out-of-order is valid in C17/C23
```

## Trivial, trivially copyable and standard-layout types

C++ splits C-like behavior into three independent traits in `<type_traits>`:

| Trait | Requirements | Guarantees |
|---|---|---|
| `std::is_trivially_copyable_v<T>` | No non-trivial copy/move ops; trivial non-deleted destructor | Safe to copy bytes with `std::memcpy` or `std::bit_cast` |
| `std::is_trivial_v<T>` | Trivially copyable plus a trivial default constructor | Default construction does no work (members stay indeterminate unless the object is static) |
| `std::is_standard_layout_v<T>` | Uniform access on all non-static members; no virtuals; at most one class in hierarchy has data members; no base of same type as first member | C-compatible field order; `offsetof` works; pointer interconvertible with first member; common initial sequence in unions |

`std::is_pod` (trivial and standard-layout) was deprecated in C++20 because you usually need only one of the three guarantees. Notice that adding a default member initializer makes the default constructor non-trivial (`is_trivial_v` becomes `false`), while `is_trivially_copyable_v` and `is_standard_layout_v` stay `true`.

```cpp run
#include <iostream>
#include <type_traits>

struct Plain { int a; double b; };
struct WithDmi { int a = 5; double b; };
struct SplitAccess { public: int a; private: int b = 0; };
struct Poly { virtual void f() {} };

template <class T>
void show(const char *name) {
    std::cout << name << ": "
              << std::is_trivial_v<T> << ' '
              << std::is_trivially_copyable_v<T> << ' '
              << std::is_standard_layout_v<T> << '\n';
}

int main() {
    show<Plain>("Plain");             //> Plain: 1 1 1
    show<WithDmi>("WithDmi");         //> WithDmi: 0 1 1
    show<SplitAccess>("SplitAccess"); //> SplitAccess: 0 1 0
    show<Poly>("Poly");               //> Poly: 0 0 0
}
```

## Empty base optimization and `[[no_unique_address]]`

Because an empty type has `sizeof == 1`, storing it as a normal member wastes 1 byte plus alignment padding. **Empty base optimization (EBO)** lets a compiler assign zero bytes to an empty base class, unless another subobject of the same empty type sits at offset 0.

C++20 adds `[[no_unique_address]]` for non-static data members. It brings EBO to composition without inheritance, works even when the empty type is `final`, and on GCC x86-64 can also place subsequent members inside a non-empty member's tail padding. Two `[[no_unique_address]]` members of the same empty type still need distinct addresses, so together they occupy 2 bytes.

```mem
0x00 | Tag t | 1 byte  | Member: 1 byte + 3 pad
0x04 | int x | 4 bytes | Member total: 8 bytes
0x00 | t / x | 4 bytes | NoUnique: t overlaps x, total 4 bytes
```

```cpp run
#include <iostream>
#include <type_traits>

struct Tag {};
struct Member { Tag t; int x; };
struct Ebo : Tag { int x; };
struct NoUnique { [[no_unique_address]] Tag t; int x; };
struct TwoTags { [[no_unique_address]] Tag a, b; };

int main() {
    std::cout << sizeof(Tag) << ' ' << std::is_empty_v<Tag> << '\n';  //> 1 1
    std::cout << sizeof(Member) << ' ' << sizeof(Ebo) << '\n';       //> 8 4
    std::cout << sizeof(NoUnique) << ' ' << sizeof(TwoTags) << '\n'; //> 4 2
}
```

## Inheritance layout and vptr

Under single non-virtual inheritance on x86-64 Linux (Itanium C++ ABI), the base subobject comes first, followed by derived members. If the base is non-POD (for example, has private fields or a user-declared constructor), the ABI may pack derived members into the base's tail padding; if the base is C-like, tail padding is preserved so `memcpy` onto a `Base *` cannot overwrite derived fields.

When a class has at least one `virtual` function, GCC places an 8-byte `vptr` (pointing to the vtable) at offset 0. If `Base` has no virtual functions and `Derived` introduces one, `Derived` puts the `vptr` at offset 0 and shifts the `Base` subobject to offset 8. Converting `Derived *` to `Base *` then adjusts the pointer by `+8`.

```mem
0x00 | vptr  | -> PolyNew vtable | 8 bytes added at offset 0
0x08 | int a | Base subobject    | shifted from 0x00 to 0x08
0x0c | int b | Derived member    | total 16 bytes
```

```cpp run
#include <iostream>

struct Base { int a; };
struct Derived : Base { int b; };
struct PolyBase { virtual void f() {} int a; };
struct PolyNew : Base { virtual void f() {} int b; };

int main() {
    Derived d{1, 2};
    auto off_b = reinterpret_cast<char *>(&d.b) - reinterpret_cast<char *>(&d);
    std::cout << sizeof(Derived) << ' ' << off_b << '\n';            //> 8 4
    std::cout << sizeof(PolyBase) << ' ' << sizeof(PolyNew) << '\n'; //> 16 16
    PolyNew p{};
    Base *bp = &p;
    std::cout << (reinterpret_cast<char *>(bp) - reinterpret_cast<char *>(&p)) << '\n'; //> 8
}
```

> [ub] A polymorphic class is neither standard-layout nor trivially copyable. Never `memcpy`, `memset`, or `std::bit_cast` an object with a `vptr`.

## Structured bindings

`auto [a, b] = expr;` unpacks three kinds of objects: arrays, class types whose non-static data members are all public and live in one class (or one unambiguous public base), and custom tuple-like types.

By default, `auto [a, b] = s;` copies `s` into a hidden variable `e` and binds `a` and `b` to `e`'s fields. Adding `&` or `const &` (`auto &[a, b] = s;`) binds `e` as a reference to `s`, so writes through `a` mutate `s`. To support private fields or computed values, specialize `std::tuple_size` and `std::tuple_element`, and provide a `get<I>` member or free function found by ADL.

```cpp run
#include <cstddef>
#include <iostream>
#include <tuple>
#include <type_traits>

struct Pair { int x, y; };

class Secret {
    int id_ = 7;
    double score_ = 9.5;
public:
    template <std::size_t I> auto get() const {
        if constexpr (I == 0) return id_;
        else return score_;
    }
};

namespace std {
template <> struct tuple_size<Secret> : integral_constant<size_t, 2> {};
template <> struct tuple_element<0, Secret> { using type = int; };
template <> struct tuple_element<1, Secret> { using type = double; };
}

int main() {
    Pair p{1, 2};
    auto [cx, cy] = p;   // copies p into a hidden object
    cx = 99;
    std::cout << p.x << ' ' << cx << '\n'; //> 1 99
    auto &[rx, ry] = p;  // binds to p itself
    rx = 42;
    std::cout << p.x << ' ' << rx << '\n'; //> 42 42
    Secret s;
    auto [id, sc] = s;
    std::cout << id << ' ' << sc << '\n';  //> 7 9.5
}
```

## `std::bit_cast` and `constexpr` structs

In C++20, `std::bit_cast<To>(from)` in `<bit>` reinterprets the bytes of `from` as a `To`. Both types must be trivially copyable and have the exact same `sizeof`. Unlike `std::memcpy`, `std::bit_cast` returns a value and works in `constexpr` contexts as long as no indeterminate padding bits or pointers are read.

A struct can be evaluated at compile time as a `constexpr` literal type if all its data members are literal types, its destructor is trivial or `constexpr`, and it is either an aggregate or has a `constexpr` constructor. Since C++20, even `constexpr` structs with virtual functions can run during constant evaluation.

> [ub] Reading an inactive member of a `union` to reinterpret bits is allowed in C17/C23, but is undefined behavior in C++. Always use `std::bit_cast` or `std::memcpy` in C++.

```cpp run
#include <bit>
#include <cstdint>
#include <iostream>

struct Header { std::uint16_t tag, len; };

constexpr std::uint32_t pack_header(Header h) {
    return std::bit_cast<std::uint32_t>(h);
}

int main() {
    constexpr Header h{0x1234, 0xABCD};
    constexpr std::uint32_t raw = pack_header(h);
    // little-endian x86-64: tag in low 16 bits, len in high 16 bits
    std::cout << std::hex << raw << '\n'; //> abcd1234
}
```

## Implicit-lifetime types

In C, allocating raw storage with `malloc` and filling it with `memcpy` sets the struct's effective type immediately. In C++17, raw bytes had no C++ object until placement `new` ran. C++20 resolves this for **implicit-lifetime types**: scalars, arrays, aggregates whose destructor is not user-provided, and classes with at least one trivial eligible constructor and a trivial, non-deleted destructor.

Operations such as `std::malloc`, `operator new`, `std::memcpy` and `std::memmove` implicitly create and begin the lifetime of implicit-lifetime objects inside raw memory. (`std::bit_cast` creates a new value; it does not create objects in existing storage.) For types with a user-provided constructor or virtual functions, placement `new` is still mandatory.

```cpp run
#include <cstdlib>
#include <cstring>
#include <iostream>

struct Packet { int id; double val; };

int main() {
    void *raw = std::malloc(sizeof(Packet));
    if (!raw) return 1;
    Packet src{7, 3.5};
    auto *p = static_cast<Packet *>(std::memcpy(raw, &src, sizeof(Packet)));
    std::cout << p->id << ' ' << p->val << '\n'; //> 7 3.5
    std::free(raw);
}
```

## Aggregate CTAD and `std::pair` / `std::tuple` layout

C++20 extends **class template argument deduction (CTAD)** to aggregates. You can construct a templated aggregate from `{...}` without writing a deduction guide, including brace elision for nested arrays or subaggregates.

For library pairs and tuples:

- `std::pair<T1, T2>` stores `first` followed by `second` as direct public members. Normal alignment and padding apply, and EBO is not used for members, so `sizeof(std::pair<Empty, int>) == 8` on x86-64.
- `std::tuple<Ts...>` has an **unspecified** layout in the standard. Do not rely on member order or `memcpy` across compilers. On GCC's libstdc++, `std::tuple` stores elements via recursive inheritance in reverse order and uses EBO on empty types, so `sizeof(std::tuple<Empty, int>) == 4`.

```cpp run
#include <iostream>
#include <tuple>
#include <utility>

template <class A, class B>
struct Box { A first; B second; };

struct Empty {};

int main() {
    Box b{42, 3.25}; // C++20 CTAD deduces Box<int, double>
    std::cout << b.first << ' ' << b.second << '\n'; //> 42 3.25
    std::cout << sizeof(std::pair<Empty, int>) << ' '
              << sizeof(std::tuple<Empty, int>) << '\n'; //> 8 4
}
```

## What to put in your notes

- `struct` vs `class`: only default access differs; empty structs have `sizeof == 1` in C++ and are invalid in standard C17/C23.
- C++20 aggregates: no user-declared ctors (even `= default`), no private/protected fields, no virtuals; designated initializers must follow declaration order.
- The three traits (`is_trivially_copyable`, `is_trivial`, `is_standard_layout`), what each guarantees, and why a default member initializer breaks `is_trivial` but not `is_trivially_copyable` or `is_standard_layout`.
- EBO vs `[[no_unique_address]]` and why two `[[no_unique_address]]` members of the same empty type take 2 bytes.
- Where the 8-byte `vptr` sits at offset 0 and how it shifts a non-polymorphic base.
- Structured bindings by value vs reference, plus `tuple_size`, `tuple_element`, and `get<I>`.
- `std::bit_cast`, `constexpr` structs, and implicit-lifetime types with `malloc` + `memcpy`.
- `std::pair` (direct members, no EBO) vs `std::tuple` (unspecified layout, EBO on libstdc++).
