# Tagged unions and std::variant

## Sum types and tagged unions

A `struct` is a **product type**: it holds all its fields at the same time, so its size is at least the sum of their sizes. A **sum type** holds exactly one value chosen from a fixed set of alternatives, so its payload needs only enough space for the largest alternative.

A bare `union` stores one alternative at a time, but it forgets which one is active. To keep track, pair an `enum` **tag** (discriminant) with a `union` inside a `struct`. This pattern is a **tagged union**.

```mem
0x00 | kind      | VAL_DBL (1) | enum tag (4 bytes)
0x04 | [padding] | ?? ?? ?? ?? | 4 bytes to align union to 8
0x08 | as.d      | 3.5         | active 8-byte union member
```

On x86-64 Linux with GCC, `enum` without fixed underlying type is 4 bytes, and `union { int i; double d; }` has size 8 and alignment 8, making the whole `struct` 16 bytes.

> [c] Reading an inactive `union` member in C17/C23 reinterprets its bytes as the other type; in a tagged union this is still a logic bug unless the tag agrees.

> [cpp] Reading an inactive `union` member in C++20 is undefined behavior, and a `union` with non-trivial members (`std::string`, `std::vector`) has its special member functions deleted unless you write them yourself.

## Keeping the invariant

A tagged union relies on one **invariant**: the active union member always matches the tag. Updating one without the other breaks that invariant silently.

Enforce the invariant by wrapping creation and access in small functions instead of mutating fields directly throughout the codebase.

```c run
#include <stdio.h>
#include <stdlib.h>

enum val_kind { VAL_INT, VAL_DBL };
struct value {
    enum val_kind kind;
    union { int i; double d; } as;
};

struct value make_int(int x)    { return (struct value){VAL_INT, {.i = x}}; }
struct value make_dbl(double x) { return (struct value){VAL_DBL, {.d = x}}; }

int as_int(const struct value *v) {
    if (v->kind != VAL_INT) abort();
    return v->as.i;
}

int main(void) {
    struct value v = make_int(42);
    printf("%d %zu\n", as_int(&v), sizeof(v)); //> 42 16
}
```

Here `make_int` and `make_dbl` are the only places that set `kind` and `as`, and `as_int` checks the tag before reading `v->as.i`.

## Exhaustive switch and -Wswitch

Branching on the tag with `switch` lets the compiler verify that every alternative is handled. With GCC and Clang, `-Wswitch` (enabled by `-Wall`) warns when a `switch` over an `enum` omits an enumerator and has no `default:` label.

Adding `default:` silences `-Wswitch`, so a new enumerator added later can slip through unhandled. Leave out `default:` and handle an impossible corrupted tag after the `switch` with `abort()` or `unreachable()`. Use `-Wswitch-enum` if you want warnings for missing enumerators even when `default:` is present.

In C17, an `enum` size is implementation-defined (4 bytes on x86-64 GCC for normal ranges). In C23 and C++ (since C++11), you can fix a smaller underlying type (`uint8_t`), and you can use standard `unreachable()` in C23 (`<stddef.h>`) and C++23 (`<utility>`).

```c
// C23: fixed underlying type and unreachable()
#include <stddef.h>
#include <stdint.h>

enum kind : uint8_t { K_INT, K_DBL };
struct compact { enum kind tag; union { int i; double d; }; };

int to_int(const struct compact *c) {
    switch (c->tag) {
    case K_INT: return c->i;
    case K_DBL: return (int)c->d;
    }
    unreachable();
}
```

## Expression trees and ownership

Tagged unions are the standard representation for syntax trees, JSON values, and protocol frames. When an alternative owns heap memory—such as a `char *` or child nodes—shallow-copying the struct creates two owners, and overwriting the struct without cleanup leaks memory.

Pair every owning tagged union with a `destroy` function that switches on the tag and releases only the active alternative's resources.

