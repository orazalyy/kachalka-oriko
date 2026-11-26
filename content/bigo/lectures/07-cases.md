# Best, worst, average and expected cases

A bound like `O(n^2)` is incomplete until you state which inputs of size `n` it describes. The same function can finish in microseconds on sorted data and take seconds on reversed data of the same length.

## Worst, best, and average case

Let `T(x)` be the work (comparisons, swaps, or memory accesses) a deterministic algorithm performs on input `x` of size `n`.

- **Worst case** `T_worst(n) = max_{|x| = n} T(x)`: the maximum work over all valid inputs of size `n`. It gives a hard ceiling for every input.
- **Best case** `T_best(n) = min_{|x| = n} T(x)`: the minimum work over all valid inputs of size `n`. It shows the fastest possible run, never a general guarantee.
- **Average case** `T_avg(n) = sum_{|x| = n} P(x) * T(x)`: the mean work under an assumed probability distribution `P` over inputs of size `n`.

Linear search on an `n`-element `std::vector<int>` shows all three. Finding the target at index `0` takes 1 comparison (best case `Theta(1)`). Missing the target or finding it at index `n - 1` takes `n` comparisons (worst case `Theta(n)`). When the target sits at a uniformly random index `0..n-1`, the average number of comparisons is `(1 + 2 + ... + n) / n = (n + 1) / 2`, which is `Theta(n)`.

```cpp run
#include <cstddef>
#include <iostream>
#include <vector>

std::size_t linear_search_comps(const std::vector<int> &a, int target) {
    std::size_t comps = 0;
    for (int x : a) {
        ++comps;
        if (x == target) return comps;
    }
    return comps;
}

int main() {
    std::vector<int> a{10, 25, 30, 45, 50};
    std::size_t sum = 0;
    for (int x : a) sum += linear_search_comps(a, x);
    std::cout << linear_search_comps(a, 10) << '\n'; //> 1
    std::cout << linear_search_comps(a, 99) << '\n'; //> 5
    std::cout << sum / a.size() << '\n';             //> 3
}
```

## Insertion sort and quicksort

Insertion sort shifts each element left until it meets a smaller or equal neighbor.

- **Best case**: on a sorted vector, the inner loop exits on its first check, taking `n - 1` comparisons and `0` shifts (`Theta(n)`).
- **Worst case**: on a reverse-sorted vector, element `i` shifts past all `i` earlier elements, taking `n(n - 1) / 2` comparisons and shifts (`Theta(n^2)`).
- **Average case**: over a uniform random permutation of `n` distinct keys, any pair `(i, j)` with `i < j` is out of order with probability `1/2`. By linearity of expectation, the average number of out-of-order pairs is `n(n - 1) / 4`, so insertion sort stays `Theta(n^2)`.

Deterministic quicksort with a fixed last-element pivot shows the sharpest gap between average and worst case.

- **Best case**: every pivot splits the range in half, giving `T(n) = 2T(n/2) + Theta(n) = Theta(n log n)`.
- **Average case**: over all `n!` permutations of distinct keys, it performs about `1.386 * n * log2(n)` comparisons (`Theta(n log n)`).
- **Worst case**: on sorted or reverse-sorted data, the last element is always an extreme value, splitting into `(n - 1, 0)`. That yields `n(n - 1) / 2` comparisons (`Theta(n^2)`).

At ~1 ns per comparison on a 3 GHz x86-64 core, `n = 100,000` takes ~2 ms for `2.3 * 10^6` average-case comparisons, versus ~5 seconds for `5 * 10^9` worst-case comparisons. Also, `n` nested calls at ~48 bytes per stack frame consume ~9.6 MiB at `n = 200,000`, overflowing Linux's default 8 MiB stack unless you recurse on the smaller side first.

