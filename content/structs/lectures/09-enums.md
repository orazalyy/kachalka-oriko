# Enumerations

An enumeration defines a set of named integer constants (enumerators) and a distinct type that represents them. Despite the shared `enum` keyword, C17, C23, and C++20 give enumerations different constant types, value ranges, and conversion rules.

## Enumerators and compatible types

In C17, every enumerator constant has type **`int`**, regardless of the type chosen for the `enum` variable itself, and its value must fit in `int`. By contrast, the `enum` type itself is compatible with an implementation-defined integer type capable of holding all enumerators.

On x86-64 Linux with GCC (default flags, without `-fshort-enums`):
- If all enumerators are non-negative and fit in `unsigned int`, the compatible type is `unsigned int` (4 bytes).
- If any enumerator is negative and all fit in `int`, the compatible type is `int` (4 bytes).

```c run
#include <stdio.h>
enum pos { P_ZERO, P_ONE };
enum neg { N_NEG = -1, N_ONE = 1 };
int main(void) {
    enum pos a = (enum pos)-1, one = P_ONE;
    enum neg b = -1, n_one = N_ONE;
    printf("%zu %d %d\n", sizeof(a), a > one, b > n_one); //> 4 1 0
}
```

Because `enum pos` has no negative enumerators, GCC makes it compatible with `unsigned int`. Assigning `-1` wraps to `UINT_MAX`, which compares greater than `P_ONE`.

> [c] In C23 without `: type`, enumerator values are no longer limited to `int`: values that fit in `int` keep type `int`, while larger values select a wider integer type, and once `}` is reached all enumerators take the enumerated type if any value exceeded `int`.

> [cpp] In C++, once the closing `}` is reached, every enumerator has the enumeration type itself (`sizeof(P_ZERO) == sizeof(pos)`), not `int`. Unscoped enumerators still promote to `int` or the underlying type in expressions.

## Underlying type and forward declarations

Both C++ (since C++11) and C23 allow fixing the **underlying type** with `: type`. Fixing the underlying type controls `sizeof` and struct layout, removes implementation-defined signedness, and enables forward declarations.

```mem
0x1000 | e_default | 01 00 00 00 | enum Color (4 bytes, unsigned int on GCC)
0x1004 | e_fixed   | 01          | enum Color : uint8_t (1 byte)
```

In C23, the underlying type can be any standard or extended integer type, `bool` included, but not `_BitInt(N)`, and enumerators take the `enum` type once the definition completes:

```c
#include <stdint.h>
enum packet_kind : uint8_t;
enum packet_kind : uint8_t { PKT_DATA = 1, PKT_ACK = 2 };
```

In C++20, `enum class` defaults to `int`, and any `enum` with a known underlying type can be forward-declared:

```cpp run
#include <cstdint>
#include <iostream>
enum class Code : std::uint8_t;
enum Mode : std::uint16_t;
void describe(Code c, Mode m);
enum class Code : std::uint8_t { OK = 0, ERR = 1 };
enum Mode : std::uint16_t { READ = 1, WRITE = 2 };
void describe(Code c, Mode m) {
    std::cout << sizeof(c) << ' ' << sizeof(m) << ' ' << static_cast<int>(c) << ' ' << m << '\n'; //> 1 2 0 2
}
int main() { describe(Code::OK, WRITE); }
```

| Feature | C17 | C23 | C++20 unscoped | C++20 `enum class` |
|---|---|---|---|---|
| Fixed underlying type (`: T`) | No | Yes | Yes | Yes (default `int`) |
| Forward declaration without `: T` | Non-standard | No | No | Yes (uses `int`) |
| Forward declaration with `: T` | No | Yes | Yes | Yes |
| Enumerator type after `}` | `int` | `int` or `enum` | `enum` | `enum` |

In C17, `enum tag;` is a constraint violation in standard C (GCC accepts an incomplete enum declaration as a GNU extension, though defining a variable of that type still fails because its size is unknown). In C++20, `enum Mode;` without `: type` is ill-formed.

## Values out of range

Assigning or casting an integer that is not a listed enumerator behaves differently across the two languages.

In C17 and C23, an `enum` variable can hold any value representable by its compatible or underlying integer type. Storing `(enum color)99` is valid and well-defined.

In C++, the rule depends on whether the underlying type is fixed:
- With a fixed underlying type (`enum class`, or `enum E : T`), every value of `T` is valid.
- For an unscoped `enum` without a fixed underlying type, the valid range is only the smallest bit-field capable of holding all enumerators: `[0, 2^k - 1]` if all enumerators are non-negative, or `[-2^(k-1), 2^(k-1)-1]` if any is negative.

