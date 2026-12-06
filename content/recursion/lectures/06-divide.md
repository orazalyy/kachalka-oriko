# Divide and conquer

## The pattern

A divide and conquer algorithm has three steps:

1. **Split** the input into smaller parts of the same kind (usually two halves).
2. **Solve** each part by a recursive call. Small parts are solved directly (the base case).
3. **Combine** the answers of the parts into the answer for the whole.

The cost depends on how many parts there are, how small they are, and how expensive the split and combine steps are. For two halves and a linear combine you get the recurrence T(n) = 2T(n/2) + O(n), which solves to O(n log n): there are log2 n levels in the recursion tree and every level does O(n) work in total.

| Algorithm | Recurrence | Cost |
|---|---|---|
| Binary search | T(n) = T(n/2) + O(1) | O(log n) |
| Fast power | T(b) = T(b/2) + O(1) | O(log b) |
| Merge sort | T(n) = 2T(n/2) + O(n) | O(n log n) |
| Maximum subarray (D&C) | T(n) = 2T(n/2) + O(n) | O(n log n) |
| Karatsuba | T(n) = 3T(n/2) + O(n) | O(n^(1.585)) |
| Schoolbook split in 4 | T(n) = 4T(n/2) + O(n) | O(n^2) |

The last two rows show the key lesson: saving one recursive call out of four changes the exponent.

## Recursive binary search

Binary search keeps a half-open range `[lo, hi)` that still may contain the answer. Every call halves it.

```cpp run
#include <iostream>
#include <vector>

// first index i in [lo, hi) with a[i] >= x, or hi if there is none
int lower(const std::vector<int>& a, int x, int lo, int hi) {
    if (lo == hi) return lo;
    int mid = lo + (hi - lo) / 2;
    if (a[mid] < x) return lower(a, x, mid + 1, hi);
    return lower(a, x, lo, mid);
}

int main() {
    std::vector<int> a{2, 3, 3, 7, 9, 12};
    std::cout << lower(a, 3, 0, 6) << '\n';  //> 1
    std::cout << lower(a, 8, 0, 6) << '\n';  //> 4
    std::cout << lower(a, 13, 0, 6) << '\n'; //> 6
}
```

Notice three details. The vector is passed by `const&`: passing it by value would copy n elements in every one of log n calls. `lo + (hi - lo) / 2` cannot overflow, unlike `(lo + hi) / 2` for indices near 2^31. And both recursive calls are tail calls, so the function is trivially turned into a `while` loop.

## Fast exponentiation

To compute a^b we use a^b = (a^(b/2))^2 for even b and a^b = a · a^(b-1) for odd b. Each step at least halves b, so the number of multiplications is at most 2 log2 b.

```cpp run
#include <cstdint>
#include <iostream>

uint64_t power_mod(uint64_t a, uint64_t b, uint64_t m) {
    if (b == 0) return 1 % m;          // m == 1 must give 0
    uint64_t h = power_mod(a, b / 2, m);
    uint64_t r = h * h % m;            // fits: h < m <= 1e9
    if (b % 2 == 1) r = r * (a % m) % m;
    return r;
}

int main() {
    std::cout << power_mod(2, 10, 1000) << '\n';                    //> 24
    std::cout << power_mod(3, 1000000000000000000ULL, 1000000007) << '\n'; //> 246336683
    std::cout << power_mod(5, 0, 1) << '\n';                        //> 0
}
```

The recursion depth is about log2 b ≤ 60 for 64-bit exponents, so stack depth is never a problem here. The real trap is overflow: `h * h` must fit in 64 bits, which holds while m ≤ 2^32. For larger moduli use `unsigned __int128` for the product.

> [note] Computing `power_mod(a, b / 2, m)` twice instead of storing it in `h` gives T(b) = 2T(b/2) + O(1) = O(b). The saved call is the whole algorithm.

## Merge sort

Merge sort splits the range in half, sorts both halves recursively and merges them. The merge needs a scratch buffer; allocating it once and passing it down avoids O(n) allocations.