```cpp run
#include <cstddef>
#include <iostream>
#include <utility>
#include <vector>

std::size_t insertion_sort(std::vector<int> a) {
    std::size_t comps = 0;
    for (std::size_t i = 1; i < a.size(); ++i) {
        int key = a[i];
        std::size_t j = i;
        while (j > 0) {
            ++comps;
            if (a[j - 1] <= key) break;
            a[j] = a[j - 1];
            --j;
        }
        a[j] = key;
    }
    return comps;
}

void quicksort_last(std::vector<int> &a, std::size_t lo, std::size_t hi, std::size_t &comps) {
    if (lo + 1 >= hi) return;
    int pivot = a[hi - 1];
    std::size_t i = lo;
    for (std::size_t j = lo; j + 1 < hi; ++j) {
        ++comps;
        if (a[j] <= pivot) std::swap(a[i++], a[j]);
    }
    std::swap(a[i], a[hi - 1]);
    quicksort_last(a, lo, i, comps);
    quicksort_last(a, i + 1, hi, comps);
}

int main() {
    std::vector<int> sorted{1, 2, 3, 4, 5, 6, 7, 8};
    std::vector<int> rev{8, 7, 6, 5, 4, 3, 2, 1};
    std::vector<int> q = sorted;
    std::size_t qs_comps = 0;
    quicksort_last(q, 0, q.size(), qs_comps);
    std::cout << insertion_sort(sorted) << ' ' << insertion_sort(rev) << '\n'; //> 7 28
    std::cout << qs_comps << '\n';                                            //> 28
}
```

On the same sorted input, insertion sort does 7 comparisons while last-pivot quicksort hits its worst case of 28.

## Average over inputs vs. expectation over random choices

Average-case and expected complexity both use probability, but the randomness lives in different places.

- **Average-case complexity** analyzes a deterministic algorithm under an assumed distribution of inputs.
- **Expected complexity** analyzes a randomized algorithm on a *fixed* input—even an adversarial one—averaged over the random choices inside the algorithm.

| Metric | Source of probability | What it protects against |
|---|---|---|
| Worst case | None | Every possible input of size `n` |
| Best case | None | Nothing; shows only the floor |
| Average case | Input distribution `P(x)` | Typical inputs matching `P(x)` |
| Expected case | Internal coin flips | Any fixed or adversarial input |

> [note] Average-case bounds fail when real inputs violate your model. Logs, timestamps, and sequential IDs arrive nearly sorted, turning deterministic quicksort's `Theta(n log n)` average into `Theta(n^2)` on every run. Expected bounds depend only on your own random choices.

## Randomized algorithms

Picking the pivot uniformly at random from `[lo, hi)` turns quicksort into a randomized algorithm. Because the pivot choice is independent of the initial order, every permutation—including sorted or reversed arrays—produces the same split distribution.

Expected comparisons drop to `~1.386 * n * log2(n)` (`Theta(n log n)`) on **every** input of distinct keys. The worst case remains `Theta(n^2)`, since unlucky draws can pick extreme pivots repeatedly, but the chance of picking min or max at every step is `2^(n - 1) / n!`. For `n = 100`, that is under `10^-128`.

```cpp run
#include <algorithm>
#include <cstddef>
#include <iostream>
#include <random>
#include <utility>
#include <vector>

void quicksort_rand(std::vector<int> &a, std::size_t lo, std::size_t hi, std::mt19937 &rng) {
    if (lo + 1 >= hi) return;
    std::uniform_int_distribution<std::size_t> pick(lo, hi - 1);
    std::swap(a[pick(rng)], a[hi - 1]);
    int pivot = a[hi - 1];
    std::size_t i = lo;
    for (std::size_t j = lo; j + 1 < hi; ++j) {
        if (a[j] <= pivot) std::swap(a[i++], a[j]);
    }
    std::swap(a[i], a[hi - 1]);
    quicksort_rand(a, lo, i, rng);
    quicksort_rand(a, i + 1, hi, rng);
}

int main() {
    std::vector<int> v{8, 7, 6, 5, 4, 3, 2, 1};
    std::mt19937 rng{42};
    quicksort_rand(v, 0, v.size(), rng);
    std::cout << std::is_sorted(v.begin(), v.end()) << ' ' << v.front() << ' ' << v.back() << '\n'; //> 1 1 8
}
```

