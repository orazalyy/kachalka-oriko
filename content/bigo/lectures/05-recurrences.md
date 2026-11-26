# Recursion and recurrences

## Writing T(n) from code

A recursive function solves an input of size `n` by solving smaller inputs and combining the results. Its running time is a **recurrence relation** `T(n)`: the work of the recursive calls plus the non-recursive work `f(n)` in the current frame, anchored by a base case `T(1) = Θ(1)`.

To write `T(n)` from C++ code, count how many recursive calls execute, note their input sizes, and measure the work outside the calls:

```cpp run
#include <iostream>
#include <vector>

int bsearch(const std::vector<int> &a, int lo, int hi, int x, int &steps) {
    if (lo > hi) return -1;
    steps++;
    int mid = lo + (hi - lo) / 2;
    if (a[mid] == x) return mid;
    if (a[mid] > x) return bsearch(a, lo, mid - 1, x, steps);
    return bsearch(a, mid + 1, hi, x, steps);
}

int main() {
    std::vector<int> a(1024);
    for (int i = 0; i < 1024; ++i) a[i] = i * 2;
    int steps = 0;
    int idx = bsearch(a, 0, static_cast<int>(a.size()) - 1, 2047, steps);
    std::cout << idx << ' ' << steps << '\n'; //> -1 11
}
```

At most one recursive branch runs, on half the range, after `O(1)` work: `T(n) = T(n / 2) + c`. Common code shapes map directly to recurrences:

- Linear recursion (1 call of size `n - 1`, `O(1)` work): `T(n) = T(n - 1) + c` -> `Θ(n)`.
- Binary search (1 call of size `n / 2`, `O(1)` work): `T(n) = T(n / 2) + c` -> `Θ(log n)`.
- Merge sort (2 calls of size `n / 2`, linear merge): `T(n) = 2T(n / 2) + cn` -> `Θ(n log n)`.
- Naive Fibonacci (2 calls of sizes `n - 1` and `n - 2`, `O(1)` add): `T(n) = T(n - 1) + T(n - 2) + c`.

When `f(n)` is smooth, `⌊n / 2⌋` and `⌈n / 2⌉` give the same bound as `n / 2`, so we omit the floor and ceiling brackets.

## Recursion trees

A **recursion tree** turns `T(n)` into a sum over depth levels. Each node holds only the non-recursive work of one call, and its children are the calls it spawns.

For merge sort, `T(n) = 2T(n / 2) + cn`:

```text
Level 0:            cn                  1 node   -> cn
                  /    \
Level 1:      cn/2      cn/2            2 nodes  -> cn
             /   \      /   \
Level 2:  cn/4  cn/4  cn/4  cn/4        4 nodes  -> cn
...
Level h:   c     c  ...   c             n leaves -> cn
```

Each level halves the subproblem size and doubles the node count, so every level sums to `cn`. The size reaches `1` when `n / 2^h = 1`, giving `h = log_2 n`. Summing `h + 1` levels yields `cn(log_2 n + 1) = Θ(n log n)`.

```cpp run
#include <iostream>
#include <vector>

void msort(std::vector<int> &a, std::vector<int> &tmp, int l, int r,
           int depth, std::vector<int> &level_work) {
    if (r - l <= 1) return;
    int m = l + (r - l) / 2;
    msort(a, tmp, l, m, depth + 1, level_work);
    msort(a, tmp, m, r, depth + 1, level_work);
    level_work[depth] += r - l;
    int i = l, j = m, k = l;
    while (i < m && j < r) tmp[k++] = (a[i] <= a[j]) ? a[i++] : a[j++];
    while (i < m) tmp[k++] = a[i++];
    while (j < r) tmp[k++] = a[j++];
    for (int p = l; p < r; ++p) a[p] = tmp[p];
}

int main() {
    std::vector<int> a{8, 3, 7, 1, 5, 2, 6, 4};
    std::vector<int> tmp(a.size()), level_work(3, 0);
    msort(a, tmp, 0, static_cast<int>(a.size()), 0, level_work);
    std::cout << level_work[0] << ' ' << level_work[1] << ' ' << level_work[2] << '\n'; //> 8 8 8
    std::cout << a[0] << ' ' << a[7] << '\n'; //> 1 8
}
```

Every recursion tree has one of three level-sum shapes:

- **Top-heavy:** level sums shrink geometrically; the root `f(n)` dominates.
- **Balanced:** every level does comparable work; total work is `(level work) · (depth)`.
- **Bottom-heavy:** level sums grow geometrically; the leaves dominate.

## The master theorem