```cpp run
#include <iostream>
#include <vector>

void sort_rec(std::vector<int>& a, std::vector<int>& tmp, int lo, int hi) {
    if (hi - lo < 2) return;
    int mid = lo + (hi - lo) / 2;
    sort_rec(a, tmp, lo, mid);
    sort_rec(a, tmp, mid, hi);
    int i = lo, j = mid, k = lo;
    while (i < mid && j < hi) tmp[k++] = a[j] < a[i] ? a[j++] : a[i++];
    while (i < mid) tmp[k++] = a[i++];
    while (j < hi) tmp[k++] = a[j++];
    for (int t = lo; t < hi; t++) a[t] = tmp[t];
}

int main() {
    std::vector<int> a{5, 1, 4, 1, 5, 9, 2, 6};
    std::vector<int> tmp(a.size());
    sort_rec(a, tmp, 0, (int)a.size());
    for (int x : a) std::cout << x << ' ';
    std::cout << '\n'; //> 1 1 2 4 5 5 6 9
}
```

`a[j] < a[i] ? a[j++] : a[i++]` takes from the left half on ties, which keeps the sort **stable**. The recursion depth is ceil(log2 n), about 20 for a million elements, and the total extra memory is the n-element buffer.

```mem
depth 0 | [lo, hi) = [0, 8) | split at 4 | merge 8 elements
depth 1 | [0, 4) and [4, 8) | split at 2, 6 | merge 4 + 4
depth 2 | four ranges of 2 | split at 1, 3, 5, 7 | merge 2 + 2 + 2 + 2
depth 3 | eight ranges of 1 | base case | nothing to do
```

Every row merges 8 elements in total, and there are 3 rows with work: 8 · 3 = n log2 n.

For speed, real implementations switch to insertion sort below about 16 to 32 elements: the recursion overhead of tiny calls costs more than the quadratic sort on a handful of values.

## Counting inversions while sorting

An inversion is a pair i < j with a[i] > a[j]. During the merge, when an element from the right half is taken before the remaining `mid - i` elements of the left half, it forms an inversion with each of them. So merge sort counts inversions for free.

```cpp run
#include <iostream>
#include <vector>

long long count_inv(std::vector<int>& a, std::vector<int>& tmp, int lo, int hi) {
    if (hi - lo < 2) return 0;
    int mid = lo + (hi - lo) / 2;
    long long c = count_inv(a, tmp, lo, mid) + count_inv(a, tmp, mid, hi);
    int i = lo, j = mid, k = lo;
    while (i < mid && j < hi) {
        if (a[j] < a[i]) { c += mid - i; tmp[k++] = a[j++]; }
        else tmp[k++] = a[i++];
    }
    while (i < mid) tmp[k++] = a[i++];
    while (j < hi) tmp[k++] = a[j++];
    for (int t = lo; t < hi; t++) a[t] = tmp[t];
    return c;
}

int main() {
    std::vector<int> a{3, 1, 2, 5, 4}, tmp(5);
    std::cout << count_inv(a, tmp, 0, 5) << '\n'; //> 3
}
```

The inversions are (3,1), (3,2) and (5,4). The count for n = 10^6 can reach n(n-1)/2 ≈ 5 · 10^11, so it must be `long long`.

## Maximum subarray

The best subarray of `[lo, hi)` lies entirely in the left half, entirely in the right half, or crosses the middle. The crossing one is the best suffix of the left half plus the best prefix of the right half, found in O(n).

```cpp run
#include <algorithm>
#include <climits>
#include <iostream>
#include <vector>

long long best(const std::vector<int>& a, int lo, int hi) {
    if (hi - lo == 1) return a[lo];
    int mid = lo + (hi - lo) / 2;
    long long s = 0, left = LLONG_MIN, right = LLONG_MIN;
    for (int i = mid - 1; i >= lo; i--) { s += a[i]; left = std::max(left, s); }
    s = 0;
    for (int i = mid; i < hi; i++) { s += a[i]; right = std::max(right, s); }
    return std::max({best(a, lo, mid), best(a, mid, hi), left + right});
}

int main() {
    std::vector<int> a{-2, 1, -3, 4, -1, 2, 1, -5, 4};
    std::cout << best(a, 0, (int)a.size()) << '\n'; //> 6
}
```

