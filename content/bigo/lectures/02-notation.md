# Asymptotic notation

## Why we drop machine constants

On a 3 GHz x86-64 core, one clock cycle is about 0.33 ns, an L1 cache hit takes about 1 ns (3 to 4 cycles), and a DRAM miss takes 60 to 80 ns. Exact wall-clock speed depends on the CPU model, compiler flags, and cache state.

To compare algorithms independently of hardware, we count abstract operations as a function `f(n)` of input size `n` and classify how `f(n)` grows as `n -> infinity`. Asymptotic notation hides constant multipliers and lower-order terms so that `3n^2 + 10n + 20` and `n^2 / 2` fall into the same growth class while `n log_2 n` and `n^2` stay separated.

## Big O: asymptotic upper bound

Let `f(n)` and `g(n)` be non-negative functions for sufficiently large `n`. We write `f(n) in O(g(n))` (often written `f(n) = O(g(n))`) if there exist constants `c > 0` and `n_0 >= 0` such that

`0 <= f(n) <= c * g(n)    for all n >= n_0.`

You only need to exhibit **one** pair `(c, n_0)` that works. To prove `3n^2 + 10n + 20 in O(n^2)`, note that for `n >= 1` we have `n <= n^2` and `1 <= n^2`, so

`3n^2 + 10n + 20 <= 3n^2 + 10n^2 + 20n^2 = 33n^2.`

That gives witness constants `c = 33` and `n_0 = 1`. You can also trade a smaller `c` for a larger `n_0`: with `c = 4`, `3n^2 + 10n + 20 <= 4n^2` holds as soon as `n^2 - 10n - 20 >= 0`, which starts at `n_0 = 12`.

```cpp run
#include <iostream>

long long f(long long n) { return 3 * n * n + 10 * n + 20; }
long long g(long long n) { return 4 * n * n; }

int main() {
    long long n0 = 1;
    while (f(n0) > g(n0)) ++n0;
    std::cout << n0 << ' ' << f(11) << ' ' << g(11) << ' ' << f(12) << ' ' << g(12) << '\n'; //> 12 493 484 572 576
}
```

To **disprove** `f(n) in O(g(n))`, show that no pair `(c, n_0)` can exist. For `n^2 not in O(n)`, pick any `c > 0` and any `n_0`; choosing `n = max(n_0, floor(c) + 1)` gives `n > c`, so `n^2 > c n`.

> [note] Big O is only an upper bound, not a tight one. Stating that `std::sort` is `O(n^2)` or linear search is `O(n^3)` is mathematically true and practically useless.

## Omega and Theta: lower and tight bounds

Big Omega reverses the inequality. We write `f(n) in Omega(g(n))` if there exist constants `c > 0` and `n_0 >= 0` such that

`0 <= c * g(n) <= f(n)    for all n >= n_0.`

Big Theta pins the growth from both sides. We write `f(n) in Theta(g(n))` if there exist constants `c_1 > 0`, `c_2 > 0`, and `n_0 >= 0` such that

`0 <= c_1 * g(n) <= f(n) <= c_2 * g(n)    for all n >= n_0.`

Equivalently, `f(n) in Theta(g(n))` holds if and only if `f(n) in O(g(n))` and `f(n) in Omega(g(n))`.

For a triangular loop that visits all unordered pairs among `n` elements, the step count is `f(n) = (n(n - 1))/(2)`. For all `n >= 2`, we have `n - 1 >= (n)/(2)` and `n - 1 < n`, which yields

`(1)/(4) n^2 <= (n(n - 1))/(2) <= (1)/(2) n^2.`

Thus `f(n) in Theta(n^2)` with `c_1 = (1)/(4)`, `c_2 = (1)/(2)`, and `n_0 = 2`.

```cpp run
#include <cstddef>
#include <iostream>
#include <vector>

long long count_pairs(const std::vector<int> &v) {
    long long ops = 0;
    for (std::size_t i = 0; i < v.size(); ++i)
        for (std::size_t j = i + 1; j < v.size(); ++j)
            ++ops;
    return ops;
}

int main() {
    bool ok = true;
    for (int n = 2; n <= 100; ++n) {
        std::vector<int> v(n);
        long long ops = count_pairs(v);
        if (4 * ops < 1LL * n * n || 2 * ops > 1LL * n * n) ok = false;
    }
    std::cout << ok << ' ' << count_pairs(std::vector<int>(10)) << '\n'; //> 1 45
}
```