The **master theorem** solves divide-and-conquer recurrences of the form `T(n) = a · T(n / b) + f(n)` where `a ≥ 1`, `b > 1`, and `f(n) > 0` for large `n`.

The tree has depth `log_b n` and `a^(log_b n) = n^(log_b a)` leaves. Comparing the root work `f(n)` against the leaf count `n^(log_b a)` gives three cases:

| Case | Condition on `f(n)` vs `n^(log_b a)` | Winner | Solution `T(n)` |
|---|---|---|---|
| Case 1 | `f(n) = O(n^(log_b a - ε))` for some `ε > 0` | Leaves | `Θ(n^(log_b a))` |
| Case 2 | `f(n) = Θ(n^(log_b a) · log^k n)` for `k ≥ 0` | Balanced | `Θ(n^(log_b a) · log^(k+1) n)` |
| Case 3 | `f(n) = Ω(n^(log_b a + ε))` and `a · f(n / b) ≤ c · f(n)` (`c < 1`) | Root | `Θ(f(n))` |

> [note] In Cases 1 and 3 the gap must be **polynomial** (`n^ε` for some constant `ε > 0`), not just a `log n` factor. The extra condition `a · f(n / b) ≤ c · f(n)` in Case 3 is the **regularity condition**; it ensures the root work shrinks geometrically down the tree.

Five examples cover all three cases:

- **Binary search:** `T(n) = T(n / 2) + Θ(1)`. `a = 1, b = 2`, so `n^(log_2 1) = n^0 = 1`. `f(n) = Θ(1)` matches Case 2 (`k = 0`): `Θ(log n)`.
- **Merge sort:** `T(n) = 2T(n / 2) + Θ(n)`. `a = 2, b = 2`, so `n^(log_2 2) = n`. `f(n) = Θ(n)` matches Case 2 (`k = 0`): `Θ(n log n)`.
- **Karatsuba multiplication:** Splitting two `n`-digit integers into halves `x = x_1 B + x_0` and `y = y_1 B + y_0` naively requires 4 half-size products (`T(n) = 4T(n / 2) + Θ(n) -> Θ(n^2)`). Computing `(x_1 + x_0)(y_1 + y_0) - x_1 y_1 - x_0 y_0` yields the cross term with only **3** recursive multiplications: `T(n) = 3T(n / 2) + Θ(n)`. Here `n^(log_2 3) ≈ n^1.585`, and `f(n) = Θ(n) = O(n^(1.585 - 0.5))`, so Case 1 gives `Θ(n^(log_2 3)) ≈ Θ(n^1.585)`.
- **Matrix multiplication:** Block-splitting `n × n` matrices into `(n / 2) × (n / 2)` quadrants takes 8 recursive multiplications and `Θ(n^2)` additions: `T(n) = 8T(n / 2) + Θ(n^2)`. Since `n^(log_2 8) = n^3`, Case 1 gives `Θ(n^3)`. Strassen's algorithm cuts the 8 block products to 7 (at the cost of 18 additions/subtractions): `T(n) = 7T(n / 2) + Θ(n^2)`, so Case 1 gives `Θ(n^(log_2 7)) ≈ Θ(n^2.807)`.
- **Case 3 example:** `T(n) = 2T(n / 2) + n^2`. `n^(log_2 2) = n`, `f(n) = n^2 = Ω(n^(1 + 1))`, and `2(n / 2)^2 = n^2 / 2 ≤ (1 / 2)n^2` holds with `c = 1 / 2`, so `T(n) = Θ(n^2)`.

```cpp run
#include <cstdint>
#include <iostream>

std::uint64_t pow10(int n) {
    std::uint64_t p = 1;
    while (n--) p *= 10;
    return p;
}

std::uint64_t karatsuba(std::uint64_t x, std::uint64_t y, int n, int &calls) {
    calls++;
    if (n <= 1) return x * y;
    int m = n / 2;
    std::uint64_t base = pow10(m);
    std::uint64_t x1 = x / base, x0 = x % base;
    std::uint64_t y1 = y / base, y0 = y % base;
    std::uint64_t z2 = karatsuba(x1, y1, m, calls);
    std::uint64_t z0 = karatsuba(x0, y0, m, calls);
    std::uint64_t z1 = karatsuba(x1 + x0, y1 + y0, m, calls) - z2 - z0;
    return z2 * base * base + z1 * base + z0;
}

int main() {
    int calls = 0;
    std::uint64_t prod = karatsuba(12345678, 87654321, 8, calls);
    std::cout << prod << ' ' << calls << '\n'; //> 1082152022374638 40
}
```