Lomuto's `<= pivot` rule still hits `Theta(n^2)` if all keys are equal, regardless of pivot choice. Production sorts avoid this with 3-way partitioning (`<`, `=`, `>`) or Hoare partitioning.

Randomized quicksort is a **Las Vegas** algorithm: the output is always exact, and only the runtime is random. **Monte Carlo** algorithms fix the runtime and allow a small error probability, such as Miller-Rabin primality testing.

## Hash tables: expected O(1) and adversarial inputs

`std::unordered_map` keeps an array of `m = bucket_count()` buckets, placing key `k` in bucket `hash(k) % m`. Under uniform hashing and load factor `alpha = n / m <= 1` (enforced by `max_load_factor()`), each bucket holds `alpha <= 1` nodes on average, giving `O(1)` expected lookup, insertion, and erasure.

If many keys map to the same bucket, that bucket becomes a linked list:

```mem
0x1000 | buckets[0] | 0x2040  | head of bucket 0
0x1008 | buckets[1] | nullptr | empty
0x2040 | node0      | 0, next=0x2080  | 1st colliding key
0x2080 | node1      | b, next=0x20c0  | 2nd colliding key
0x20c0 | node2      | 2b, next=nullptr | linear walk per lookup
```

When all `n` keys hit bucket `0`, each lookup walks `Theta(n)` nodes and inserting `n` keys takes `Theta(n^2)` time—seconds instead of ~5 milliseconds for `100,000` keys.

On x86-64 Linux with GCC's `libstdc++`, `std::hash<std::size_t>` is the identity function (`return x;`), and buckets use `hash % bucket_count()`. Any sequence of multiples of `b = bucket_count()` collides into bucket `0`.

```cpp run
#include <cstddef>
#include <iostream>
#include <unordered_map>

int main() {
    std::unordered_map<std::size_t, int> m;
    m.reserve(16);
    std::size_t b = m.bucket_count();
    for (std::size_t k = 0; k < 8; ++k) m[k * b] = static_cast<int>(k);
    std::cout << (m.bucket_count() == b) << '\n';   //> 1
    std::cout << m.bucket_size(m.bucket(0)) << '\n'; //> 8
}
```

A 64-bit mixer such as `SplitMix64` breaks arithmetic patterns like multiples of `b`.

```cpp run
#include <cstddef>
#include <cstdint>
#include <iostream>
#include <unordered_map>

struct SplitMixHash {
    std::size_t operator()(std::uint64_t x) const noexcept {
        x += 0x9e3779b97f4a7c15ULL;
        x = (x ^ (x >> 30)) * 0xbf58476d1ce4e5b9ULL;
        x = (x ^ (x >> 27)) * 0x94d049bb133111ebULL;
        return static_cast<std::size_t>(x ^ (x >> 31));
    }
};

int main() {
    std::unordered_map<std::uint64_t, int, SplitMixHash> m;
    m.reserve(32);
    std::size_t b = m.bucket_count();
    for (std::size_t k = 0; k < 16; ++k) m[k * b] = static_cast<int>(k);
    std::cout << (m.bucket_size(m.bucket(0)) < 16) << '\n'; //> 1
}
```

A fixed mixer defeats accidental patterns, not an attacker who reads your binary. For untrusted inputs, XOR the key with a secret 64-bit seed generated once at startup from `std::random_device` before mixing; then an attacker cannot predict collisions, restoring expected `O(1)`.

## Input-sensitive bounds

When `n` alone hides structure, parameterize the bound by a second quantity.

**Number of inversions `I`.** An inversion is a pair `(i, j)` with `i < j` and `a[i] > a[j]`, from `0` (sorted) to `n(n - 1) / 2` (reversed). Insertion sort performs `I` shifts and at most `n - 1 + I` comparisons, so it runs in `Theta(n + I)` time. When each element starts within `d` positions of its sorted spot, `I <= n * d` and insertion sort takes `Theta(n * d)`—linear for constant `d`.

