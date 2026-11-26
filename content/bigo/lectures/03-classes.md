# Growth classes and what fits in a second

A modern x86-64 CPU core runs at 3 to 4 GHz, which is 3 to 4 billion clock cycles per second. A tight sequential loop of simple integer additions can retire roughly `10^9` operations per second, while realistic loops with branches, divisions, and memory lookups run closer to `10^8` operations per second. Knowing the growth class of an algorithm lets you predict before coding whether it finishes in milliseconds or times out.

## Constant and logarithmic time: O(1) and O(log n)

`O(1)` means a fixed amount of work independent of the input size `n`. Examples are arithmetic, indexing into a `std::vector`, `std::vector::push_back` on average, and average lookup in `std::unordered_map`. On x86-64 these take from under 1 ns (register math) to a few tens of nanoseconds (a hash table lookup).

`O(log n)` cuts the remaining problem size by a constant factor at each step, usually 2. Binary search, `std::set` and `std::map` lookups, `std::priority_queue` pushes, and Euclidean `std::gcd` all run in `O(log n)`. Base-2 logarithm grows slowly: `log2(10^6)` is about 20, `log2(10^9)` is about 30, and `log2(10^18)` is about 60. Even at `n = 10^18`, sixty iterations take well under a microsecond.

```cpp run
#include <cstdint>
#include <iostream>
#include <vector>

int binary_search_steps(const std::vector<int>& a, int target) {
    int lo = 0, hi = static_cast<int>(a.size()) - 1, steps = 0;
    while (lo <= hi) {
        ++steps;
        int mid = lo + (hi - lo) / 2;
        if (a[mid] == target) return steps;
        if (a[mid] < target) lo = mid + 1;
        else hi = mid - 1;
    }
    return steps;
}

int main() {
    std::vector<int> a(1'000'000);
    for (int i = 0; i < 1'000'000; ++i) a[i] = i;
    std::int64_t n = static_cast<std::int64_t>(a.size());
    std::int64_t sum = n * (n - 1) / 2;            // O(1): 3 arithmetic ops
    int steps = binary_search_steps(a, 2'000'000); // O(log n): 20 steps
    std::cout << sum << ' ' << steps << '\n'; //> 499999500000 20
}
```

## Sublinear, linear, and linearithmic: O(sqrt n), O(n), O(n log n)

`O(sqrt n)` appears in number theory (trial division, enumerating divisors) and square-root decomposition, where an array of size `n` is split into blocks of size `sqrt(n)`. When `n = 10^12`, `sqrt(n) = 10^6`, which takes a few milliseconds. At `n = 10^16`, `sqrt(n) = 10^8`, which approaches the 1-second limit.

```cpp run
#include <cstdint>
#include <iostream>

int count_divisors(std::int64_t n) {
    int cnt = 0;
    for (std::int64_t i = 1; i * i <= n; ++i) {
        if (n % i == 0) {
            cnt += (i * i == n) ? 1 : 2;
        }
    }
    return cnt;
}

int main() {
    std::cout << count_divisors(36) << ' ' << count_divisors(1'000'000'007) << '\n'; //> 9 2
}
```

`O(n)` visits each element a constant number of times: prefix sums, two pointers, `std::minmax_element`, and `std::accumulate`. A sequential `O(n)` scan over a `std::vector<int>` handles `n = 10^8` in roughly 0.05 to 0.2 seconds at `-O2`.

`O(n log n)` is the standard complexity of comparison sorting (`std::sort`, `std::stable_sort`), sweep-line algorithms, and `n` operations on a `std::set` or `std::priority_queue`. For `n = 10^6`, `n * log2(n)` is about `2 * 10^7` comparisons; `std::sort` on `10^6` random `int` values finishes in roughly 50 to 80 ms on x86-64.

```cpp run
#include <algorithm>
#include <cstddef>
#include <iostream>
#include <vector>

int main() {
    std::vector<int> a{14, 3, 27, 8, 19, 10};
    auto [lo, hi] = std::minmax_element(a.begin(), a.end()); // O(n)
    int range = *hi - *lo;

    std::sort(a.begin(), a.end());                           // O(n log n)
    int min_gap = a[1] - a[0];
    for (std::size_t i = 2; i < a.size(); ++i) {
        min_gap = std::min(min_gap, a[i] - a[i - 1]);
    }
    std::cout << range << ' ' << min_gap << '\n'; //> 24 2
}
```

## Quadratic, cubic, and exponential: O(n^2), O(n^3), O(2^n), O(n!)

`O(n^2)` inspects all pairs `(i, j)` or fills an `n` by `n` table. At `n = 10^4`, `n^2 = 10^8` fits in a second if the inner loop is simple. At `n = 10^5`, `n^2 = 10^10`, which takes tens of seconds and fails a 1-second limit.