For `n = 8`, Karatsuba makes `(3^4 - 1) / 2 = 40` calls (`27` leaves) instead of `85` (`64` leaves). On x86-64, big-integer libraries still fall back to a flat schoolbook loop below roughly 32–128 machine words, where extra additions and calls cost more than the saved multiplications.

## Cases the master theorem does not cover

The master theorem requires fixed `a`, fixed `b`, and a polynomial gap in Cases 1 and 3. When a recurrence breaks these rules, fall back to a recursion tree or a variable change:

- **Subtraction instead of division:** `T(n) = T(n - 1) + n` sums `1 + 2 + ... + n = Θ(n^2)`. `T(n) = 2T(n - 1) + 1` doubles at each of `n` steps: `Θ(2^n)`.
- **Unequal subproblems:** `T(n) = T(n / 3) + T(2n / 3) + n`. Every full level sums to `≤ n` and the longest path has `log_(3/2) n` steps, giving `Θ(n log n)`.
- **Sub-polynomial gap:** `T(n) = 2T(n / 2) + n / log n`. Here `n / log n` is below `n`, not by `n^ε`, and `k = -1` fails Case 2 (`k ≥ 0`). Summing `n / (log_2 n - i)` across `i = 0 .. log_2 n - 1` gives `n · H_(log_2 n) = Θ(n log log n)`.
- **Non-constant reduction:** `T(n) = T(√n) + 1`. Substituting `n = 2^m` (`m = log_2 n`) gives `S(m) = S(m / 2) + 1 = Θ(log m) = Θ(log log n)`.

```cpp run
#include <cmath>
#include <cstdint>
#include <iostream>

int sqrt_rec(std::uint64_t n) {
    if (n <= 2) return 1;
    auto s = static_cast<std::uint64_t>(std::sqrt(static_cast<double>(n)));
    return 1 + sqrt_rec(s);
}

int main() {
    std::cout << sqrt_rec(std::uint64_t{1} << 32) << ' ' << sqrt_rec(std::uint64_t{1} << 16) << '\n'; //> 6 5
}
```

Squaring the input from `2^16` to `2^32` adds a single recursive step.

## Substitution and guessing

When no formula applies, draw a few tree levels to **guess** the bound, then verify it by **induction** (the substitution method).

Take `T(n) = T(n / 3) + T(2n / 3) + n`. Guess `T(n) ≤ c · n log_2 n` for a constant `c > 0` and all `n ≥ 2`:

`T(n) ≤ c(n / 3)log_2(n / 3) + c(2n / 3)log_2(2n / 3) + n`
`     = c · n log_2 n - c · n · ((1 / 3)log_2 3 + (2 / 3)log_2(3 / 2)) + n`

Because `(1 / 3)log_2 3 + (2 / 3)log_2(3 / 2) ≈ 0.918 > 0`, choosing `c ≥ 1 / 0.918 ≈ 1.09` makes the subtracted term at least `n`, proving `T(n) ≤ c · n log_2 n`.

Two rules keep substitution proofs honest:

1. **Carry an explicit constant `c`, never `O(·)`, into the induction step.** Replacing `O(·)` at each step can hide an increasing constant factor across levels.
2. **Subtract a lower-order term if the inequality misses by a constant.** For `T(n) = 2T(n / 2) + 1`, guessing `T(n) ≤ c · n` gives `2c(n / 2) + 1 = c · n + 1`, which fails. Strengthening the guess to `T(n) ≤ c · n - d` (`d ≥ 1`) gives `2(c(n / 2) - d) + 1 = c · n - 2d + 1 ≤ c · n - d`.

## Exponential recursion and memoization

Branching that subtracts small constants instead of dividing causes exponential blowup:

```cpp run
#include <cstdint>
#include <iostream>

std::int64_t fib_naive(int n, std::int64_t &calls) {
    calls++;
    if (n <= 1) return n;
    return fib_naive(n - 1, calls) + fib_naive(n - 2, calls);
}

int main() {
    std::int64_t calls = 0;
    std::int64_t val = fib_naive(10, calls);
    std::cout << val << ' ' << calls << '\n'; //> 55 177
}
```

From `T(n) = T(n - 1) + T(n - 2) + c` and `T(n - 2) ≤ T(n - 1)`, we get `2T(n - 2) < T(n) < 2T(n - 1)`, placing `T(n)` between `2^(n/2)` and `2^n`. The exact call count is `2F(n + 1) - 1 = Θ(φ^n)`, where `φ = (1 + √5) / 2 ≈ 1.618`. On a 3–4 GHz x86-64 core (~2–3 ns per uninlined call), `fib_naive(45)` makes `3,672,623,805` calls (several seconds) and `fib_naive(50)` makes `40,730,022,147` calls (over a minute).

