# Lower bounds and hard problems

## What a lower bound proves

An upper bound `O(f(n))` shows that one algorithm finishes within `c * f(n)` steps. A lower bound `Omega(g(n))` proves that **every** correct algorithm in a given model of computation must spend at least `c * g(n)` steps on some input of size `n`.

The simplest lower bounds come from reading the input. Finding the sum or maximum of `n` arbitrary integers in a `std::vector<int>` takes `Omega(n)` time: if an algorithm skips index `k`, changing `a[k]` alters the answer without changing what the algorithm reads.

Every lower bound assumes a model. In the **comparison model**, the algorithm may only test relative order with `<`. When keys are integers in `0..k`, array indexing leaves that model and sorts in `O(n + k)` time.

```cpp run
#include <cstddef>
#include <iostream>
#include <vector>

void counting_sort(std::vector<int> &a, int max_val) {
    std::vector<int> cnt(max_val + 1, 0);
    for (int x : a) cnt[x]++;
    std::size_t idx = 0;
    for (int v = 0; v <= max_val; v++)
        for (int c = 0; c < cnt[v]; c++) a[idx++] = v;
}

int main() {
    std::vector<int> a{5, 1, 4, 1, 2, 0};
    counting_sort(a, 5);
    for (std::size_t i = 0; i < a.size(); i++)
        std::cout << (i ? " " : "") << a[i];
    std::cout << '\n'; //> 0 1 1 2 4 5
}
```

On x86-64 Linux, `counting_sort` on `10^6` integers in `0..1000` runs in ~2 ms (~2 ns per element), while `std::sort` on `10^6` random integers takes ~50 ms.

## The decision tree for comparison sorting

Model any comparison sort on `n` distinct elements as a binary tree:

- Each internal node compares `a[i] < a[j]` and branches on `true` or `false`.
- Each leaf outputs one permutation of the `n` indices.
- The worst-case comparison count is the tree height `h`.

There are `n!` possible input orders, and a valid sorter must reach a distinct leaf for each. A binary tree of height `h` has at most `2^h` leaves, so:

    2^h >= n!   =>   h >= log2(n!)

Keep only the top `n / 2` factors of `n!`, each at least `n / 2`:

    n! >= (n / 2)^(n / 2)   =>   log2(n!) >= (n / 2) * log2(n / 2) = Omega(n log n)

By Stirling's approximation, `log2(n!) = n * log2(n) - n / ln(2) + O(log n)`. For `n = 10^6`, `log2(n!)` is ~`1.85 * 10^7` comparisons (~45 ms at ~2.5 ns per comparison).

```cpp run
#include <cstdint>
#include <iostream>

int min_comparisons(int n) {
    std::uint64_t fact = 1, leaves = 1;
    for (int i = 2; i <= n; i++) fact *= static_cast<std::uint64_t>(i);
    int h = 0;
    while (leaves < fact) {
        leaves <<= 1;
        h++;
    }
    return h;
}

int main() {
    std::cout << min_comparisons(3) << ' ' << min_comparisons(4) << ' '
              << min_comparisons(5) << ' ' << min_comparisons(6) << '\n'; //> 3 5 7 10
}
```

> [note] The average leaf depth in any binary tree with `>= n!` leaves is also `>= log2(n!)`. Even randomized comparison sorting cannot beat `Omega(n log n)` expected comparisons.

## Element distinctness

Given `n` numbers, are all of them distinct? Sorting and scanning adjacent pairs takes `O(n log n)` comparisons, and in the comparison model no algorithm can beat this.

View `(x_0, ..., x_{n-1})` as a point in `R^n`. Each `true` leaf of a comparison decision tree corresponds to the inputs satisfying the `<` inequalities on its root-to-leaf path—a single connected region where no two coordinates are equal. Any continuous path in `R^n` between two distinct permutations `p` and `q` of `(1, ..., n)` must cross a point with `x_i == x_j`, where the answer is `false`. So `p` and `q` cannot share a `true` leaf. There are at least `n!` `true` leaves, forcing height `>= log2(n!) = Omega(n log n)`.

In C++, `std::unordered_set` leaves the comparison model and runs in `O(n)` expected time.

