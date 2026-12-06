# Functions in C++

## Declaration and definition

A **declaration** introduces a function's name, return type, and parameter types so the compiler can type-check calls to it. A **definition** adds the function body.

```cpp
int gcd(int a, int b);            // declaration only

int gcd(int a, int b) {           // definition
    return b == 0 ? a : gcd(b, a % b);
}
```

A function may be declared many times across headers and source files, but under the **One Definition Rule (ODR)** a non-inline function may be defined only once in the whole program. Calling a declared function that has no definition compiles cleanly and then fails at link time with an undefined reference.

Because C++ parses top to bottom, two functions that call each other (**mutual recursion**) require a forward declaration for the second one.

```cpp run
#include <iostream>

bool is_odd(int n); // forward declaration

bool is_even(int n) {
    return n == 0 ? true : is_odd(n - 1);
}

bool is_odd(int n) {
    return n == 0 ? false : is_even(n - 1);
}

int main() {
    std::cout << is_even(6) << ' ' << is_odd(6) << '\n'; //> 1 0
}
```

> [note] Changing a parameter type between the declaration and the definition (for example `void f(int);` followed by `void f(long) {}`) does not produce a type error. It declares two distinct overloads and leaves `f(int)` undefined at link time.

## Parameters, arguments and passing modes

**Parameters** are the variables in the function header; **arguments** are the expressions supplied at the call site. In C++20, the evaluation order of separate arguments in one call is **unspecified** (though one argument is fully evaluated before the next begins). Never rely on side effects across two arguments of the same call, such as `f(i++, i++)`.

There are three primary ways to pass a parameter of type `T`:

| Mode | Pass cost | Caller modified? | Accepts temporaries? | When to use |
|---|---|---|---|---|
| `T` | O(1) scalars, O(n) containers | No | Yes | Built-ins (`int`, `double`), pointers, `std::string_view`, or when a local copy is needed |
| `T &` | O(1) (8-byte address) | Yes | No | Mutating a caller's object in place |
| `const T &` | O(1) (8-byte address) | No | Yes | Read-only containers and structs larger than 16 bytes |

On x86-64 Linux (System V ABI), integer and pointer arguments up to 64 bits pass directly in CPU registers (`rdi`, `rsi`, `rdx`, `rcx`, `r8`, `r9`), and floating-point values pass in `xmm0`–`xmm7`. Passing a 4-byte `int` by `const int &` forces an 8-byte address to be passed and dereferenced in memory, which is slower than passing the `int` by value.

For containers, the trade-off flips. On 64-bit Linux with GCC's standard library:

- `std::vector<int>` is **24 bytes** on the stack (three 8-byte pointers: begin, end, and end of capacity). Passing it by value calls its copy constructor, allocating a new buffer and copying all n elements in O(n) time and O(n) space (for n > 0). Passing `const std::vector<int> &` passes a single 8-byte address in a register: O(1) time and zero allocations.
- `std::string` is **32 bytes** and stores strings of up to **15 characters** in an inline buffer (Small String Optimization, O(1) copy). Strings of 16 bytes or more live on the heap and copy in O(n) time. For read-only string parameters, `std::string_view` is 16 bytes (pointer plus length), passes in two registers in O(1) time, and avoids heap allocation even when given a string literal.

```mem
0x7ffd0100 | caller v   | [ptr=0x55a0, size=1000, cap=1000] | 24 bytes on stack, heap buffer at 0x55a0
0x7ffd00c0 | copy (val) | [ptr=0x5990, size=1000, cap=1000] | new 4000-byte heap buffer, O(n) copy
0x7ffd00b8 | ref (cref) | 0x7ffd0100                        | 8-byte address in register, O(1)
```

```cpp run
#include <iostream>
#include <string_view>
#include <vector>

void bump_val(int x) { x += 10; }
void bump_ref(int &x) { x += 10; }

long long sum_vec(const std::vector<int> &v) {
    long long s = 0;
    for (int x : v) s += x;
    return s;
}

int count_char(std::string_view sv, char target) {
    int cnt = 0;
    for (char ch : sv) {
        if (ch == target) ++cnt;
    }
    return cnt;
}

int main() {
    int a = 5;
    bump_val(a);
    std::cout << a << '\n'; //> 5
    bump_ref(a);
    std::cout << a << '\n'; //> 15

    std::vector<int> nums{10, 20, 30};
    std::cout << sum_vec(nums) << '\n';                //> 60
    std::cout << sum_vec({1, 2, 3, 4}) << '\n';        //> 10
    std::cout << count_char("recursion", 'r') << '\n'; //> 2
}
```