```cpp run
#include <cstddef>
#include <iostream>
#include <vector>

int main() {
    std::vector<int> a{5, 2, 6, 1, 3};
    int inversions = 0;
    for (std::size_t i = 0; i < a.size(); ++i) {
        for (std::size_t j = i + 1; j < a.size(); ++j) {
            if (a[i] > a[j]) ++inversions;
        }
    }
    std::cout << inversions << '\n'; //> 6
}
```

`O(n^3)` shows up in triple loops such as naive `n` by `n` matrix multiplication and Floyd-Warshall all-pairs shortest paths. With `n = 500`, `n^3 = 1.25 * 10^8`, which finishes in under half a second when the inner loop is sequential in memory. At `n = 1000`, `n^3 = 10^9`, which pushes past 1 second unless heavily optimized.

```cpp run
#include <algorithm>
#include <iostream>
#include <vector>

int main() {
    const int INF = 1'000'000'000;
    int n = 4;
    std::vector<std::vector<int>> d = {
        {0,   3,   INF, 7},
        {8,   0,   2,   INF},
        {5,   INF, 0,   1},
        {2,   INF, INF, 0}
    };
    for (int k = 0; k < n; ++k)
        for (int i = 0; i < n; ++i)
            for (int j = 0; j < n; ++j)
                d[i][j] = std::min(d[i][j], d[i][k] + d[k][j]);
    std::cout << d[0][3] << ' ' << d[1][3] << '\n'; //> 6 3
}
```

`O(2^n)` enumerates all subsets of `n` items. Since `2^20 = 1,048,576` and `2^25 = 33,554,432`, pure `O(2^n)` fits up to `n = 25`. If each subset requires an `O(n)` inner loop (`O(n * 2^n)`), the practical limit drops to `n <= 20` (`20 * 2^20 ≈ 2.1 * 10^7`).

```cpp run
#include <iostream>
#include <vector>

int main() {
    std::vector<int> w{3, 5, 7, 10};
    int n = static_cast<int>(w.size());
    int ways = 0;
    for (int mask = 0; mask < (1 << n); ++mask) {
        int sum = 0;
        for (int i = 0; i < n; ++i) {
            if (mask & (1 << i)) sum += w[i];
        }
        if (sum == 10) ++ways;
    }
    std::cout << ways << '\n'; //> 2
}
```

`O(n!)` tries every ordering of `n` elements, for instance via `std::next_permutation`. Factorials explode faster than powers of two: `10! = 3,628,800`, `11! = 39,916,800`, and `12! = 479,001,600`. With `O(n)` work per permutation, `n <= 10` is safe and `n = 12` already times out.

```cpp run
#include <algorithm>
#include <iostream>
#include <vector>

int main() {
    std::vector<int> p{1, 2, 3, 4};
    int count = 0;
    do {
        if (p[0] < p[3]) ++count;
    } while (std::next_permutation(p.begin(), p.end()));
    std::cout << count << '\n'; //> 12
}
```

## What fits in one second

Assuming a budget of `10^8` to `10^9` simple operations per second on one modern x86-64 core compiled with `-O2`:

| Complexity | Safe `n` for 1 s | Approximate ops | Typical example |
|---|---|---|---|
| `O(1)` | any | 1 – 50 | formula, array index, hash lookup |
| `O(log n)` | `10^18`+ | `<= 60` | binary search, `std::set` lookup, `std::gcd` |
| `O(sqrt n)` | `10^14` – `10^16` | `10^7` – `10^8` | trial division, block decomposition |
| `O(n)` | `10^7` – `10^8` | `10^7` – `10^8` | linear scan, prefix sums, two pointers |
| `O(n log n)` | `10^6` – `5 * 10^6` | `2 * 10^7` – `10^8` | `std::sort`, sweep line, heap loop |
| `O(n^2)` | `5 * 10^3` – `2 * 10^4` | `2.5 * 10^7` – `4 * 10^8` | all pairs, 2D table DP |
| `O(n^3)` | `400` – `800` | `6.4 * 10^7` – `5.1 * 10^8` | Floyd-Warshall, matrix multiply |
| `O(2^n)` | `20` – `25` | `10^6` – `3.3 * 10^7` | bitmask subsets (`n <= 20` if `O(n * 2^n)`) |
| `O(n!)` | `10` – `11` | `3.6 * 10^6` – `4.0 * 10^7` | `std::next_permutation`, brute-force TSP |

> [note] Why the range `10^8` to `10^9`? A tight sequential loop with no branches can be vectorized by GCC (`-O2` / `-O3`) and approach `10^9` simple integer ops/s. Loops with unpredictable `if` branches, integer division, or random memory access sit closer to `10^7`–`10^8` ops/s.

## Reading problem limits to choose an algorithm

Input constraints in a problem statement are a strong hint about the intended time complexity:

- `n <= 10`: `O(n!)` or `O(n * 2^n)` is allowed.
- `n <= 20`: `O(2^n)` or `O(n * 2^n)` is expected; `n <= 40` points to meet-in-the-middle (`O(2^(n/2))`).
- `n <= 400`: `O(n^3)` fits comfortably.
- `n <= 5000`: `O(n^2)` (`2.5 * 10^7` ops) fits; `O(n^3)` (`1.25 * 10^11`) does not.
- `n <= 10^5` or `10^6`: `O(n)` or `O(n log n)` is required; `O(n^2)` (`10^10`–`10^12`) will time out.
- `n <= 10^9` or `10^18`: you need `O(sqrt n)` (for `n <= 10^14`), `O(log n)`, or `O(1)`.

Always check the number of test cases `T` and the time limit. If `T <= 10^4` and `n <= 10^5`, check whether the statement guarantees `sum of n <= 10^5`. If it does, `O(n log n)` total works; if every test can have `n = 10^5`, `T * n = 10^9`, so each test needs `O(log n)` or `O(1)` after shared precomputation.

## Why constants still matter

Asymptotic notation hides constant factors, yet two `O(n)` algorithms on the same machine can differ in speed by 20x or more.

First, instructions are not equal. On x86-64, 64-bit integer addition takes 1 cycle and the CPU can execute three or four independent additions per cycle. A 64-bit integer division (`idiv`) takes 10 to 20+ cycles and cannot be pipelined at one per cycle.

Second, memory access dominates arithmetic. A CPU cache line on x86-64 is 64 bytes (16 `int`s). Accessing L1 cache takes about 1 ns (4 cycles), L2 about 4 ns, L3 about 15–20 ns, and a main-memory (DRAM) miss takes 60–100 ns (200–350 cycles). Iterating through a `std::vector<int>` streams sequential cache lines via the hardware prefetcher. Traversing a `std::list<int>` or `std::set<int>` chases pointers across scattered heap allocations, causing a cache miss on almost every step.

```mem
0x1000 | v[0]  | 10              | 4 bytes, loaded with 64-byte cache line
0x1004 | v[1]  | 20              | next element, already in L1 cache
0x1008 | v[2]  | 30              | hardware prefetcher streams ahead
0x4a20 | node0 | {links, 10}     | separate heap allocation in std::set
0x9f80 | node1 | {links, 20}     | distant address, likely DRAM miss (~80 ns)
```

> [cpp] `std::unordered_map` and `std::vector` both have `O(1)` lookup, but `std::unordered_map` hashes the key, computes a bucket index with division/modulo, and chases pointers across heap nodes. For dense integer keys in `0..10^6`, indexing a `std::vector` is often 10x to 30x faster and uses far less memory.

## Overflow of 32-bit counters

On x86-64 Linux, `int` is 32 bits wide with a maximum value of `2,147,483,647` (`~2.14 * 10^9`). That limit is smaller than the work an `O(n^2)` loop can do in one second, and far smaller than sums of `O(n)` inputs:

- For `n = 100'000`, the number of pairs `n * (n - 1) / 2` is `4,999,950,000`, which exceeds `2^31 - 1`.
- For `n = 100'000` elements each up to `10^9`, their sum reaches `10^14`.

```cpp run ub
#include <iostream>

int main() {
    int n = 100'000;
    int pairs = n * (n - 1) / 2; // 10^10 overflows 32-bit signed int
    std::cout << pairs << '\n';
}
```

> [ub] Signed integer overflow in C++ is undefined behavior, not modular wraparound. At `-O2`, GCC assumes signed `int` never overflows and may eliminate checks or miscompile loops; under UBSan the program aborts. Cast at least one operand to `std::int64_t` (max `~9.22 * 10^18`) before multiplying. Writing `std::int64_t x = a * b;` where `a` and `b` are `int` still overflows before the assignment.

```cpp run
#include <cstdint>
#include <iostream>

int main() {
    int n = 100'000;
    std::int64_t pairs = static_cast<std::int64_t>(n) * (n - 1) / 2;
    std::int64_t total = 0;
    for (int i = 0; i < n; ++i) total += 1'000'000'000;
    std::cout << pairs << ' ' << total << '\n'; //> 4999950000 100000000000000
}
```

## What to put in your notes

- Budget on one x86-64 core: `10^8` to `10^9` simple operations per second depending on branches, division, and cache misses.
- Safe `n` for 1 s: `O(log n)` up to `10^18`+, `O(sqrt n)` up to `10^16`, `O(n)` up to `10^8`, `O(n log n)` up to `~2 * 10^6`, `O(n^2)` up to `~10^4`, `O(n^3)` up to `~500`, `O(2^n)` up to `20..25`, `O(n!)` up to `10..11`.
- Check both `T` and `sum of n` when reading multi-test limits.
- Why constants matter: `idiv` (~10–20 cycles) vs `add` (1 cycle); contiguous `std::vector` in 64-byte L1 cache lines (~1 ns) vs node-based `std::set`/`std::list` DRAM misses (~80 ns).
- `int` overflows past `2,147,483,647` (UB); cast to `std::int64_t` before multiplying or accumulating.