```cpp run
#include <algorithm>
#include <cstddef>
#include <iostream>
#include <unordered_set>
#include <vector>

bool distinct_sort(std::vector<int> a) {
    std::sort(a.begin(), a.end());
    for (std::size_t i = 1; i < a.size(); i++)
        if (a[i] == a[i - 1]) return false;
    return true;
}

bool distinct_hash(const std::vector<int> &a) {
    std::unordered_set<int> seen;
    seen.reserve(a.size());
    for (int x : a)
        if (!seen.insert(x).second) return false;
    return true;
}

int main() {
    std::vector<int> u{4, 1, 9, 2}, d{4, 1, 4, 2};
    std::cout << distinct_sort(u) << ' ' << distinct_sort(d) << '\n'; //> 1 0
    std::cout << distinct_hash(u) << ' ' << distinct_hash(d) << '\n'; //> 1 0
}
```

`distinct_hash` uses `O(n)` extra memory and takes ~15–30 ns per element for `n = 10^5` in cache, with an `O(n^2)` worst case under adversarial collisions.

## Adversary arguments

An **adversary** builds the worst-case input dynamically. Each time the algorithm compares `a[i]` and `a[j]`, the adversary picks an outcome consistent with earlier answers that reveals as little information as possible.

Consider finding both the minimum and maximum of `n` elements. Track each element's state: `U` (unseen), `W` (won only), `L` (lost only), or `B` (won and lost). To prove one element is max and another is min, `n - 1` elements must lose once and `n - 1` must win once: `2n - 2` total wins-or-losses. Only a `U` vs `U` comparison creates two new outcomes at once; every other comparison creates at most one (e.g., `W` vs `W` moves only the loser to `B`).

At most `floor(n / 2)` comparisons are `U` vs `U`, giving `2 * floor(n / 2)` outcomes. The rest take one comparison each:

    floor(n / 2) + (2n - 2 - 2 * floor(n / 2)) = ceil(3n / 2) - 2

Processing elements in pairs hits this exact bound.

```cpp run
#include <cstddef>
#include <iostream>
#include <utility>
#include <vector>

struct Result { int mn, mx; std::size_t comps; };

Result minmax_pairs(const std::vector<int> &a) {
    std::size_t n = a.size(), i = 1, comps = 0;
    int mn = a[0], mx = a[0];
    if (n % 2 == 0) {
        comps++;
        if (a[0] < a[1]) mx = a[1]; else mn = a[1];
        i = 2;
    }
    for (; i + 1 < n; i += 2) {
        int lo = a[i], hi = a[i + 1];
        comps++;
        if (hi < lo) std::swap(lo, hi);
        comps += 2;
        if (lo < mn) mn = lo;
        if (hi > mx) mx = hi;
    }
    return {mn, mx, comps};
}

int main() {
    auto r5 = minmax_pairs({3, 1, 7, 2, 9});
    auto r6 = minmax_pairs({3, 1, 7, 2, 9, 4});
    std::cout << r5.mn << ' ' << r5.mx << ' ' << r5.comps << '\n'; //> 1 9 6
    std::cout << r6.mn << ' ' << r6.mx << ' ' << r6.comps << '\n'; //> 1 9 7
}
```

Adversary arguments also show that finding the maximum takes `n - 1` comparisons and finding the second largest takes `n + ceil(log2(n)) - 2`.

## Reductions

A **reduction** `A <=_f B` transforms an instance of `A` into an instance of `B` in `f(n)` time so that solving `B` solves `A`:

- **Upper bound transfer:** if `A <=_O(n) B` and `B` takes `O(n log n)`, then `A` takes `O(n log n)`.
- **Lower bound transfer:** if `A` requires `Omega(n log n)` and `A <=_O(n) B`, then `B` also requires `Omega(n log n)`.

For instance, sorting `n` distinct numbers reduces in `O(n)` time to 2D convex hull by mapping `x` to `(x, x * x)`. Every point lies on the hull, and walking the hull counterclockwise from the leftmost vertex recovers sorted order. So comparison-based 2D convex hull must take `Omega(n log n)`.

On graphs, a `k`-**independent set** in `G` (no edges inside) is a `k`-**clique** (all edges present) in the complement graph `G'`.