## Little o and little omega: strict bounds

Little o replaces "there exists a `c`" with "**for every** `c`": `f(n)` grows strictly slower than `g(n)`. Formally, `f(n) in o(g(n))` if for every `c > 0` there exists `n_0 >= 0` such that

`0 <= f(n) < c * g(n)    for all n >= n_0.`

For example, `n in o(n^2)`: given any `c > 0`, set `n_0 = ceil(1 / c) + 1`, so for all `n >= n_0` we have `n > 1/c` and hence `n < c n^2`. By contrast, `2n not in o(n)` because choosing `c = 1` leaves `2n < n` false for every `n >= 1`.

Little omega is the dual strict lower bound: `f(n) in omega(g(n))` if for every `c > 0` there exists `n_0 >= 0` such that

`0 <= c * g(n) < f(n)    for all n >= n_0.`

Equivalently, `f(n) in omega(g(n))` if and only if `g(n) in o(f(n))`.

| Notation | Quantifier on `c > 0` | Inequality for `n >= n_0` | Analogy |
|---|---|---|---|
| `f in O(g)` | `exists c` | `f(n) <= c * g(n)` | `f <= g` |
| `f in Omega(g)` | `exists c` | `f(n) >= c * g(n)` | `f >= g` |
| `f in Theta(g)` | `exists c_1, c_2` | `c_1 g(n) <= f(n) <= c_2 g(n)` | `f = g` |
| `f in o(g)` | `for all c` | `f(n) < c * g(n)` | `f < g` |
| `f in omega(g)` | `for all c` | `f(n) > c * g(n)` | `f > g` |

> [note] The real-number analogy breaks for oscillating functions. Between `n` and `n^(1 + sin n)`, neither function is `O` of the other.

## Limits as a tool

When `g(n) > 0` for large `n` and the limit `L = lim f(n) / g(n)` as `n -> infinity` exists (or equals `+infinity`), it classifies the pair immediately:

- `L = 0 => f(n) in o(g(n))` (so also `O(g(n))`, and not `Omega(g(n))`).
- `0 < L < infinity => f(n) in Theta(g(n))`.
- `L = +infinity => f(n) in omega(g(n))` (so also `Omega(g(n))`, and not `O(g(n))`).

If the limit does not exist, the test is inconclusive, not a proof that no relation holds. For example, `f(n) = 2 + (-1)^n` has no limit against `g(n) = 1`, yet `1 <= f(n) <= 3` for all `n >= 0`, so `f(n) in Theta(1)`.

For `(infinity)/(infinity)` ratios, L'Hôpital's rule differentiates numerator and denominator. Compare `n log_2 n` and `n^1.5`:

`lim (n log2 n) / n^1.5 = lim log2(n) / sqrt(n) = lim (1 / (n ln 2)) / (1 / (2 sqrt(n))) = lim 2 / (sqrt(n) ln 2) = 0` (all limits as `n -> infinity`).

Therefore `n log_2 n in o(n^1.5)`. By the same argument applied `ceil(k)` times, `(ln n)^k in o(n^eps)` for every `k > 0` and every `eps > 0`: any positive power of `n` beats every polylogarithm.

```cpp run
#include <bit>
#include <cstdint>
#include <iostream>

int main() {
    auto first_cross = [](std::uint64_t c) {
        for (unsigned m = 1;; ++m) {
            std::uint64_t n = 1ULL << (2 * m);
            std::uint64_t log_n = std::bit_width(n) - 1;
            std::uint64_t sqrt_n = 1ULL << m;
            if (c * log_n < sqrt_n) return n;
        }
    };
    std::cout << first_cross(10) << ' ' << first_cross(100) << '\n'; //> 65536 16777216
}
```

