# Techniques that change the complexity

Every major speedup comes from removing repeated work, pruning impossible states, or trading memory for time. On x86-64 Linux, C++ executes roughly `10^8` simple operations per second, so dropping from `O(n^2)` to `O(n log n)` at `n = 10^5` turns a 100-second scan into roughly 10 milliseconds.

## Precomputation and prefix sums

When queries ask repeatedly about static data, compute partial aggregates once up front. A prefix sum array stores `pref[i]` as the sum of `a[0..i)`, answering any range sum `[l, r)` in `O(1)` instead of `O(n)`.

```mem
0x00 | pref[0] |  0 | sentinel for l = 0
0x08 | pref[1] |  3 | a[0]
0x10 | pref[2] |  2 | a[0] + a[1]
0x18 | pref[3] |  6 | sum on [0, 3)
0x20 | pref[4] |  7 | sum on [0, 4)
```

```cpp run
#include <iostream>
#include <vector>

int main() {
    std::vector<int> a{3, -1, 4, 1, 5, 9};
    std::vector<long long> pref(a.size() + 1, 0);
    for (std::size_t i = 0; i < a.size(); ++i) pref[i + 1] = pref[i] + a[i];
    auto sum = [&](std::size_t l, std::size_t r) { return pref[r] - pref[l]; };
    std::cout << sum(1, 4) << ' ' << sum(0, 6) << '\n'; //> 4 21
}
```

For `n = 10^5` and `q = 10^5`, scanning per query does `~5 * 10^9` additions (`~2 s`); prefix sums do `10^5` additions up front and `10^5` subtractions (`< 1 ms`). Difference arrays invert the pattern: apply range additions in `O(1)` via `diff[l] += v; diff[r] -= v;`, then run one `O(n)` prefix pass to materialize the array. Both require `O(n)` extra memory and lose to dynamic structures when updates and queries interleave.

## Sorting first

Unordered arrays force `O(n^2)` pair scans or `O(n)` searches. `std::sort` runs in `O(n log n)` time: roughly `15 ms` for `10^6` `int`s on x86-64, in place and cache-friendly.

```cpp run
#include <algorithm>
#include <iostream>
#include <limits>
#include <vector>

int main() {
    std::vector<int> a{19, 4, 11, 8, 25, 13};
    std::sort(a.begin(), a.end());
    int best = std::numeric_limits<int>::max();
    for (std::size_t i = 1; i < a.size(); ++i) {
        best = std::min(best, a[i] - a[i - 1]);
    }
    std::cout << best << '\n'; //> 2
}
```

Once sorted, equal keys are adjacent, duplicates collapse in one linear pass, and `std::lower_bound` answers membership or predecessor queries in `O(log n)` (~20 comparisons for `n = 10^6`). Interval problems follow the same pattern: sort endpoints and sweep left to right in `O(n log n)` rather than testing all `O(n^2)` pairs.

## Hashing

A hash table trades `O(n)` memory and key ordering for expected `O(1)` lookup, cutting pair matching and frequency counting from `O(n^2)` or `O(n log n)` to expected `O(n)`.

```cpp run
#include <iostream>
#include <unordered_map>
#include <vector>

int main() {
    std::vector<int> a{2, 7, 11, 2, 7};
    int target = 9;
    std::unordered_map<int, int> seen;
    seen.reserve(a.size());
    long long pairs = 0;
    for (int x : a) {
        if (auto it = seen.find(target - x); it != seen.end()) pairs += it->second;
        ++seen[x];
    }
    std::cout << pairs << '\n'; //> 4
}
```

> [note] `std::unordered_map` allocates one heap node per entry and chases pointers, costing `~30-60 ns` per lookup versus `~1 ns` for array indexing. In GCC's `libstdc++`, `std::hash<int>` is the identity function, so adversarial inputs (multiples of the prime bucket count) degrade lookups to `O(n^2)`. Call `reserve(n)` to prevent rehashes, and pass a 64-bit mixer such as `splitmix64` when inputs can be crafted.

## Two pointers and sliding windows

Testing every subarray `[l, r]` takes `O(n^2)` time. When advancing `r` only increases (or preserves) a tracked metric and advancing `l` only decreases it, `l` never needs to move backward. Each index advances at most `n` times, giving `O(n)` total time.