This is O(n log n). Kadane's linear scan is faster, but the divide and conquer version generalizes: storing (sum, best prefix, best suffix, best) per node is exactly what a segment tree does to answer range queries.

## Karatsuba multiplication

Multiplying two n-digit numbers by the school method costs n^2 digit products. Split each number in two halves of m digits: x = x1 B^m + x0, y = y1 B^m + y0. Then

xy = x1 y1 B^(2m) + (x1 y0 + x0 y1) B^m + x0 y0.

That needs four half-size products, which still gives O(n^2). Karatsuba noticed that

x1 y0 + x0 y1 = (x1 + x0)(y1 + y0) - x1 y1 - x0 y0,

so three products are enough: T(n) = 3T(n/2) + O(n) = O(n^(log2 3)) ≈ O(n^(1.585)). For n = 2 · 10^5 digits that is about 2.5 · 10^8 instead of 4 · 10^10 digit operations.

```cpp run
#include <iostream>
#include <string>
#include <vector>
using Poly = std::vector<long long>;

// coefficient vectors of equal power-of-two size; result has size 2n
Poly kara(const Poly& a, const Poly& b) {
    std::size_t n = a.size();
    Poly r(2 * n, 0);
    if (n <= 4) {
        for (std::size_t i = 0; i < n; i++)
            for (std::size_t j = 0; j < n; j++) r[i + j] += a[i] * b[j];
        return r;
    }
    std::size_t h = n / 2;
    Poly a0(a.begin(), a.begin() + h), a1(a.begin() + h, a.end());
    Poly b0(b.begin(), b.begin() + h), b1(b.begin() + h, b.end());
    Poly as(h), bs(h);
    for (std::size_t i = 0; i < h; i++) { as[i] = a0[i] + a1[i]; bs[i] = b0[i] + b1[i]; }
    Poly z0 = kara(a0, b0), z2 = kara(a1, b1), z1 = kara(as, bs);
    for (std::size_t i = 0; i < n; i++) z1[i] -= z0[i] + z2[i];
    for (std::size_t i = 0; i < n; i++) { r[i] += z0[i]; r[i + h] += z1[i]; r[i + n] += z2[i]; }
    return r;
}

int main() {
    // 1234 * 5678 with digits stored lowest first, padded to 8
    Poly x{4, 3, 2, 1, 0, 0, 0, 0}, y{8, 7, 6, 5, 0, 0, 0, 0};
    Poly z = kara(x, y);
    long long carry = 0;
    std::string s;
    for (long long d : z) { carry += d; s.insert(s.begin(), char('0' + carry % 10)); carry /= 10; }
    std::cout << s.substr(s.find_first_not_of('0')) << '\n'; //> 7006652
}
```

The function works on coefficient vectors and normalizes carries only at the end. With base 10 digits and n = 2^18 the coefficients stay far below 2^63. Real big-number code uses base 10^4 or larger to cut n, and switches to the schoolbook loop below a few dozen limbs, where it is faster.

## Choosing the base case

Theory says "stop at size 1", but every call costs a few nanoseconds of overhead (pushing a frame, saving registers, branch misprediction at the end). Practical rules:

- Merge sort and quicksort: insertion sort below 16 to 32 elements.
- Karatsuba: schoolbook below 32 to 64 limbs.
- Closest pair of points: brute force below about 3 to 8 points.

The base case size changes the constant, not the exponent. It is still worth measuring: a good cut-off often gives a factor of two.

## What to put in your notes

- The three steps: split, solve recursively, combine; the cost is the recurrence T(n) = aT(n/b) + f(n).
- Table: binary search O(log n), fast power O(log b), merge sort and D&C max subarray O(n log n), Karatsuba O(n^(1.585)).
- Fast power: store the half result once; calling it twice makes the algorithm linear. `1 % m` for b = 0.
- Merge sort: one scratch buffer passed down, take from the left on ties for stability, depth ceil(log2 n).
- Inversions are counted in the merge by adding `mid - i`; the total needs 64 bits.
- Crossing subarray = best left suffix + best right prefix.
- Karatsuba: three products instead of four via (x1 + x0)(y1 + y0).
- Pick a base case size where a simple quadratic method is faster than another level of recursion.