No constant `c` can keep `c * n log_2 n` above `n^1.5` forever; only the crossover `n_0` moves up.

## Dropping constants, lower terms, and log bases

For any polynomial `p(n) = a_d * n^d + a_(d-1) * n^(d-1) + ... + a_0` with leading coefficient `a_d > 0`, dividing by `n^d` gives

`lim p(n) / n^d = a_d > 0` as `n -> infinity`, so `p(n) in Theta(n^d)`.

You can always drop constant factors on the dominant term and drop any term that is `o` of the dominant term. Still, constants matter at realistic `n`: a linear scan over a `std::vector<int>` packs 16 elements per 64-byte cache line with sequential prefetching (~1 ns per line), while traversing a balanced tree (`std::set<int>`) chases heap pointers (~60 to 80 ns per DRAM cache miss). On small `n`, the `Theta(n)` scan beats the `Theta(log n)` tree lookup.

Logarithms with different bases `a, b > 1` differ only by a constant factor because `log_a n = (1)/(log_b a) log_b n`. Thus `log_a n in Theta(log_b n)`, so we write `O(log n)` or `Theta(n log n)` without specifying a base.

> [note] Never drop a constant or a log base inside an **exponent**. `2^(2n) = 4^n in omega(2^n)`, and `4^(log2 n) = n^2 in omega(n)` while `2^(log2 n) = n`.

```cpp run
#include <cmath>
#include <cstdint>
#include <iomanip>
#include <iostream>

int main() {
    double r1 = std::log2(100.0) / std::log10(100.0);
    double r2 = std::log2(1e6) / std::log10(1e6);
    std::cout << std::fixed << std::setprecision(2) << r1 << ' ' << r2 << '\n'; //> 3.32 3.32
    int k = 10;
    std::uint64_t a = 1ULL << k;
    std::uint64_t b = 1ULL << (2 * k);
    std::cout << a << ' ' << b << '\n'; //> 1024 1048576
}
```

## Sum and product rules

Sequential phases add; nested phases multiply:

- **Sum rule**: If `f_1 in O(g_1)` and `f_2 in O(g_2)`, then `f_1(n) + f_2(n) in O(g_1(n) + g_2(n)) = O(max(g_1(n), g_2(n)))`. The same holds for `Omega` and `Theta`.
- **Product rule**: If `f_1 in O(g_1)` and `f_2 in O(g_2)`, then `f_1(n) * f_2(n) in O(g_1(n) * g_2(n))`. The same holds for `Omega` and `Theta`.

Deduplicating a `std::vector<int>` by sorting and calling `std::unique` runs two phases in sequence: `Theta(n log n) + Theta(n) = Theta(n log n)`.

```cpp run
#include <algorithm>
#include <iostream>
#include <vector>

int main() {
    std::vector<int> v{4, 1, 4, 2, 1, 3};
    std::sort(v.begin(), v.end());                          // Theta(n log n)
    v.erase(std::unique(v.begin(), v.end()), v.end());      // Theta(n)
    std::cout << v.size() << ' ' << v.back() << '\n'; //> 4 4
}
```

Two rules constrain the sum rule:

1. **Keep independent variables separate.** When an operation walks a vector of size `n` and a vector of size `m`, the cost is `Theta(n + m)`. You cannot drop `m` unless `m in O(n)` is guaranteed.
2. **Do not confuse a constant number of terms with `n` terms.** Summing 5 terms of `O(1)` is `O(1)`, while summing `n` terms of `O(1)` is `O(n)`, and summing `1 + 2 + ... + n = n(n+1)/2` is `Theta(n^2)`.

```cpp run
#include <iostream>
#include <vector>

int main() {
    std::vector<int> a(100, 1), b(20, 2);
    long long seq_ops = 0, nest_ops = 0;
    for (int x : a) seq_ops += (x > 0);
    for (int y : b) seq_ops += (y > 0);
    for (int x : a)
        for (int y : b)
            nest_ops += (x < y);
    std::cout << seq_ops << ' ' << nest_ops << '\n'; //> 120 2000
}
```

## Common mistakes