```cpp run
#include <algorithm>
#include <iostream>
#include <vector>

int main() {
    std::vector<int> a{2, 3, 1, 2, 4, 3};
    int target = 7;
    std::size_t l = 0, best = a.size() + 1;
    long long win = 0;
    for (std::size_t r = 0; r < a.size(); ++r) {
        win += a[r];
        while (win >= target) {
            best = std::min(best, r - l + 1);
            win -= a[l++];
        }
    }
    std::cout << (best <= a.size() ? best : 0) << '\n'; //> 2
}
```

At `n = 2 * 10^5`, two pointers touch each element at most twice (`~0.4 ms`), whereas checking all pairs visits `2 * 10^10` subarrays (`~20 s`). The constraint is monotonicity: if `a` contains negative numbers, shrinking the window can increase the sum, so two pointers fails and you must switch to prefix sums with a hash table or balanced tree.

## Binary search on the answer

Instead of searching an array, search the answer space `[L, R]`. Whenever a feasibility predicate `ok(x)` is monotonic (`false` below the threshold and `true` at or above it), binary search invokes `ok` `ceil(log_2(R - L + 1))` times instead of `R - L + 1`.

```cpp run
#include <algorithm>
#include <iostream>
#include <numeric>
#include <vector>

int main() {
    std::vector<int> w{3, 2, 2, 4, 1, 4};
    int days = 3;
    auto ok = [&](long long cap) {
        int used = 1;
        long long cur = 0;
        for (int x : w) {
            if (cur + x > cap) { ++used; cur = 0; }
            cur += x;
        }
        return used <= days;
    };
    long long lo = *std::max_element(w.begin(), w.end());
    long long hi = std::accumulate(w.begin(), w.end(), 0LL);
    while (lo < hi) {
        long long mid = lo + (hi - lo) / 2;
        if (ok(mid)) hi = mid;
        else lo = mid + 1;
    }
    std::cout << lo << '\n'; //> 6
}
```

For `R = 10^9` and an `O(n)` check with `n = 10^5`, scanning every candidate needs `10^14` operations; binary search calls `ok` 30 times (`3 * 10^6` operations, `~3 ms`). Computing `lo + (hi - lo) / 2` avoids signed overflow, which is undefined behavior in C++.

## Divide and conquer

Split an input of size `n` into smaller halves, solve each recursively, and count or merge cross-boundary interactions in `O(n)` time. By the Master Theorem (`T(n) = 2T(n/2) + O(n)`), work drops from `O(n^2)` to `O(n log n)`.

```cpp run
#include <iostream>
#include <vector>

long long sort_count(std::vector<int> &a, std::vector<int> &tmp, int l, int r) {
    if (r - l <= 1) return 0;
    int m = l + (r - l) / 2;
    long long inv = sort_count(a, tmp, l, m) + sort_count(a, tmp, m, r);
    int i = l, j = m, k = l;
    while (i < m && j < r) {
        if (a[i] <= a[j]) tmp[k++] = a[i++];
        else { tmp[k++] = a[j++]; inv += m - i; }
    }
    while (i < m) tmp[k++] = a[i++];
    while (j < r) tmp[k++] = a[j++];
    for (int p = l; p < r; ++p) a[p] = tmp[p];
    return inv;
}

int main() {
    std::vector<int> a{4, 1, 3, 2}, tmp(a.size());
    std::cout << sort_count(a, tmp, 0, static_cast<int>(a.size())) << '\n'; //> 4
}
```

For `n = 10^5`, testing all pairs takes `5 * 10^9` comparisons (`~5 s`); merge sort does `~1.7 * 10^6` comparisons (`~8 ms`). Reusing one pre-allocated `tmp` vector avoids `O(n)` separate heap allocations across recursive calls.

## Meet in the middle

When `n` is around `36--44`, `O(2^n)` search is impossible: `2^40 ~ 1.1 * 10^12` states would run for hours. Splitting the input into two halves of size `n/2` enumerates `2^(n/2)` combinations on each side and pairs them via sorting or hashing in `O(2^(n/2) * n)` time.