```c run
#include <stdio.h>
#include <stdlib.h>

enum expr_kind { EXPR_NUM, EXPR_ADD };
struct expr {
    enum expr_kind kind;
    union {
        int num;
        struct { struct expr *lhs, *rhs; } add;
    } u;
};

struct expr *num(int x) {
    struct expr *e = malloc(sizeof(*e));
    *e = (struct expr){EXPR_NUM, {.num = x}};
    return e;
}
struct expr *add(struct expr *l, struct expr *r) {
    struct expr *e = malloc(sizeof(*e));
    *e = (struct expr){EXPR_ADD, {.add = {l, r}}};
    return e;
}
int eval(const struct expr *e) {
    switch (e->kind) {
    case EXPR_NUM: return e->u.num;
    case EXPR_ADD: return eval(e->u.add.lhs) + eval(e->u.add.rhs);
    }
    abort();
}
void expr_free(struct expr *e) {
    if (!e) return;
    switch (e->kind) {
    case EXPR_NUM: break;
    case EXPR_ADD: expr_free(e->u.add.lhs); expr_free(e->u.add.rhs); break;
    }
    free(e);
}
int main(void) {
    struct expr *t = add(num(2), add(num(3), num(4)));
    printf("%d\n", eval(t)); //> 9
    expr_free(t);
}
```

Notice that `eval` and `expr_free` have no `default:` branch. Adding `EXPR_MUL` later triggers an immediate compiler warning at every place that inspects `expr_kind`.

## std::variant in C++

In C++, managing non-trivial types inside a raw `union` requires placement `new`, explicit destructor calls, and careful exception handling. Since C++17, `<variant>` provides `std::variant<Ts...>`: a stack-allocated, type-safe tagged union that tracks the active index and runs constructors and destructors automatically.

- Default construction initializes the **first** alternative in `Ts...`.
- `v.index()` returns the 0-based `std::size_t` index of the active type.
- `std::holds_alternative<T>(v)` checks whether `T` is currently active.
- `std::get<T>(v)` (or `std::get<I>(v)`) returns a reference or throws `std::bad_variant_access`.
- `std::get_if<T>(&v)` takes a pointer and returns `T *` or `nullptr` without throwing.

```cpp run
#include <iostream>
#include <string>
#include <variant>

int main() {
    std::variant<int, std::string> v = "hi";
    std::cout << v.index() << ' ' << std::holds_alternative<std::string>(v) << '\n'; //> 1 1
    if (auto *p = std::get_if<std::string>(&v)) {
        std::cout << *p << '\n'; //> hi
    }
    try {
        std::cout << std::get<int>(v) << '\n';
    } catch (const std::bad_variant_access &) {
        std::cout << "wrong type\n"; //> wrong type
    }
}
```

> [note] Type-based access (`get<T>`, `holds_alternative<T>`) fails to compile if `T` appears more than once in the template list. Use index-based access (`std::in_place_index<I>`, `std::get<I>`) when duplicate types are needed.

> [cpp] In pre-C++20 implementations (before narrowing pointer-to-`bool` conversions were excluded from `std::variant` initialization), `std::variant<bool, std::string> v = "hi";` converted `"hi"` to `bool` instead of `std::string`. Modern C++20 libraries select `std::string`, though constructing explicitly with `std::in_place_type<std::string>` or `"hi"s` remains clearer when multiple alternatives might match.

## std::visit and overloaded lambdas

A chain of `if (std::holds_alternative<...>...)` checks misses compile-time exhaustiveness. `std::visit(visitor, v)` calls `visitor` with the active alternative and requires `visitor` to be callable for **every** alternative in `v`. If you add a type to the `std::variant` and forget to handle it, the code refuses to compile.

Combine several lambdas into one visitor using the `overloaded` pattern: inherit `operator()` from each lambda and bring them into scope with `using Ts::operator()...;`.

