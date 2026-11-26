# Analyzing loops

To find the time complexity of a loop, multiply the number of iterations by the cost of one iteration. When the cost of an iteration varies, add the work across all iterations instead.

## Single and nested loops

A loop running from `0` to `n - 1` with `O(1)` work inside takes `O(n)` time. A constant stride `i += k` runs `ceil(n / k)` times, which changes the constant factor (`1 / k`) and stays `O(n)`.

Sequential loops add: a loop of `n` steps followed by a loop of `m` steps takes `O(n + m)`. Independent nested loops multiply: `n` outer steps times `m` inner steps takes `O(nm)`.

When the inner bound depends on the outer index `i`, you must sum the inner counts. A loop where `j` runs from `i + 1` to `n - 1` executes `(n - 1) + (n - 2) + ... + 1 + 0 = n(n - 1) / 2` times, which is `Theta(n^2)`. Seeing `j < i` and assuming "less than `n`, so faster than `n^2`" is a common mistake: half of `n^2` is still `Theta(n^2)`.

```cpp run
#include <iostream>

int main() {
    int n = 5, m = 4;
    int rect = 0, tri = 0;
    for (int i = 0; i < n; ++i)
        for (int j = 0; j < m; ++j)
            ++rect;
    for (int i = 0; i < n; ++i)
        for (int j = i + 1; j < n; ++j)
            ++tri;
    std::cout << rect << ' ' << tri << '\n'; //> 20 10
}
```

At `10^9` simple integer steps per second on one x86-64 core, `n = 10^5` takes under `0.2` ms for a single loop and around `5` seconds for a triangular loop (`5 * 10^9` iterations).

## Loops that multiply or divide

If the loop variable is multiplied or divided by a constant `b > 1` on each step, the value changes exponentially and the loop runs `O(log n)` times. After `k` steps, `x *= b` reaches `b^k`, stopping once `b^k > n`, so `k = floor(log_b n) + 1`.

Changing the base `b` only changes the constant factor because `log_b n = log_2 n / log_2 b`. For `n = 10^9`, `x /= 2` runs `30` iterations and `x /= 10` runs `10`.

```cpp run
#include <iostream>

int main() {
    int n = 1000, div_steps = 0, mul_steps = 0;
    for (int x = n; x > 0; x /= 2)
        ++div_steps;
    for (long long x = 1; x <= n; x *= 2)
        ++mul_steps;
    std::cout << div_steps << ' ' << mul_steps << '\n'; //> 10 10
}
```

> [ub] With `int x = 1; x <= n; x *= 2`, if `n >= 2^30` (`1,073,741,824`), `x` reaches `2^30` and the next `x *= 2` overflows signed `int` (UB). Either use a wider type (`long long`) or divide `n` down instead. Also never start a multiplying loop at `x = 0`: `0 * 2` stays `0` forever.

## The harmonic sum

Some nested loops look quadratic at first glance because both loops can reach `n`, yet the total work is only `O(n log n)`.

Consider iterating over every `d` from `1` to `n` and stepping by `d` through its multiples up to `n`. The inner loop runs `floor(n / d)` times. Summing over all `d`:

`n/1 + n/2 + n/3 + ... + n/n = n * H_n`

Here `H_n = 1 + 1/2 + ... + 1/n = ln n + gamma + O(1/n)`, where `gamma` is roughly `0.5772`. So the total iteration count is `Theta(n log n)`, not `O(n^2)`.

```cpp run
#include <iostream>

int main() {
    int n = 10, steps = 0;
    for (int d = 1; d <= n; ++d)
        for (int m = d; m <= n; m += d)
            ++steps;
    std::cout << steps << '\n'; //> 27
}
```

For `n = 10^6`, `n^2` is `10^12` (~1000 seconds), whereas `n * H_n` is about `1.44 * 10^7` (~15 ms). If the outer loop skips composite numbers and steps only by primes (as in the sieve of Eratosthenes), the sum drops further to `n * sum(1 / p) = O(n log log n)`, about `2.5 * 10^6` inner steps at `n = 10^6`.

## Square-root loops

Loops that stop at `sqrt(n)`—such as trial division for factors or divisors—run in `O(sqrt(n))`. For `n = 10^12`, `O(n)` takes ~1000 seconds, while `O(sqrt(n))` runs `10^6` iterations in ~1 ms.

Writing `i * i <= n` in `int` triggers signed overflow as soon as `i` crosses `46,340` (`46341 * 46341 = 2,147,488,281 > INT_MAX`).