The tree repeats the same work across `Θ(φ^n)` nodes even though there are only `n + 1` distinct arguments `0 .. n`. **Memoization** caches each result so every subproblem runs its body once:

```cpp run
#include <cstdint>
#include <iostream>
#include <vector>

std::int64_t fib_memo(int n, std::vector<std::int64_t> &memo, std::int64_t &calls) {
    calls++;
    if (n <= 1) return n;
    if (memo[n] != -1) return memo[n];
    return memo[n] = fib_memo(n - 1, memo, calls) + fib_memo(n - 2, memo, calls);
}

int main() {
    int n = 50;
    std::vector<std::int64_t> memo(n + 1, -1);
    std::int64_t calls = 0;
    std::int64_t val = fib_memo(n, memo, calls);
    std::cout << val << ' ' << calls << '\n'; //> 12586269025 99
}
```

Each entry `memo[2..n]` is computed once and hit once from above, giving `2n - 1` calls (`99` for `n = 50`, under 1 microsecond) and `Θ(n)` time and space.

> [cpp] Use `std::vector` for memoization when keys are dense integers `0 .. n` (one contiguous allocation, ~1 ns per lookup). Use `std::unordered_map` (~20–50 ns per lookup, one heap allocation per entry) only for sparse states such as bitmasks or strings.

## Recursion depth and stack limits

Every active call keeps a **stack frame** holding its return address (8 bytes on x86-64), saved registers, and local variables, aligned to 16 bytes by the System V AMD64 ABI.

```mem
0x7fffffffe040 | sum(3) frame | n = 3, ret = main+0x18 | 32-byte frame (16-byte aligned)
0x7fffffffe020 | sum(2) frame | n = 2, ret = sum+0x1f  | rsp moves down by 32 bytes
0x7fffffffe000 | sum(1) frame | n = 1, ret = sum+0x1f  | waiting for sum(0) to return
0x7fffffffdfe0 | sum(0) frame | n = 0, ret = sum+0x1f  | base case; unwinds upward
```

On x86-64 Linux, the default stack limit (`ulimit -s`) is **8 MiB** (`8,388,608` bytes). A small recursive function takes 16 to 48 bytes per frame; at 32 bytes per frame, roughly 262,000 active calls hit the guard page and crash with `SIGSEGV`.

```cpp
// Works for n = 1000; crashes with SIGSEGV for n = 1'000'000 on an 8 MiB stack:
long long bad_sum(int n) {
    if (n <= 0) return 0;
    return n + bad_sum(n - 1);   // addition runs AFTER the recursive call returns
}
```

> [cpp] At `-O2` or `-O3`, GCC applies **tail-call optimization** (replacing `call` with `jmp` for `O(1)` stack) only when the recursive call is the final action and no local destructor runs after it. C++ does not guarantee tail-call optimization, and `-O0` disables it.

When recursion depth can pass ~`10^5` (such as DFS on a chain of `10^6` vertices), move the stack to the heap with `std::vector`:

```cpp run
#include <cstdint>
#include <iostream>
#include <vector>

std::int64_t deep_dfs_sum(int n) {
    std::vector<int> stk{0};
    std::int64_t sum = 0;
    while (!stk.empty()) {
        int u = stk.back();
        stk.pop_back();
        sum += u;
        if (u + 1 < n) stk.push_back(u + 1);
    }
    return sum;
}

int main() {
    std::cout << deep_dfs_sum(1'000'000) << '\n'; //> 499999500000
}
```

## What to put in your notes

- Translating code into `T(n) = a T(n / b) + f(n)`.
- Recursion trees: level sums for top-heavy, balanced, and bottom-heavy recurrences.
- Master theorem: the three cases (`f(n)` vs `n^(log_b a)`), polynomial gaps, and regularity.
- Benchmarks: binary search `Θ(log n)`, merge sort `Θ(n log n)`, Karatsuba `Θ(n^1.585)`, Strassen `Θ(n^2.807)`.
- Outside the theorem: `T(n - 1) + n`, `T(n / 3) + T(2n / 3) + n`, `2T(n / 2) + n / log n`, `T(√n) + 1`.
- Substitution: keep an explicit constant `c` and subtract a lower-order term when needed.
- Memoization: `Θ(φ^n)` -> `Θ(n)` (`std::vector` for dense integer states).
- Stack limits: 8 MiB on x86-64 Linux (~`10^5` frames); use an explicit `std::vector` stack for deep inputs.
