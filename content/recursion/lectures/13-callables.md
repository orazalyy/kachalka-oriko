# Function pointers, lambdas and recursive lambdas

## Function pointers

A function has an address, and a pointer can hold it. The type spells out the signature: `int (*)(int, int)` is "pointer to a function taking two `int`s and returning `int`". A type alias makes it readable.

```cpp run
#include <iostream>

int add(int a, int b) { return a + b; }
int mul(int a, int b) { return a * b; }

using BinOp = int (*)(int, int);

int fold(const int* a, int n, int init, BinOp op) {
    int acc = init;
    for (int i = 0; i < n; i++) acc = op(acc, a[i]);
    return acc;
}

int main() {
    int a[] = {1, 2, 3, 4, 5};
    std::cout << fold(a, 5, 0, add) << ' ' << fold(a, 5, 1, mul) << '\n'; //> 15 120
    BinOp table[] = {add, mul};
    std::cout << table[1](6, 7) << '\n'; //> 42
}
```

A function name converts to a pointer automatically, so `add` and `&add` are the same thing here. Function pointers cannot carry state: `fold` cannot be given "add, but only numbers above a threshold" without a global variable.

## Passing a comparator

The standard algorithms take any callable: a function pointer, a lambda, or an object with `operator()`. `std::sort` with a custom order is the most common case.

```cpp run
#include <algorithm>
#include <iostream>
#include <string>
#include <vector>

bool by_length(const std::string& a, const std::string& b) {
    return a.size() != b.size() ? a.size() < b.size() : a < b;
}

int main() {
    std::vector<std::string> w{"pear", "fig", "apple", "kiwi", "date"};
    std::sort(w.begin(), w.end(), by_length);
    for (auto& s : w) std::cout << s << ' ';
    std::cout << '\n'; //> fig date kiwi pear apple
}
```

A comparator must be a **strict weak ordering**: `cmp(x, x)` is false, and the order is transitive. Using `<=` instead of `<` breaks this and makes `std::sort` undefined, which in practice can read out of bounds.

## Lambdas and captures

A lambda is an unnamed function object written in place. The capture list `[...]` decides which local variables it can use and how.

```cpp run
#include <algorithm>
#include <iostream>
#include <vector>

int main() {
    std::vector<int> v{7, 2, 9, 4, 1, 8};
    int limit = 5, seen = 0;
    auto big = [limit](int x) { return x > limit; };              // copy of limit
    auto count = [&seen](int) { seen++; };                         // reference to seen
    std::cout << std::count_if(v.begin(), v.end(), big) << '\n';  //> 3
    std::for_each(v.begin(), v.end(), count);
    std::cout << seen << '\n';                                     //> 6
    limit = 0;
    std::cout << std::count_if(v.begin(), v.end(), big) << '\n';  //> 3
}
```

The last line still prints 3: `big` captured `limit` by value when it was created, so changing `limit` later has no effect. `[=]` captures everything used by value, `[&]` by reference. Explicit lists are clearer in longer code.

## Dangling captures

A lambda that captures by reference must not outlive the variables it refers to. Returning such a lambda from a function is the classic bug:

```cpp run ub
#include <functional>
#include <iostream>

std::function<int()> make_counter() {
    int count = 0;
    return [&count] { return ++count; };   // count dies when make_counter returns
}

int main() {
    auto f = make_counter();
    std::cout << f() << '\n';              // reads a dead stack variable
}
```

ASan reports `stack-use-after-return` (it is enabled by default in recent GCC with `-fsanitize=address`). The fix is to capture by value and make the lambda `mutable`, so it owns its own copy: `[count]() mutable { return ++count; }`.

## std::function and its cost

`std::function<R(Args...)>` can hold any callable with that signature: function pointers, lambdas with any captures, function objects. This flexibility is called **type erasure**, and it costs:

- a call through `std::function` is an indirect call that the compiler usually cannot inline;
- a callable larger than the internal buffer (typically 16 bytes in libstdc++) is stored on the heap.