```cpp run
#include <cstddef>
#include <iostream>
#include <vector>

using Graph = std::vector<std::vector<int>>;

bool search_clique(const Graph &g, std::size_t k, std::size_t start,
                   std::vector<std::size_t> &cur) {
    if (cur.size() == k) return true;
    for (std::size_t v = start; v < g.size(); v++) {
        bool ok = true;
        for (std::size_t u : cur) if (!g[u][v]) { ok = false; break; }
        if (ok) {
            cur.push_back(v);
            if (search_clique(g, k, v + 1, cur)) return true;
            cur.pop_back();
        }
    }
    return false;
}

bool indep_set_via_clique(const Graph &g, std::size_t k) {
    std::size_t n = g.size();
    Graph comp(n, std::vector<int>(n, 0));
    for (std::size_t u = 0; u < n; u++)
        for (std::size_t v = 0; v < n; v++) comp[u][v] = (u != v && !g[u][v]);
    std::vector<std::size_t> cur;
    return search_clique(comp, k, 0, cur);
}

int main() {
    Graph g(4, std::vector<int>(4, 0));
    g[0][1] = g[1][0] = g[1][2] = g[2][1] = g[2][3] = g[3][2] = 1;
    std::cout << indep_set_via_clique(g, 2) << ' '
              << indep_set_via_clique(g, 3) << '\n'; //> 1 0
}
```

## Exponential brute force versus polynomial algorithms

A 1000x hardware speedup increases the solvable `n` of `O(n^2)` by `31.6x`, while an `O(2^n)` algorithm only gains `log2(1000) ≈ 10` on `n`. At `10^8` states per second on one core:

| `n` | `n^2` | `n^3` | `2^n` | `n!` |
|---|---|---|---|---|
| 12 | 1.4 us | 17 us | 41 us | 4.8 s |
| 20 | 4 us | 80 us | 10 ms | 770 years |
| 30 | 9 us | 270 us | 10.7 s | > 10^24 years |
| 60 | 36 us | 2.2 ms | 365 years | — |
| 1000 | 10 ms | 10 s | — | — |

Recursive subset search visits `2^(n+1) - 1` nodes in the worst case; adding just 5 items multiplies the work by `32x`.

```cpp run
#include <cstddef>
#include <iostream>
#include <vector>

bool subset_sum(const std::vector<int> &a, std::size_t idx, int sum,
                int target, long long &calls) {
    calls++;
    if (idx == a.size()) return sum == target;
    if (subset_sum(a, idx + 1, sum, target, calls)) return true;
    return subset_sum(a, idx + 1, sum + a[idx], target, calls);
}

int main() {
    std::vector<int> a10(10, 1), a15(15, 1);
    long long c10 = 0, c15 = 0;
    bool f10 = subset_sum(a10, 0, 0, 100, c10);
    bool f15 = subset_sum(a15, 0, 0, 100, c15);
    std::cout << f10 << ' ' << c10 << '\n'; //> 0 2047
    std::cout << f15 << ' ' << c15 << '\n'; //> 0 65535
}
```

## P, NP, and NP-complete

Complexity classes group **decision problems** (yes/no questions):

| Class | Meaning | Examples |
|---|---|---|
| **P** | Solvable in polynomial time `O(n^k)` | Shortest path, 2-SAT, bipartite check |
| **NP** | A `true` answer has a poly-time checkable witness | 3-SAT, Clique, Hamiltonian Cycle, Subset Sum |
| **NP-hard** | Every problem in NP reduces to it in poly-time | Halting problem, 3-SAT, TSP (decision) |
| **NP-complete** | Both in NP and NP-hard | 3-SAT, Clique, Independent Set, Subset Sum |

> [note] **NP** means *nondeterministic polynomial time*, not "non-polynomial". Every problem in P is also in NP: you can verify an answer by solving the problem again in polynomial time.

Whether `P == NP` is unknown, though almost all evidence points to `P != NP`. A polynomial-time solution for even one NP-complete problem would yield polynomial-time solutions for all of NP via reductions.

For 3-SAT, finding a satisfying assignment over `n` variables takes `O(2^n * m)` by brute force, yet **verifying** a candidate assignment takes `O(m)` time over `m` clauses.