```cpp run ub
#include <iostream>
#include <limits>

int main() {
    volatile int n = std::numeric_limits<int>::max();
    int count = 0;
    for (int i = 1; i * i <= n; ++i)
        ++count;
    std::cout << count << '\n';
}
```

Rewrite the condition as `i <= n / i` (with `i >= 1` so there is no division by zero).

```cpp run
#include <iostream>
#include <limits>

int main() {
    int n = std::numeric_limits<int>::max();
    int count = 0;
    for (int i = 1; i <= n / i; ++i)
        ++count;
    std::cout << count << '\n'; //> 46340
}
```

> [cpp] Prefer `i <= n / i` over `i <= std::sqrt(n)`. `std::sqrt` converts `n` to `double`, which only holds 53 bits of exact integer precision (`9 * 10^15`) and breaks on large `long long` values.

## Early exits

A `break` or `return` inside a loop ends execution as soon as an answer is known. Unless stated otherwise, Big O measures the **worst case**, so an early exit does not change the Big O bound if inputs exist where the exit never fires early.

Linear search returns on iteration `1` when the target is at index `0`, yet it is `O(n)` because an absent target visits every element. Trial division for primality exits in `1` step on any even number and `2` steps on odd multiples of `3`, but still takes `O(sqrt(n))` on primes.

```cpp run
#include <iostream>

bool is_prime(int n, int &checks) {
    checks = 0;
    if (n < 2) return false;
    for (int i = 2; i <= n / i; ++i) {
        ++checks;
        if (n % i == 0) return false;
    }
    return true;
}

int main() {
    int c1 = 0, c2 = 0, c3 = 0;
    bool p1 = is_prime(1000, c1);
    bool p2 = is_prime(999, c2);
    bool p3 = is_prime(1009, c3);
    std::cout << p1 << ' ' << c1 << '\n'; //> 0 1
    std::cout << p2 << ' ' << c2 << '\n'; //> 0 2
    std::cout << p3 << ' ' << c3 << '\n'; //> 1 30
}
```

> [note] An early exit lowers the worst-case bound only when an invariant forces it to stop early on every input, or limits total steps across all outer iterations.

## Monotonic two pointers

A `while` loop nested inside a `for` loop is not automatically `O(n^2)`. If the inner index moves only in one direction and never resets, the total work across the entire run is `O(n)`.

Consider finding the longest contiguous subarray of non-negative integers whose sum is at most `limit`. We expand the right end `r` by `1` each outer step, and advance the left end `l` while `sum > limit`.

```cpp run
#include <algorithm>
#include <iostream>
#include <vector>

int main() {
    std::vector<int> a{2, 1, 5, 1, 3, 2};
    int limit = 6;
    int l = 0, sum = 0, best = 0, inner_steps = 0;
    for (int r = 0; r < static_cast<int>(a.size()); ++r) {
        sum += a[r];
        while (sum > limit) {
            sum -= a[l++];
            ++inner_steps;
        }
        best = std::max(best, r - l + 1);
    }
    std::cout << best << ' ' << inner_steps << '\n'; //> 3 3
}
```

| `r` | Added `a[r]` | `while` steps | Final `l` | Window sum | `best` |
|---|---|---|---|---|---|
| 0 | 2 | 0 | 0 | 2 | 1 |
| 1 | 1 | 0 | 0 | 3 | 2 |
| 2 | 5 | 1 | 1 | 6 | 2 |
| 3 | 1 | 1 | 2 | 6 | 2 |
| 4 | 3 | 1 | 3 | 4 | 2 |
| 5 | 2 | 0 | 3 | 6 | 3 |

The inner `while` can execute `n` times during a single outer step (for instance if `a[r]` is large after many small elements). Across all `n` outer steps, however, `l` starts at `0`, only increases, and never exceeds `r + 1 <= n`. Therefore `l` advances at most `n` times in total, giving at most `2n` pointer moves: `O(n)` overall, or `O(1)` amortized per element.

Monotonicity depends on `a[i] >= 0`. If negative numbers were allowed, shrinking `[l, r]` could increase `sum` and `l` could no longer stay monotonic.

## Hidden loops

A single statement with no `for` or `while` can hide an `O(n)` scan or copy. Inside a loop of `n` steps, it turns linear code into `O(n^2)`.

**`std::strlen` in a loop condition.** `std::strlen` walks from the pointer until `'\0'` (`O(len)`). When the loop modifies characters in the array, the compiler cannot assume the null terminator stays in place and must re-scan on every iteration.