- **Reading `=` in `f(n) = O(g(n))` as equality.** It is one-way set membership (`in`). Writing `n = O(n^2)` is valid; writing `O(n^2) = n` or chaining `O(n) = O(n^2)` backwards is meaningless.
- **Writing `O(2n)` or `O(n + 100)`.** Constants belong outside asymptotic notation. Write `O(n)`; if the factor of `2` matters (say, counting exact comparisons), write "`2n + O(1)`".
- **Confusing `O` with worst case or with `Theta`.** `O` is an upper bound on a function, not a synonym for "worst case". Best-case time can be `Theta(1)` while worst-case time is `Theta(n^2)`, and both can be described with `O`, `Omega`, or `Theta`.
- **Misordering growth rates.** Remember that `(log2 n)^k in o(n^eps)`, `n log_2 n in o(n^1.5)`, `n^d in o(2^n)`, and `2^n in o(4^n)`. Notice `2^(n+1) = 2 * 2^n in Theta(2^n)`, whereas `2^(2n) = 4^n in omega(2^n)`.

| `f(n)` | `g(n)` | Relation | Reason |
|---|---|---|---|
| `n log_2 n` | `n^1.5` | `f in o(g)` | `(log_2 n)/(sqrt(n)) -> 0` |
| `(ln n)^10` | `n^0.01` | `f in o(g)` | any `n^eps` beats `(ln n)^k` |
| `log_2 n` | `log_10 n` | `f in Theta(g)` | ratio is constant `log_2 10` |
| `2^(n+1)` | `2^n` | `f in Theta(g)` | `2^(n+1) = 2 * 2^n` |
| `2^(2n)` | `2^n` | `f in omega(g)` | `2^(2n) / 2^n = 2^n -> infinity` |

- **Hidden C++ copies inside loops.** Passing a `std::vector` by value instead of `const &` copies all `n` elements on every call, turning `n` cheap `O(1)` checks into `Theta(n^2)` work.

```cpp run
#include <iostream>
#include <vector>

struct Item {
    int x;
    static inline long long copies = 0;
    Item(int x = 0) : x(x) {}
    Item(const Item &o) : x(o.x) { ++copies; }
    Item &operator=(const Item &o) { x = o.x; ++copies; return *this; }
};

bool first_eq_val(std::vector<Item> v, int target) { return !v.empty() && v[0].x == target; }
bool first_eq_ref(const std::vector<Item> &v, int target) { return !v.empty() && v[0].x == target; }

int main() {
    std::vector<Item> v(1000);
    Item::copies = 0;
    for (int i = 0; i < 1000; ++i) first_eq_val(v, 1);
    long long c_val = Item::copies;
    Item::copies = 0;
    for (int i = 0; i < 1000; ++i) first_eq_ref(v, 1);
    std::cout << c_val << ' ' << Item::copies << '\n'; //> 1000000 0
}
```

> [ub] When computing `n^2` in C++20 on x86-64 Linux to check step counts or test bounds, use `long long` or `std::uint64_t`: `int` is 32 bits and overflows at `n = 46341`.

```cpp run ub
#include <iostream>

int main() {
    int n = 50000;
    int ops = n * n; // signed 32-bit overflow
    std::cout << ops << '\n';
}
```

## What to put in your notes

- Definitions of `O`, `Omega`, `Theta`, `o`, `omega` with quantifiers on `c` and `n_0`.
- How to prove a bound with explicit `(c, n_0)` and disprove one by choosing `n` after `c` and `n_0` are fixed.
- The limit test (`L = 0`, `0 < L < infinity`, `L = infinity`) and why oscillating functions fail it.
- Why `n log_2 n in o(n^1.5)` and `(ln n)^k in o(n^eps)` for all `k, eps > 0`.
- Why log bases vanish inside `O(log n)` and stay relevant inside exponents (`2^(log2 n)` vs `4^(log2 n)`).
- Sum rule (`max` of terms, keeping distinct variables like `n + m`) and product rule.
- Pitfalls: `O` vs `Theta`, `O(2n)` vs `2n + O(1)`, pass-by-value copies inside loops, and 32-bit `int` overflow on `n^2`.