## Return by value and copy elision

Returning a large container like `std::vector<int>` by value usually costs **O(1)**, not O(n).

1. **Guaranteed copy elision (C++17/20)**: when a function returns an unnamed temporary (`return std::vector<int>(n, 1);`), the compiler constructs the object directly in the caller's target memory slot. Neither a copy nor a move happens.
2. **Named Return Value Optimization (NRVO)**: when a function returns a local variable (`std::vector<int> res; ... return res;`), GCC on x86-64 places `res` directly in the caller's hidden return slot (passed in `rdi`), again performing zero copies and zero moves.
3. **Move fallback**: when NRVO cannot apply—for example, when two branches return different local variables—C++ automatically moves the returned local instead of copying it. Moving a `std::vector` transfers three 8-byte pointers in O(1) time and leaves the source empty.

> [note] Never write `return std::move(res);` for a local variable. Casting `res` to an rvalue reference prevents NRVO and forces a move instead of eliding the construction completely.

> [ub] Never return a reference or pointer to a local object or to memory it owns. Once the function returns, its stack frame is popped and its local destructors run, leaving the caller with a dangling reference.

```cpp run ub
#include <iostream>
#include <vector>

const int &bad_ref() {
    std::vector<int> v{10, 20, 30};
    return v[0]; // v is destroyed on return; its heap buffer is freed
}

int main() {
    const int &r = bad_ref();
    std::cout << r << '\n'; // ASan: heap-use-after-free
}
```

## Multiple return values vs out-parameters

When a function computes two or more results, prefer returning a `struct` with named fields (or a `std::pair` when the meaning is obvious) and unpacking it with structured bindings. On x86-64 Linux, a struct of up to 16 bytes of scalars is returned directly in registers (`rax` and `rdx`) with no heap or stack overhead.

```cpp run
#include <iostream>
#include <vector>

struct Bounds { int min_val, max_val; };

Bounds find_bounds(const std::vector<int> &v) {
    int lo = v[0], hi = v[0];
    for (int x : v) {
        if (x < lo) lo = x;
        if (x > hi) hi = x;
    }
    return {lo, hi}; // 8 bytes total: returned in one 64-bit register
}

int main() {
    auto [lo, hi] = find_bounds({7, -2, 15, 4});
    std::cout << lo << ' ' << hi << '\n'; //> -2 15
}
```

Out-parameters (`T &out`) are still useful in two cases:

- **Buffer reuse in a hot loop**: passing `std::vector<int> &out` and calling `out.clear()` inside the function keeps the existing heap capacity alive across iterations, avoiding repeated O(k) allocations.
- **Status plus result**: when the return value already reports success or failure (`bool try_parse(std::string_view s, int &out)`), though `std::optional<int>` is often cleaner for small types.

## Overloading and call resolution

Multiple functions in the same scope may share a name if their **parameter lists** differ in count or types. The return type is **not** part of the signature used to distinguish overloads. Top-level `const` on a by-value parameter (`void f(int)` vs `void f(const int)`) does not create a distinct overload either, because the caller's argument is copied in both cases. By contrast, `void f(int &)` and `void f(const int &)` are distinct overloads.

To resolve a call, the compiler collects every visible function with that name, keeps the **viable** ones (matching argument count and convertible types), and ranks each argument's conversion from best to worst:

1. **Exact match** (same type, `T` to `const T &`, or array-to-pointer decay).
2. **Promotion** (`char` or `short` to `int`; `float` to `double`).
3. **Standard conversion** (`int` to `long`, `int` to `double`, derived pointer to base pointer).
4. **User-defined conversion** (converting constructor or conversion operator).

A candidate wins if its conversion is at least as good as every other candidate's on all parameters and strictly better on at least one. If two candidates tie, the call is **ambiguous** and fails to compile.

```cpp bad
void print_num(long x) {}
void print_num(double x) {}

int main() {
    print_num(42); // error: int -> long and int -> double are both standard conversions
}
```

## Default arguments

Trailing parameters can specify default values that the compiler fills in when the caller omits them. Only trailing parameters may be omitted; you cannot skip a middle argument.