```cpp run
#include <cstddef>
#include <iostream>

std::size_t measured_strlen(const char *s, int &ops) {
    std::size_t n = 0;
    while (s[n] != '\0') {
        ++n;
        ++ops;
    }
    ++ops; // checks the terminating '\0'
    return n;
}

int main() {
    char s[] = "abracadabra"; // length 11
    int ops_bad = 0, ops_good = 0;
    for (std::size_t i = 0; i < measured_strlen(s, ops_bad); ++i)
        if (s[i] == 'a') s[i] = 'b';
    const std::size_t n = measured_strlen(s, ops_good);
    for (std::size_t i = 0; i < n; ++i)
        if (s[i] == 'b') s[i] = 'a';
    std::cout << ops_bad << ' ' << ops_good << '\n'; //> 144 12
}
```

> [cpp] Cache `std::strlen(s)` before the loop or test `s[i] != '\0'` directly. For `std::string`, `.size()` is guaranteed `O(1)` in C++20 because the length is stored as a field.

**`std::memmove` and front shifts.** Calling `v.erase(v.begin())` or `v.insert(v.begin(), x)` on a `std::vector` shifts every trailing element by one slot. For trivial types like `int`, `std::vector` calls `std::memmove` to copy the tail.

```mem
0x100 | v[0] | 20 | overwritten by v[1]
0x104 | v[1] | 30 | overwritten by v[2]
0x108 | v[2] | 40 | overwritten by v[3]
0x10c | v[3] | 40 | old tail; size drops to 3
```

Erasing from the front `n` times shifts `(n - 1) + (n - 2) + ... + 0 = n(n - 1) / 2` elements. Even though AVX2 `std::memmove` on x86-64 runs at ~20–40 GB/s, `100,000` front erases on `100,000` `int`s still move `20` GB (`~0.5–1.0` s), whereas `pop_back()` takes under `1` ms.

```cpp run
#include <iostream>
#include <vector>

struct Tracked {
    static inline int moves = 0;
    int val;
    explicit Tracked(int v) : val(v) {}
    Tracked(const Tracked &) = default;
    Tracked(Tracked &&o) noexcept : val(o.val) { ++moves; }
    Tracked &operator=(Tracked &&o) noexcept { val = o.val; ++moves; return *this; }
};

int main() {
    std::vector<Tracked> v;
    v.reserve(8);
    for (int i = 0; i < 8; ++i) v.emplace_back(i);
    Tracked::moves = 0;
    while (!v.empty()) v.erase(v.begin());
    std::cout << Tracked::moves << '\n'; //> 28
}
```

**String concatenation.** Writing `s = s + c` builds a new string of length `k + 1` by copying all `k` existing characters. Repeated `n` times, it copies `0 + 1 + ... + (n - 1) = Theta(n^2)` bytes. Writing `s += c` (or `s.push_back(c)`) appends in place and doubles capacity when full, taking `O(n)` total (`O(1)` amortized per character).

```cpp
std::string bad, good;
for (int i = 0; i < n; ++i) bad = bad + 'x'; // O(n^2) total copies
for (int i = 0; i < n; ++i) good += 'x';      // O(n) total copies
```

Other common hidden loops in C++20:

| Expression | Hidden work | Fix |
|---|---|---|
| `void f(std::vector<int> v)` in a loop | `O(n)` copy per call | Pass `const std::vector<int> &v` |
| `std::find` / `std::count` in a loop | `O(n)` linear scan | Pre-index with `std::unordered_map` or sort |
| `v == w` on `std::vector` or `std::string` | `O(min(|v|, |w|))` compare | Compare hashes or avoid inside loops |
| `v.insert(v.begin(), x)` in a loop | `O(n)` shift per insert | `push_back` then `std::reverse`, or `std::deque` |

## What to put in your notes

- Sequential loops add (`O(n + m)`), independent nested loops multiply (`O(nm)`), and triangular loops `j < i` sum to `n(n - 1) / 2 = Theta(n^2)`.
- Multiplying or dividing the loop variable by `b > 1` runs `O(log n)` steps; avoid `x = 0` and signed `int` overflow.
- Harmonic sum `n/1 + n/2 + ... + n/n = n * H_n = Theta(n log n)`.
- Square-root loops run `O(sqrt(n))`; write `i <= n / i` instead of `i * i <= n` (overflow) or `i <= std::sqrt(n)` (float precision).
- Early exits change best case, not worst case, unless an invariant bounds total steps.
- Two monotonic pointers inside nested `for`/`while` loops move at most `2n` times total (`O(n)`).
- Watch for hidden `O(n)` calls inside loops: `std::strlen`, `v.erase(v.begin())` / `std::memmove`, `s = s + c`, and pass-by-value containers.