```cpp run
#include <algorithm>
#include <iostream>
#include <vector>

std::vector<long long> all_sums(const int *p, int n) {
    std::vector<long long> s{0};
    s.reserve(1ULL << n);
    for (int i = 0; i < n; ++i) {
        std::size_t sz = s.size();
        for (std::size_t j = 0; j < sz; ++j) s.push_back(s[j] + p[i]);
    }
    return s;
}

int main() {
    std::vector<int> a{5, 11, 2, 18, 7, 13};
    int mid = static_cast<int>(a.size() / 2);
    auto left = all_sums(a.data(), mid);
    auto right = all_sums(a.data() + mid, static_cast<int>(a.size()) - mid);
    std::sort(right.begin(), right.end());
    long long target = 27;
    bool found = false;
    for (long long x : left) {
        if (std::binary_search(right.begin(), right.end(), target - x)) {
            found = true;
            break;
        }
    }
    std::cout << found << '\n'; //> 1
}
```

At `n = 40`, each half produces `2^20 = 1,048,576` sums (`8 MB` of `long long`), fitting in L3 cache and finishing in `~30 ms`. Calling `reserve(1ULL << n)` keeps `s` from reallocating while the inner loop reads `s[j]`.

## Monotonic stack and deque

Scanning `k` elements per window or searching backward for the nearest larger element costs `O(nk)` or `O(n^2)`. A monotonic stack or `std::deque` keeps only candidates that are not simultaneously older and worse, because any older, smaller element can never win once a newer, larger one arrives.

```cpp run
#include <deque>
#include <iostream>
#include <vector>

int main() {
    std::vector<int> a{4, 2, 7, 5, 1, 6};
    std::size_t k = 3;
    std::deque<std::size_t> dq;
    for (std::size_t i = 0; i < a.size(); ++i) {
        if (!dq.empty() && dq.front() + k <= i) dq.pop_front();
        while (!dq.empty() && a[dq.back()] <= a[i]) dq.pop_back();
        dq.push_back(i);
        if (i + 1 >= k) std::cout << (i + 1 > k ? " " : "") << a[dq.front()];
    }
    std::cout << '\n'; //> 7 7 7 6
}
```

Each index is pushed once and popped at most once, so `n = 10^6` elements take at most `2 * 10^6` operations (`~6 ms`) regardless of `k`. Store indices rather than values so expired items can be evicted from the front. When only one end pops (nearest greater or smaller element), use a `std::vector` as a stack for contiguous memory instead of `std::deque`.

## Sieve

Checking every integer up to `n` by `O(sqrt(n))` trial division performs `O(n sqrt(n))` divisions: for `n = 10^6`, roughly `3 * 10^8` integer divisions (`~1.5 s`, since `idiv` takes 15--25 cycles on x86-64). The Sieve of Eratosthenes marks multiples instead, running in `O(n log log n)` time with sequential writes and no division.

```cpp run
#include <cstdint>
#include <iostream>
#include <vector>

int main() {
    int n = 20;
    std::vector<std::uint8_t> is_prime(n + 1, 1);
    is_prime[0] = is_prime[1] = 0;
    for (long long p = 2; p * p <= n; ++p) {
        if (!is_prime[p]) continue;
        for (long long m = p * p; m <= n; m += p) is_prime[m] = 0;
    }
    int count = 0;
    for (int i = 2; i <= n; ++i) count += is_prime[i];
    std::cout << count << '\n'; //> 8
}
```

For `n = 10^6`, the inner loop executes `~ 2.3 * 10^6` byte writes (`~2 ms`). Starting at `p * p` skips smaller multiples already cleared by primes below `p`, and `long long` avoids signed overflow when `n > 46340`.

> [cpp] Prefer `std::vector<std::uint8_t>` over `std::vector<bool>`. At `n = 10^6` it uses `1 MB` instead of `125 KB`, but avoids bit-shifting and masking on every write.

## Square-root decomposition

When updates and queries interleave without a full `O(log n)` tree, split an array of size `n` into `ceil(n / B)` blocks of size `B ~ sqrt(n)` and store one aggregate per block. A point update edits one element and one block in `O(1)`; a range query scans at most `2B` boundary elements and `n/B` block summaries in `O(sqrt(n))`.

```cpp run
#include <iostream>
#include <vector>

int main() {
    std::vector<int> a{2, 5, 1, 4, 9, 3, 7, 6, 8};
    std::size_t n = a.size(), B = 3;
    std::vector<long long> block((n + B - 1) / B, 0);
    for (std::size_t i = 0; i < n; ++i) block[i / B] += a[i];

    auto add = [&](std::size_t i, int delta) {
        a[i] += delta;
        block[i / B] += delta;
    };
    auto query = [&](std::size_t l, std::size_t r) {
        long long res = 0;
        while (l < r && l % B != 0) res += a[l++];
        while (l + B <= r) { res += block[l / B]; l += B; }
        while (l < r) res += a[l++];
        return res;
    };

    std::cout << query(1, 8) << ' ';
    add(4, 10);
    std::cout << query(1, 8) << '\n'; //> 35 45
}
```