```cpp run
#include <functional>
#include <iostream>

int main() {
    std::function<int(int)> f = [](int x) { return x * 2; };
    std::cout << f(21) << ' ' << sizeof(f) << '\n'; //> 42 32
    f = [](int x) { return x + 1; };
    std::cout << f(41) << '\n'; //> 42
    std::function<void()> empty;
    std::cout << static_cast<bool>(empty) << '\n'; //> 0
}
```

Calling an empty `std::function` throws `std::bad_function_call`. Use `std::function` when you need to **store** callables of different types (a table of handlers, a callback member). To **pass** a callable to a function, a template parameter is faster:

```cpp
template <class F> void repeat(int n, F f) { for (int i = 0; i < n; i++) f(i); }
```

Here each lambda type produces its own instantiation, and the call `f(i)` is inlined.

## Recursive lambdas

A lambda has no name inside its own body, so it cannot call itself directly. There are two common ways around that.

**Store it in a `std::function` and capture that by reference.** It works but pays the `std::function` cost on every recursive call.

```cpp run
#include <functional>
#include <iostream>

int main() {
    std::function<long long(int)> fact = [&fact](int n) -> long long {
        return n <= 1 ? 1 : n * fact(n - 1);
    };
    std::cout << fact(20) << '\n'; //> 2432902008176640000
}
```

**Pass the lambda to itself** as a generic parameter (C++14 and later). No type erasure, and the compiler can inline and optimize as for a normal function.

```cpp run
#include <iostream>
#include <vector>

int main() {
    std::vector<std::vector<int>> children{{1, 2}, {3}, {4, 5}, {}, {}, {6}, {}};
    int deepest = 0;
    auto dfs = [&](auto&& self, int v, int depth) -> void {
        deepest = std::max(deepest, depth);
        for (int u : children[v]) self(self, u, depth + 1);
    };
    dfs(dfs, 0, 0);
    std::cout << deepest << '\n'; //> 3
}
```

The explicit return type `-> void` is needed: the compiler must know the return type of `self(...)` while it is still deducing it. C++23 adds "deducing this" (`[](this auto&& self, int v)`), which removes the need to pass `self` explicitly; with `-std=gnu++20` the `self, self` form is the one that compiles.

## Higher-order helpers

Functions that take or return functions let you write a pattern once. A memoizing wrapper turns any recursive function of one integer into a memoized one:

```cpp run
#include <iostream>
#include <unordered_map>

template <class F>
auto memoize(F f) {
    return [f, cache = std::unordered_map<long long, long long>{}](auto&& self, long long n) mutable -> long long {
        auto it = cache.find(n);
        if (it != cache.end()) return it->second;
        long long r = f(self, n);
        cache[n] = r;
        return r;
    };
}

int main() {
    auto fib = memoize([](auto&& self, long long n) -> long long {
        return n < 2 ? n : self(self, n - 1) + self(self, n - 2);
    });
    std::cout << fib(fib, 80) << '\n'; //> 23416728348467685
}
```

The inner function calls `self`, which is the wrapper, so every recursive call goes through the cache. The `mutable` keyword allows the lambda to modify its own captured `cache`.

## Why lambdas are usually faster than pointers

| Callable passed to a template | Inlined? | Typical cost per call |
|---|---|---|
| Lambda or function object | yes, its type is known | none |
| Function pointer | sometimes, if the value is a known constant | indirect call |
| `std::function` | rarely | indirect call, maybe a heap object |

That is why `std::sort(v.begin(), v.end(), [](int a, int b) { return a > b; })` is often faster than C's `qsort` with a comparator function: the comparison is inlined into the sorting loop.

## What to put in your notes

- Function pointer type `R (*)(Args...)`, alias with `using`; no state.
- Comparators must be strict weak orderings: `<`, never `<=`.
- Captures: `[x]` copies at creation, `[&x]` refers; `[=]`, `[&]`; `mutable` to modify copies.
- A reference capture must not outlive the variable: returned lambdas capture by value.
- `std::function`: type erasure, indirect call, possible heap allocation, throws when empty; use it to store, use templates to pass.
- Recursive lambdas: `std::function` self-capture (slow) or `auto&& self` passed explicitly with an explicit return type.
- A memoize wrapper: the callable receives `self` so recursion goes through the cache.