```cpp run
#include <iostream>
#include <string>
#include <variant>

template<class... Ts> struct overloaded : Ts... { using Ts::operator()...; };
template<class... Ts> overloaded(Ts...) -> overloaded<Ts...>;

int main() {
    auto show = overloaded{
        [](int x)                { std::cout << "int:" << x << '\n'; },
        [](double x)             { std::cout << "dbl:" << x << '\n'; },
        [](const std::string &s) { std::cout << "str:" << s << '\n'; }
    };
    std::variant<int, double, std::string> v = 2.5;
    std::visit(show, v); //> dbl:2.5
    v = "ok";
    std::visit(show, v); //> str:ok
}
```

`std::visit` also accepts multiple variants (`std::visit(fn, v1, v2)`), dispatching on the pair of active types. This is useful for binary operations or state-event tables, though the number of generated instantiations is the product of their alternative counts.

## std::monostate and valueless_by_exception

If the first alternative of `std::variant` is not default-constructible, the variant itself cannot be default-constructed. Place `std::monostate` (an empty unit type from `<variant>`) first to represent an "empty" initial state.

Unlike a heap-backed container, `std::variant` has no backup buffer. Standard library implementations can avoid destroying the old value first if the new type is nothrow-move-constructible (by constructing a temporary first and moving it in). However, when `emplace` or a type-changing assignment constructs a type that cannot be nothrow-moved into place—for example, a non-movable type or one whose move constructor can throw—it must destroy the old value first. If constructing the new value then throws an exception, the old value is already gone and the new one was never formed. The variant becomes **valueless**: `v.valueless_by_exception()` returns `true` and `v.index()` equals `std::variant_npos`.

```cpp run
#include <iostream>
#include <stdexcept>
#include <variant>

struct Boom {
    explicit Boom(int) { throw std::runtime_error("fail"); }
    Boom(Boom &&) = delete;
};

int main() {
    std::variant<std::monostate, Boom> v;
    std::cout << std::holds_alternative<std::monostate>(v) << '\n'; //> 1
    try {
        v.emplace<Boom>(1);
    } catch (const std::runtime_error &) {}
    std::cout << v.valueless_by_exception() << ' '
              << (v.index() == std::variant_npos) << '\n'; //> 1 1
}
```

> [note] Calling `std::get` or `std::visit` on a valueless variant throws `std::bad_variant_access`. Always assign or `emplace` a valid alternative if you recover from a throwing construction.

## std::optional and std::expected

Two standard vocabulary types specialize the tagged-union idea for common cases:

- `std::optional<T>` (`<optional>`, C++17): holds either a `T` or `std::nullopt`. Unlike `std::variant<std::monostate, T>`, it is never valueless-by-exception and offers `has_value()`, `value()` (throws `std::bad_optional_access`), and `value_or(fallback)`.
- `std::expected<T, E>` (`<expected>`, C++23): holds either a value `T` or an error `E` (constructed via `std::unexpected(e)`). It works even when `T` and `E` are the same type and supports monadic chaining (`and_then`, `transform`, `or_else`).

```cpp run
#include <iostream>
#include <optional>
#include <string>

std::optional<int> parse_pos(const std::string &s) {
    if (s.empty() || s[0] < '0' || s[0] > '9') return std::nullopt;
    return std::stoi(s);
}

int main() {
    auto a = parse_pos("42");
    auto b = parse_pos("abc");
    std::cout << a.value_or(-1) << ' ' << b.value_or(-1) << '\n'; //> 42 -1
    if (a) std::cout << *a << '\n'; //> 42
}
```

> [ub] Dereferencing an empty `std::optional` with `*opt` or `opt->` is undefined behavior; check `if (opt)` or use `value()` / `value_or()`.

With `-std=gnu++23`, `std::expected` replaces sentinel error codes and out-parameters cleanly:

```cpp
// C++23 (<expected>)
#include <expected>
#include <string>

enum class parse_err { empty, non_digit };

std::expected<int, parse_err> parse_id(const std::string &s) {
    if (s.empty()) return std::unexpected(parse_err::empty);
    if (s[0] < '0' || s[0] > '9') return std::unexpected(parse_err::non_digit);
    return std::stoi(s);
}
```

## Recursive variants in C++

Just as a C `struct` cannot contain itself by value, a `std::variant` cannot hold an incomplete type directly.

```cpp bad
#include <variant>
struct Expr {
    std::variant<int, Expr> node; // error: Expr is incomplete here
};
```

Break the size cycle with indirection: forward-declare `Expr`, store `std::unique_ptr<Expr>` (whose size is always one pointer) inside a branch struct, and then define `Expr`.

```cpp run
#include <iostream>
#include <memory>
#include <variant>

struct Expr;
struct Add { std::unique_ptr<Expr> lhs, rhs; };
struct Expr { std::variant<int, Add> node; };

template<class... Ts> struct overloaded : Ts... { using Ts::operator()...; };
template<class... Ts> overloaded(Ts...) -> overloaded<Ts...>;

int eval(const Expr &e) {
    return std::visit(overloaded{
        [](int x)        { return x; },
        [](const Add &a) { return eval(*a.lhs) + eval(*a.rhs); }
    }, e.node);
}

int main() {
    auto num = [](int x) { return std::make_unique<Expr>(Expr{x}); };
    Expr tree{Add{num(2), std::make_unique<Expr>(Expr{Add{num(3), num(4)}})}};
    std::cout << eval(tree) << '\n'; //> 9
}
```

Because `Add` owns `std::unique_ptr<Expr>`, `Expr` is move-only unless you write a deep-copy constructor or switch to `std::shared_ptr`.

## Cost, layout, and design trade-offs

On x86-64 Linux with GCC (libstdc++), `std::variant` places its index **after** the union storage and uses the smallest unsigned integer that fits the number of alternatives (`uint8_t` up to 254 alternatives). `std::optional<int>` stores the 4-byte `int`, a 1-byte flag, and 3 bytes of tail padding (8 bytes total).

```mem
0x00 | storage   | 8 bytes     | std::variant<int, double> payload
0x08 | _M_index  | 0 or 1      | 1-byte active index (libstdc++)
0x09 | [padding] | 7 bytes     | tail padding to align to 8 -> 16 bytes
```

| Mechanism | Size (x86-64 GCC) | Dispatch cost | Extensibility |
|---|---|---|---|
| C `enum` + `union` | `sizeof(tag) + pad + max(alts)` | `switch` jump table, easily inlined | Closed set of types; easy new ops |
| `std::variant` | `max(alts) + 1` byte index + pad | Static fn-ptr table in `std::visit` | Closed set of types; type-safe |
| `std::optional<T>` | `sizeof(T) + 1` byte + pad | Direct branch on `bool` flag | Single `T` or empty |
| Base class with virtual functions + `unique_ptr` | 8-byte ptr + heap alloc + vptr | Indirect call through vtable + cache miss | Open set of types; hard new ops |

Tagged unions and `std::variant` favor a **closed** set of types with frequent new operations (compilers, AST passes, messages). A base class with virtual functions favors an **open** set of types where callers do not know all subclasses ahead of time.

## What to put in your notes

- Why a bare `union` needs an `enum` tag, and how constructor/accessor functions protect the invariant.
- Why C and C++ differ on reading an inactive `union` member.
- How `-Wswitch` catches missing enum cases only when `default:` is omitted, versus `-Wswitch-enum`.
- Why a tagged union owning heap resources needs a tag-switching `destroy` function.
- `std::variant` basics: default construction of alternative 0, `holds_alternative`, `get` vs `get_if`, and `std::visit` with `overloaded`.
- What `std::monostate` solves and how `valueless_by_exception` happens.
- When to choose `std::optional`, `std::expected` (C++23), `std::variant`, or a base class with virtual functions, and why recursive variants need `std::unique_ptr`.