```cpp run
#include <cstddef>
#include <iostream>
#include <vector>

std::size_t count_inversions(const std::vector<int> &a) {
    std::size_t inv = 0;
    for (std::size_t i = 0; i < a.size(); ++i)
        for (std::size_t j = i + 1; j < a.size(); ++j)
            if (a[i] > a[j]) ++inv;
    return inv;
}

int main() {
    std::vector<int> a{2, 1, 4, 3, 6, 5, 8, 7};
    std::size_t inv = count_inversions(a);
    std::size_t shifts = 0, comps = 0;
    for (std::size_t i = 1; i < a.size(); ++i) {
        int key = a[i];
        std::size_t j = i;
        while (j > 0) {
            ++comps;
            if (a[j - 1] <= key) break;
            a[j] = a[j - 1];
            ++shifts;
            --j;
        }
        a[j] = key;
    }
    std::cout << inv << ' ' << shifts << ' ' << comps << '\n'; //> 4 4 10
}
```

**Output size `k`.** An algorithm is **output-sensitive** when its cost grows with the size `k` of the answer it emits. Querying a range `[L, R]` in a sorted `std::vector` with `std::lower_bound` and `std::upper_bound` takes `Theta(log n + k)` time: `O(log n)` to locate the endpoints and `O(k)` to visit the matching items. Likewise, Jarvis march computes the 2D convex hull of `n` points in `O(n * h)` time, where `h` is the number of hull vertices (`3 <= h <= n`), beating `O(n log n)` when `h` is tiny.

```cpp run
#include <algorithm>
#include <cstddef>
#include <iostream>
#include <vector>

int main() {
    std::vector<int> a{2, 5, 8, 12, 14, 19, 23, 30};
    auto lo = std::lower_bound(a.begin(), a.end(), 10);
    auto hi = std::upper_bound(a.begin(), a.end(), 20);
    std::size_t k = 0;
    for (auto it = lo; it != hi; ++it) ++k;
    std::cout << k << '\n'; //> 3
}
```

## When to quote which

> [cpp] C++20 standard guarantees: `std::sort` is `O(n log n)` **worst-case** (GCC uses introsort: quicksort that falls back to heapsort past depth `2 * floor(log2(n))`). `std::nth_element` is `O(n)` **average-case**. `std::unordered_map` operations are `O(1)` **average-case** and `O(n)` **worst-case**.

| Situation | Bound to quote | Reason |
|---|---|---|
| Real-time loop, untrusted input, or security | Worst case | Guarantees no input can stall the system |
| Randomized code with a private seed | Expected case | Adversaries cannot trigger bad coin flips |
| Data matching a measured distribution | Average case | Reflects cost when inputs stay random |
| Nearly sorted data or sparse query results | Input-sensitive | Captures `O(n + I)` or `O(log n + k)` speedups |
| Comparing algorithms for general use | Never best case alone | One lucky input proves nothing |

## What to put in your notes

- Definitions of worst case (`max`), best case (`min`), and average case (`sum P(x) T(x)`).
- Linear search (`Theta(1)` best, `Theta(n)` worst/average), insertion sort (`Theta(n)` best, `Theta(n^2)` average/worst), and fixed-pivot quicksort (`Theta(n log n)` best/average, `Theta(n^2)` worst).
- Average case assumes an input distribution; expected case averages over the algorithm's random choices on any input.
- Las Vegas (exact output, random runtime) vs. Monte Carlo (fixed runtime, bounded error probability).
- Why `std::unordered_map` is `O(1)` expected and `O(n)` worst-case, why GCC's `std::hash<std::size_t>` collides on multiples of `bucket_count()`, and how a seeded mixer prevents it.
- Input-sensitive bounds: `Theta(n + I)` for insertion sort with `I` inversions, and `Theta(log n + k)` for sorted range queries returning `k` items.
- C++20 guarantees: `std::sort` is `O(n log n)` worst-case; `std::nth_element` and `std::unordered_map` are `O(n)` and `O(1)` on average.