> [ub] In C++, for `enum Color { RED = 0, GREEN = 1, BLUE = 2 };`, the smallest holding bit-field is 2 bits (`[0, 3]`). Evaluating `static_cast<Color>(4)` or loading `4` through a `Color` object is undefined behavior. Adding `: unsigned` or using `enum class` eliminates this UB.

## Scoped enums, using enum, and conversions

Unscoped enums inject their enumerators into the enclosing scope and implicitly convert to integers. Two enums in the same scope cannot share an enumerator name like `NONE` or `OK`, and `Color::RED` can silently compare equal to `Size::SMALL`.

`enum class` (synonymous with `enum struct`) solves both problems:
- Enumerators stay scoped under `EnumName::Item`.
- No implicit conversion to integers or `bool` occurs.
- Relational operators (`==`, `!=`, `<`, `<=`, `>`, `>=`) compare values only of the exact same `enum class`.
- Direct-list-initialization `Color c{2};` works in C++17 and later because `enum class` has a fixed underlying type, while `Color c = 2;` is rejected.

```cpp bad
enum class Color { RED, GREEN };
int main() {
    int x = Color::RED;
    return x;
}
```

C++20 adds `using enum Type;` (and `using Type::Item;`) to bring enumerators into a local scope such as a function or `switch` without polluting the surrounding namespace.

To convert an enum to its underlying integer type in C++20 without guessing signedness or width, cast to `std::underlying_type_t<E>`. C++23 standardizes this helper as `std::to_underlying` in `<utility>`.

```cpp run
#include <cstdint>
#include <iostream>
#include <type_traits>
enum class Color : std::uint16_t { RED = 1, GREEN = 2, BLUE = 4 };
template <typename E>
constexpr auto to_underlying(E e) noexcept {
    return static_cast<std::underlying_type_t<E>>(e);
}
const char *name(Color c) {
    using enum Color;
    switch (c) {
        case RED:   return "red";
        case GREEN: return "green";
        case BLUE:  return "blue";
    }
    return "?";
}
int main() {
    Color c{2};
    std::cout << name(c) << ' ' << to_underlying(c) << '\n'; //> green 2
}
```

In C++23, the template above is replaced by `std::to_underlying(c)`. Note that if the underlying type is `std::uint8_t` or `std::int8_t`, `std::cout << to_underlying(c)` prints a character unless promoted with `+` or cast to `unsigned`/`int`.

## switch over enum and default

With `-Wswitch` (included in `-Wall`), GCC warns whenever a `switch` on an `enum` omits an enumerator—unless the `switch` contains a `default:` label. Adding `default:` silences the warning, so adding a new enumerator later will no longer flag forgotten `switch` statements at compile time.

To keep compile-time exhaustiveness checking while still handling unexpected runtime integers (such as deserialized wire values), omit `default:`, return from every `case`, and place the fallback return after the `switch`:

```c run
#include <stdio.h>
enum state { STATE_IDLE, STATE_RUN, STATE_STOP };
static const char *state_name(enum state s) {
    switch (s) {
    case STATE_IDLE: return "idle";
    case STATE_RUN:  return "run";
    case STATE_STOP: return "stop";
    }
    return "unknown";
}
int main(void) {
    printf("%s %s\n", state_name(STATE_RUN), state_name((enum state)99)); //> run unknown
}
```

If you need `default:` inside a `switch` (for example when handling only a subset of states), `-Wswitch-enum` still warns on any omitted enumerator.

## Sentinel counts and enums as array indices

When enumerators are sequential starting from `0`, adding a trailing sentinel enumerator (`COLOR_COUNT`) gives the number of entries at compile time. You can use it to size lookup tables and check bounds.

In C, designated array initializers (`[COLOR_RED] = "red"`) place each element at the slot of its enumerator regardless of declaration order, and `_Static_assert` (`static_assert` in C23 and C++) verifies that the table size matches the sentinel.

```c run
#include <stddef.h>
#include <stdio.h>
enum color { COLOR_RED, COLOR_GREEN, COLOR_BLUE, COLOR_COUNT };
static const char *const color_names[] = {
    [COLOR_RED]   = "red",
    [COLOR_GREEN] = "green",
    [COLOR_BLUE]  = "blue",
};
_Static_assert(sizeof(color_names) / sizeof(color_names[0]) == COLOR_COUNT, "table size");
static const char *lookup(enum color c) {
    size_t i = (size_t)c;
    return i < COLOR_COUNT ? color_names[i] : "invalid";
}
int main(void) {
    printf("%s %s\n", lookup(COLOR_BLUE), lookup((enum color)-1)); //> blue invalid
}
```