For `n = 10^5` and `B = 316`, each query reads at most `~950` integers sequentially (`~0.5 us`), so `10^5` queries finish in `~50 ms`. The same `B ~ sqrt(n)` threshold drives Mo's algorithm for `O((n + q)sqrt(n))` offline range queries and splitting values into light (`< sqrt(n)`) and heavy (`>= sqrt(n)`) cases.

## Picking a technique from the limits

The input bounds tell you what complexity fits in 1 second (`~10^8` simple operations). Find the target Big O from `n` and `q`, identify what the naive loop repeats, and pick the matching technique.

| Input bound | Target complexity | Candidate techniques |
|---|---|---|
| `n <= 20` | `O(2^n)` or `O(n!)` | brute force, bitmask DP |
| `n <= 40` | `O(2^(n/2) * n)` | meet in the middle |
| `n <= 500` | `O(n^3)` | triple loops, all-pairs paths |
| `n <= 5000` | `O(n^2)` | quadratic DP, pair loops |
| `n <= 10^5` | `O(nsqrt(n))` or `O(n log n)` | sorting, D&C, two pointers, monotonic stack/deque, sqrt decomposition |
| `n <= 10^6` | `O(n)` or `O(n log log n)` | prefix sums, sliding window, hashing, sieve |
| `n` or `R <= 10^18` | `O(log n)` | binary search on the answer, fast exponentiation |

| Technique | Naive -> Improved | Extra space | Requirement or trap |
|---|---|---|---|
| Prefix sums | `O(nq) -> O(n + q)` | `O(n)` | Static data; `O(n)` rebuild on update |
| Sorting first | `O(n^2) -> O(n log n)` | `O(1)` | Loses original indices unless stored |
| Hashing | `O(n^2) -> O(n)` expected | `O(n)` | Needs custom hash on untrusted keys |
| Two pointers | `O(n^2) -> O(n)` | `O(1)` | Window must be monotonic |
| Binary search on answer | `O(RT) -> O(T log R)` | `O(1)` | `ok(x)` must be monotonic |
| Divide and conquer | `O(n^2) -> O(n log n)` | `O(n)` | Merge step must stay `O(n)` |
| Meet in the middle | `O(2^n) -> O(2^(n/2) * n)` | `O(2^(n/2))` | Memory grows as `2^(n/2)` |
| Monotonic stack / deque | `O(nk) -> O(n)` | `O(k)` or `O(n)` | Push indices, not raw values |
| Sieve | `O(nsqrt(n)) -> O(n log log n)` | `O(n)` | Memory limits `n` to `~10^8` |
| Sqrt decomposition | `O(nq) -> O((n+q)sqrt(n))` | `O(sqrt(n))` | Slower than `O(log n)` trees for `n > 2 * 10^5` |

Checklist before writing code:
- Multiply `n`, `q`, or `R` for the naive solution and compare against `10^8` operations per second.
- Name the repeated work: range sum, lookup, window scan, threshold test, or divisibility check.
- Verify the invariant: monotonicity for two pointers and binary search, invertibility for prefix sums, safe 64-bit bounds for `long long` sums and `p * p`.
- Check memory: `10^7` `int`s take `40 MB`; `2^24` `long long`s take `128 MB`.

## What to put in your notes

- Prefix sums and difference arrays: `[l, r)` indexing with the `pref[0] = 0` sentinel.
- When sorting first beats hashing (worst-case `O(n log n)`, `O(1)` space, order queries) and when `std::unordered_map` needs `reserve` plus a custom hash.
- The monotonicity condition required by two pointers and binary search on the answer.
- Why merge sort counts inversions in `O(n log n)` and how meet in the middle halves the exponent for `n <= 40`.
- The eviction rules for a monotonic `std::deque` and why storing indices is required.
- Why `is_prime` starts marking at `p * p` using `std::uint8_t`, and why `B = sqrt(n)` balances point updates and range queries.
- The constraint table mapping `n` to target Big O and candidate techniques.