- Put default arguments in the **declaration** (the header) and do not repeat them in the definition. Redeclaring a default in the same scope is a compile error.
- Default expressions are re-evaluated at the **call site** on each call.
- Mixing default arguments with overloads easily causes ambiguity: `void f(int)` together with `void f(int, int = 0)` makes `f(1)` fail to compile.

```cpp run
#include <cstddef>
#include <iostream>
#include <vector>

int find_val(const std::vector<int> &v, int target, std::size_t start = 0) {
    for (std::size_t i = start; i < v.size(); ++i) {
        if (v[i] == target) return static_cast<int>(i);
    }
    return -1;
}

int main() {
    std::vector<int> v{5, 8, 5, 3};
    std::cout << find_val(v, 5) << '\n';    //> 0
    std::cout << find_val(v, 5, 1) << '\n'; //> 2
}
```

## inline and static at file scope

A regular free function has **external linkage**: its symbol is exported to the linker, so defining it in a header included by two `.cpp` files causes a multiple-definition linker error.

- **`inline`** on a function keeps external linkage while telling the linker to merge identical definitions across translation units. Use `inline` whenever you define a free function in a header. Member functions defined inside a `struct` or `class` body are implicitly `inline`. Note that `inline` is primarily an ODR tool: under `-O2`, GCC decides which functions to expand in place using size and cost heuristics regardless of the keyword.
- **`static`** at file (namespace) scope gives a function **internal linkage**: it is private to that `.cpp` file and invisible to the linker from other translation units. Two `.cpp` files can each define their own `static int helper(int)` with different bodies.
- An **unnamed namespace** (`namespace { ... }`) is the modern C++ way to give internal linkage to helper functions, types, and constants together.

```cpp
// math_utils.hpp: safe to include in multiple .cpp files
inline int sq(int x) { return x * x; }

// solver.cpp: private to this translation unit
static int clamp_nonneg(int x) { return x < 0 ? 0 : x; }

namespace {
int helper(int x) { return clamp_nonneg(sq(x)); }
}
```

## Functions as the unit of decomposition

A function should perform **one well-defined job** behind a clear contract:

- **Explicit inputs and outputs**: pass dependencies as parameters and return the result rather than reading or mutating global variables.
- **Preconditions**: state what must be true before the call (for instance, `!v.empty()`, `0 <= l && l <= r`, or a sorted range). Check cheap preconditions during testing with `assert` from `<cassert>`; compiling with `-DNDEBUG` removes those checks in release builds at zero runtime cost.
- **Postconditions and cost**: be explicit about what the function guarantees on return and its time and extra-space complexity.
- **Clean boundaries**: avoid boolean mode flags that cram two distinct behaviors into one body, and keep computation separate from `std::cin`/`std::cout` I/O so the logic is easy to test and reuse.

```cpp run
#include <algorithm>
#include <cassert>
#include <cstddef>
#include <iostream>
#include <vector>

// Precondition: !v.empty(). Time: O(n log n), extra space: O(n).
double median(std::vector<int> v) {
    assert(!v.empty());
    std::sort(v.begin(), v.end());
    std::size_t n = v.size();
    if (n % 2 == 1) return v[n / 2];
    return 0.5 * (v[n / 2 - 1] + v[n / 2]);
}

int main() {
    std::vector<int> data{9, 1, 5, 4};
    std::cout << median(data) << '\n'; //> 4.5
    std::cout << data[0] << '\n';      //> 9
}
```

Here `median` takes `v` by value deliberately: `std::sort` rearranges `v` in place, while `data` in `main` stays untouched.

## What to put in your notes

- Declaration vs definition, the ODR, and forward declarations for mutual recursion.
- Passing modes (`T`, `T &`, `const T &`) and concrete costs on x86-64: register-sized scalars vs O(n) copy of `std::vector` or long `std::string` (15-byte SSO limit).
- Guaranteed copy elision for prvalues, NRVO for named locals, and why `return std::move(local)` disables NRVO.
- Returning a `struct` with structured bindings vs reusing an out-parameter buffer in loops.
- Overload ranking (exact match, promotion, standard, user-defined) and why return types do not participate.
- Default arguments: trailing only, placed in declarations, and ambiguity with overloads.
- `inline` (multiple-TU ODR merging) vs `static` / unnamed namespace (internal linkage).
- Function contracts: one job, preconditions (`assert`), documented complexity, and separating logic from I/O.