Always bounds-check before indexing, because an enum loaded from outside can be negative or `>= COLOR_COUNT`. Converting to `size_t` turns negative values into large unsigned numbers caught by a single `i < COLOR_COUNT` check.

Two caveats apply:
- C++20 designated initializers support `.member = val` for structs, not `[index] = val` for arrays; in C++20, use `std::array` in enumerator order with `static_assert` or a `switch` function.
- Putting `COLOR_COUNT` inside the `enum` makes `-Wswitch` complain if a `switch` omits `case COLOR_COUNT:`.

## X-macros for names and tables

Neither C17/C23 nor C++20 has reflection to turn an enumerator into its string name or iterate over enumerators. An **X-macro** defines the list of items once and expands it multiple times with different helper macros, keeping the `enum` and every parallel table synchronized.

```c run
#include <stdio.h>
#define OPCODE_LIST(X) \
    X(OP_NOP,  "nop",  0) \
    X(OP_LOAD, "load", 1) \
    X(OP_ADD,  "add",  2)
#define AS_ENUM(id, name, arity) id,
enum opcode { OPCODE_LIST(AS_ENUM) OP_COUNT };
#undef AS_ENUM
struct op_info { const char *name; int arity; };
#define AS_INFO(id, name, arity) [id] = {name, arity},
static const struct op_info op_table[OP_COUNT] = { OPCODE_LIST(AS_INFO) };
#undef AS_INFO
int main(void) {
    printf("%d %s %d\n", OP_COUNT, op_table[OP_ADD].name, op_table[OP_ADD].arity); //> 3 add 2
}
```

Adding a new row to `OPCODE_LIST` updates `enum opcode`, `OP_COUNT`, and `op_table` in one edit. Always `#undef` the helper macros after each expansion so names do not leak.

## Flag enums and bitwise operators

Bitmask flags assign `NONE = 0` and powers of two (`1u << 0`, `1u << 1`, ...). Always shift an unsigned literal (`1u`, never signed `1`) so bit 31 does not trigger signed overflow UB.

In C, bitwise operations on unscoped enumerators produce `int` or `unsigned int` and convert back to `enum` silently, which allows mixing unrelated enum types without a diagnostic.

In C++, `enum class` forbids bitwise operators altogether, and even an unscoped `enum` does not accept `Perms p = READ | WRITE;` because `READ | WRITE` returns the underlying integer type rather than `Perms`. Defining `constexpr` operator overloads on `std::underlying_type_t` restores clean syntax while keeping flags type-safe:

```cpp run
#include <cstdint>
#include <iostream>
#include <type_traits>
enum class Perms : std::uint8_t { NONE = 0, READ = 1u << 0, WRITE = 1u << 1, EXEC = 1u << 2 };
constexpr Perms operator|(Perms a, Perms b) noexcept {
    using U = std::underlying_type_t<Perms>;
    return static_cast<Perms>(static_cast<U>(a) | static_cast<U>(b));
}
constexpr Perms operator&(Perms a, Perms b) noexcept {
    using U = std::underlying_type_t<Perms>;
    return static_cast<Perms>(static_cast<U>(a) & static_cast<U>(b));
}
constexpr Perms &operator|=(Perms &a, Perms b) noexcept { return a = a | b; }
constexpr bool has_flag(Perms mask, Perms flag) noexcept { return (mask & flag) != Perms::NONE; }
int main() {
    Perms p = Perms::READ;
    p |= Perms::WRITE;
    std::cout << has_flag(p, Perms::WRITE) << ' ' << has_flag(p, Perms::EXEC) << '\n'; //> 1 0
}
```

Because `enum class` does not convert to `bool`, write an explicit `has_flag` helper (or check `(p & flag) != Perms::NONE`) instead of `if (p & Perms::WRITE)`. Define `^`, `~`, `&=`, and `^=` the same way when needed, masking `~` if unused high bits must remain zero.

## What to put in your notes

- C17 vs C23 vs C++20 enumerator types, and GCC x86-64 compatible types (`unsigned int` vs `int`).
- Fixing the underlying type (`: T`) in C23 and C++, and when forward declarations are valid.
- Out-of-range values: well-defined in C and fixed-type C++, UB in unfixed C++ unscoped enums.
- `enum class` scoping, direct-list-initialization `E{val}`, `using enum` (C++20), and `std::underlying_type_t` / C++23 `std::to_underlying`.
- Exhaustive `switch` without `default:` plus post-`switch` fallback to keep `-Wswitch` active.
- Sentinel counts (`COUNT`), C designated array initializers `[ID] = val`, and bounds checks before indexing.
- X-macros for keeping `enum` definitions and lookup tables in sync.
- Bitmask flag enums with `1u << k`, `enum class` operator overloads, and `has_flag`.