```cpp run
#include <iostream>
#include <vector>

struct Lit { int var; bool neg; };
using Clause = std::vector<Lit>;

bool verify_3sat(const std::vector<Clause> &f, const std::vector<bool> &val) {
    for (const Clause &c : f) {
        bool sat = false;
        for (Lit l : c) {
            bool b = l.neg ? !val[l.var] : val[l.var];
            if (b) { sat = true; break; }
        }
        if (!sat) return false;
    }
    return true;
}

int main() {
    std::vector<Clause> f{
        {{0, false}, {1, true}, {2, false}},
        {{0, true}, {1, false}, {2, false}}
    };
    std::cout << verify_3sat(f, {true, false, false}) << ' '
              << verify_3sat(f, {true, true, false}) << '\n'; //> 0 1
}
```

> [cpp] For an NP-complete problem on general inputs, do not look for a fast exact algorithm. Exploit small `n` (`n <= 25` for `O(2^n)`, `n <= 40` for meet-in-the-middle), special structure (trees, DAGs), small numeric weights, or approximation.

## Pseudo-polynomial algorithms: 0/1 Knapsack

0/1 Knapsack (decision: reach value `>= V` within weight `W`?) is NP-complete, since Subset Sum reduces to it via `val[i] = wt[i]` and `V = W`. Yet dynamic programming solves it in `O(n * W)` time and `O(W)` space.

```cpp run
#include <algorithm>
#include <cstddef>
#include <iostream>
#include <vector>

int knapsack(const std::vector<int> &wt, const std::vector<int> &val, int W) {
    std::vector<int> dp(W + 1, 0);
    for (std::size_t i = 0; i < wt.size(); i++)
        for (int w = W; w >= wt[i]; w--)
            dp[w] = std::max(dp[w], dp[w - wt[i]] + val[i]);
    return dp[W];
}

int main() {
    std::vector<int> wt{2, 3, 4}, val{3, 4, 5};
    std::cout << knapsack(wt, val, 5) << ' '
              << knapsack(wt, val, 6) << '\n'; //> 7 8
}
```

After processing all items for `W = 5`, the `dp` vector stores the best value per capacity:

```mem
0x1000 | dp[0] | 0 | capacity 0
0x1004 | dp[1] | 0 | capacity 1
0x1008 | dp[2] | 3 | item 0
0x100c | dp[3] | 4 | item 1
0x1010 | dp[4] | 5 | item 2
0x1014 | dp[5] | 7 | items 0 and 1
```

This does not prove `P == NP` because runtime is measured against **input bit-length**. Writing `W` in binary takes `b = floor(log2(W)) + 1` bits, so `W = Theta(2^b)` and `O(n * W) = O(n * 2^b)` is exponential in `b`.

An algorithm polynomial in the numeric values rather than their bit-lengths is **pseudo-polynomial**. For `n = 100` and `W = 10^4`, `dp` uses `40 KB` (fits in cache) and finishes in ~1 ms; for `W = 10^9`, `dp` needs `4 GB` of RAM and `10^11` steps. Strongly NP-complete problems like 3-SAT or Clique stay hard even with tiny numbers, so they have no pseudo-polynomial algorithms unless `P == NP`.

## What to put in your notes

- What a lower bound proves, and how leaving the model (integer keys, hashing) bypasses it.
- The comparison-sort decision tree bound: `2^h >= n!` gives `h >= log2(n!) = Omega(n log n)`.
- Why element distinctness is `Omega(n log n)` with comparisons yet `O(n)` expected with `std::unordered_set`.
- The adversary bound for `min` and `max`: states `{U, W, L, B}` and `ceil(3n / 2) - 2` comparisons.
- Both directions of a reduction `A <=_f B`: transferring algorithms vs transferring lower bounds.
- Why `1000x` faster hardware scales `O(n^2)` by `31.6x` and `O(2^n)` by only `+10` on `n`.
- `P`, `NP` (polynomial-time verifiable), `NP-hard`, and `NP-complete`.
- Why `O(n * W)` for 0/1 Knapsack is pseudo-polynomial (`W = Theta(2^b)` in bit-length `b`).
