# What we measure

## Why count operations instead of seconds

Wall-clock time tells you how long one binary took on one machine at one moment. On x86-64 Linux, a modern desktop core runs at 3–4 GHz and executes roughly `10^8` to `10^9` simple loop iterations per second under `-O2`. Under `-O0` the same source code is often 5–20 times slower. Background processes, thermal throttling, and CPU frequency scaling shift the timing from run to run.

Hardware caching causes even larger swings. Reading a 4-byte `int` from L1 cache takes about 1 ns (3–4 CPU cycles), whereas a last-level cache miss to DRAM takes 60–100 ns (200–300 cycles).

```cpp
#include <chrono>
#include <iostream>
#include <vector>

int main() {
    std::vector<int> a(1'000'000, 1);
    auto t0 = std::chrono::steady_clock::now();
    long long sum = 0;
    for (int x : a) sum += x;
    auto t1 = std::chrono::steady_clock::now();
    auto ns = std::chrono::duration_cast<std::chrono::nanoseconds>(t1 - t0).count();
    std::cout << sum << ' ' << ns << " ns\n";
}
```

> [note] Under `-O2`, GCC deletes loops whose result is never used (dead-code elimination) and can fold constant loops at compile time. Always print or consume the result when timing code.

Seconds also fail to predict scaling. An algorithm that takes 1 ms at `n = 1000` might take 100 ms at `n = 100 000` if its work grows linearly, or 10 seconds if its work grows quadratically. To compare algorithms independently of hardware and compiler flags, we count **operations** as a function of input size.

## The RAM model

To count steps without modeling every CPU pipeline stage, we use the **Random Access Machine (RAM)** model:

1. Instructions run sequentially on a single processor.
2. Each **basic operation** takes 1 unit of time: integer arithmetic (`+`, `-`, `*`, `/`, `%`), comparisons (`<`, `==`), bitwise operations, scalar assignments, pointer dereferences (`*p`), array indexing (`a[i]`), and branches.
3. Memory is a flat array of 64-bit words; reading or writing any word takes 1 unit of time.

On x86-64 Linux, fixed-width scalars (`int`, `long long`, `double`, pointers) fit in one 64-bit register, so `a + b` and `*(p + i)` map directly to single instructions. Still, the RAM model idealizes three real costs:

- **Division vs. addition**: 64-bit `add` takes 1 cycle and `imul` takes ~3 cycles, whereas 64-bit `idiv` takes ~15–90 cycles depending on the CPU. Both are constant time, with different constants.
- **Cache locality**: sequential access streams through 64-byte cache lines at ~1 ns per word, while random pointer chasing across tens of megabytes hits DRAM at ~60–100 ns per miss.
- **Compound objects**: values larger than a machine word do not compare or copy in 1 step.

In a `std::vector<int>`, only the 24-byte header lives on the stack; the elements lie contiguously on the heap, so `v[i]` computes `*(start + i)` in 1 step.

```mem
0x7ffe0010 | v._M_start          | 0x601000 | stack header (8 bytes): buffer start
0x7ffe0018 | v._M_finish         | 0x60100c | stack header (8 bytes): one past v[2]
0x7ffe0020 | v._M_end_of_storage | 0x60100c | stack header (8 bytes): end of capacity
0x601000   | v[0]                | 10       | heap (4 bytes)
0x601004   | v[1]                | 20       | heap (4 bytes)
0x601008   | v[2]                | 30       | heap (4 bytes)
```

By contrast, comparing two `std::string` objects scans characters until a mismatch or the end.

```cpp run
#include <cstddef>
#include <iostream>
#include <string>
#include <vector>

int equal_steps(const std::string &a, const std::string &b, int &steps) {
    steps = 0;
    if (a.size() != b.size()) return 0;
    for (std::size_t i = 0; i < a.size(); ++i) {
        ++steps;
        if (a[i] != b[i]) return 0;
    }
    return 1;
}

int main() {
    std::vector<int> v(10000, 7);
    int x = v[9999]; // 1 address calculation regardless of vector size
    int s1 = 0, s2 = 0;
    equal_steps(std::string(1000, 'a') + 'b', std::string(1000, 'a') + 'c', s1);
    equal_steps("x" + std::string(1000, 'a'), "y" + std::string(1000, 'a'), s2);
    std::cout << x << ' ' << s1 << ' ' << s2 << '\n'; //> 7 1001 1
}
```

## Input size n and multiple parameters

Operation counts are always expressed relative to **input size**. A single variable `n` suffices when one dimension determines the input: `v.size()` for a `std::vector`, or `s.size()` for a `std::string`. Many problems require more than one parameter.

| Input | Parameter(s) | Watch out for |
|---|---|---|
| Array or string | `n` | Element operations (e.g., string copy) may add another factor |
| Two sequences | `n, m` | Merging costs `n + m`; naive substring search costs up to `n * m` |
| `R * C` grid | `R, C` | Total cells is `R * C`; for an `n * n` matrix, size is `n^2` |
| Graph | `V, E` (or `n, m`) | Writing "`O(n)`" hides whether edges `E` are linear or quadratic in `V` |
| `n` items of size `k` | `n, k` | Sorting `n` strings of length `k` makes up to `k` char comparisons per step |
| Integers in `[0, U)` | `n, U` | A frequency table `std::vector<int>(U)` costs `U` time and `4U` bytes |
| Single integer `N` | `b = floor(log_2 N) + 1` | `sqrt(N) = 2^(b/2)` is exponential in the bit length `b` |

Value range `U` matters in practice. If you have `n = 10^5` integers in `[0, 10^9)`, a frequency array `std::vector<int> cnt(U)` allocates ~4 GB and runs `10^9` zero-initializations, whereas `std::sort` needs only ~1.7 million comparisons and no extra array.

Two-parameter problems combine `n` and `m` directly in the step count: merging two sorted vectors touches every element of both inputs once.

```cpp run
#include <cstddef>
#include <iostream>
#include <vector>

std::vector<int> merge_sorted(const std::vector<int> &a, const std::vector<int> &b, int &steps) {
    std::vector<int> out;
    out.reserve(a.size() + b.size());
    std::size_t i = 0, j = 0;
    steps = 0;
    while (i < a.size() && j < b.size()) {
        ++steps;
        out.push_back(a[i] <= b[j] ? a[i++] : b[j++]);
    }
    while (i < a.size()) { ++steps; out.push_back(a[i++]); }
    while (j < b.size()) { ++steps; out.push_back(b[j++]); }
    return out;
}

int main() {
    int steps = 0;
    auto c = merge_sorted({1, 4, 7, 9}, {2, 3, 8}, steps);
    std::cout << c.size() << ' ' << steps << '\n'; //> 7 7
}
```

## Counting basic steps in C++ code

To count steps in a function, break statements down into scalar operations:

- **Assignments, scalar math, comparisons, `a[i]`, `return`**: 1 step each.
- **`for (int i = 0; i < n; ++i) body;`**: `i = 0` runs once, `i < n` runs `n + 1` times (true `n` times, false at exit), `++i` runs `n` times, and `body` runs `n` times.
- **`if (cond) A; else B;`**: cost of `cond` plus the taken branch (for worst-case bounds, `max(cost(A), cost(B))`).

```cpp run
#include <iostream>
#include <vector>

int count_positive(const std::vector<int> &a, int &ops) {
    ops = 0;
    int cnt = 0;
    ops += 2; // init cnt, init i
    for (int i = 0; i < static_cast<int>(a.size()); ++i) {
        ops += 3; // i < n (true), a[i] > 0, ++i
        if (a[i] > 0) {
            ++cnt;
            ++ops; // ++cnt
        }
    }
    ops += 2; // final i < n (false), return
    return cnt;
}

int main() {
    int ops = 0;
    int res = count_positive({-3, 5, 0, 8, -1, 4}, ops);
    std::cout << res << ' ' << ops << '\n'; //> 3 25
}
```

For `n = 6` and 3 positives, `ops` is `3n + 4 + 3 = 25`. Across all inputs of length `n`, the count stays between `3n + 4` and `4n + 4`.

Nested loops multiply when bounds are independent (`n * m`), or form a triangular sum when the inner loop starts at `i + 1`:

`sum over i = 0 .. n-1 of (n - 1 - i) = (n - 1) + (n - 2) + ... + 0 = (n(n - 1))/(2)`

```cpp run
#include <iostream>
#include <vector>

int count_inversions(const std::vector<int> &a, long long &checks) {
    checks = 0;
    int inv = 0;
    int n = static_cast<int>(a.size());
    for (int i = 0; i < n; ++i) {
        for (int j = i + 1; j < n; ++j) {
            ++checks;
            if (a[i] > a[j]) ++inv;
        }
    }
    return inv;
}

int main() {
    long long c1 = 0, c2 = 0;
    int inv = count_inversions({4, 1, 3, 2}, c1);
    std::vector<int> big(100, 0);
    count_inversions(big, c2);
    std::cout << inv << ' ' << c1 << ' ' << c2 << '\n'; //> 4 6 4950
}
```

Use 64-bit integers (`long long` or `std::size_t`) when storing quadratic operation counts or multiplying indices. For `n = 100 000`, `n(n - 1)/2 ~ 5 * 10^9` exceeds `INT_MAX` (`2 147 483 647`).

```cpp run ub
#include <iostream>
int main() {
    int n = 100'000;
    int pairs = n * (n - 1) / 2; // signed integer overflow
    std::cout << pairs << '\n';
}
```

> [cpp] Single lines of C++ can hide linear or log-linear loops:
> - `std::sort(v.begin(), v.end())` performs roughly `n log_2 n` comparisons.
> - `v.insert(v.begin(), x)` and `v.erase(v.begin())` shift up to `n` elements.
> - `for (auto s : vec)` copies every element; write `for (const auto &s : vec)` to avoid copying strings or vectors.

## Cost of a function call

On x86-64 Linux (System V AMD64 ABI), a direct function call places up to six integer or pointer arguments in registers (`rdi`, `rsi`, `rdx`, `rcx`, `r8`, `r9`), pushes the 8-byte return address onto the stack with `call`, saves any callee-saved registers it modifies, places the return value in `rax`, and returns via `ret`. That overhead is ~2–10 ns (a handful of cycles), which is constant per call.

Under `-O2`, GCC frequently **inlines** small functions and lambdas (such as a comparator passed to `std::sort`), reducing call overhead to 0 cycles. By contrast, an indirect call through a function pointer, `std::function`, or a `virtual` method prevents inlining in most cases and risks branch-target misprediction (~15–20 cycles).

Two traps make calls cost much more than a few cycles:

- **Passing containers by value**: `void f(std::vector<int> v)` allocates memory and copies all `n` elements on every call. Passing `const std::vector<int> &v` copies only an 8-byte address. Returning a local `std::vector` by value is still `O(1)` thanks to NRVO and move semantics (only the 24-byte header is moved).
- **Deep recursion**: each active frame uses at least 16 bytes of stack (x86-64 stack alignment). With the default 8 MiB Linux stack (`ulimit -s`), recursing past ~`10^5` frames triggers a stack overflow (`SIGSEGV`).

```cpp run
#include <cstddef>
#include <iostream>
#include <vector>

struct Item {
    inline static int copies = 0;
    int x;
    Item(int v = 0) : x(v) {}
    Item(const Item &o) : x(o.x) { ++copies; }
};

std::size_t sum_by_val(std::vector<Item> v) { return v.size(); }
std::size_t sum_by_ref(const std::vector<Item> &v) { return v.size(); }

std::vector<Item> make_items(std::size_t n) {
    std::vector<Item> res(n);
    return res; // NRVO / move: 0 element copies
}

int main() {
    std::vector<Item> v = make_items(500);
    int after_make = Item::copies;
    sum_by_ref(v);
    int after_ref = Item::copies;
    sum_by_val(v);
    int after_val = Item::copies;
    std::cout << after_make << ' ' << after_ref << ' ' << after_val << '\n'; //> 0 0 500
}
```

## Exact counts versus growth

Exact formulas help check small inputs, but growth rate determines which algorithm survives large inputs. Compare two exact step formulas: `T_A(n) = 2n^2 + 5n + 10` and `T_B(n) = 20 n log_2 n + 50`.

| `n` | `T_A(n) = 2n^2 + 5n + 10` | Lower terms (`5n + 10`) | `T_B(n) = 20 n log_2 n + 50` | Faster |
|---|---|---|---|---|
| 10 | 260 | 60 (23%) | ~714 | A |
| 100 | 20,510 | 510 (2.5%) | ~13,338 | B |
| 1,000 | 2,005,010 | 5,010 (0.25%) | ~199,366 | B |
| 100,000 | ~20,000,500,010 | 500,010 (0.0025%) | ~33,219,331 | B (~600×) |

Two patterns stand out:

1. **Constant factors matter when `n` is tiny.** At `n = 10`, `T_A` beats `T_B`. This is why `std::sort` in libstdc++ switches to insertion sort once a partition shrinks to `<= 16` elements.
2. **The leading term wins as `n` grows.** At `n = 100 000`, the lower-order terms contribute 0.0025% of `T_A`, and at `10^9` operations per second `T_A` takes ~20 seconds while `T_B` finishes in ~0.03 seconds.

Answering `n` missed lookups on a sorted `std::vector<int>` of size `n` illustrates the same gap in real code:

```cpp run
#include <cstddef>
#include <iostream>
#include <vector>

long long lin_queries(const std::vector<int> &a, int x) {
    long long comps = 0;
    for (std::size_t q = 0; q < a.size(); ++q) {
        for (int v : a) {
            ++comps;
            if (v == x) break;
        }
    }
    return comps;
}

long long bin_queries(const std::vector<int> &a, int x) {
    long long comps = 0;
    for (std::size_t q = 0; q < a.size(); ++q) {
        int lo = 0, hi = static_cast<int>(a.size()) - 1;
        while (lo <= hi) {
            ++comps;
            int mid = lo + (hi - lo) / 2;
            if (a[mid] == x) break;
            if (a[mid] < x) lo = mid + 1;
            else hi = mid - 1;
        }
    }
    return comps;
}

int main() {
    std::vector<int> a(10, 0), b(1000, 0);
    std::cout << lin_queries(a, 1) << ' ' << bin_queries(a, 1) << '\n'; //> 100 40
    std::cout << lin_queries(b, 1) << ' ' << bin_queries(b, 1) << '\n'; //> 1000000 10000
}
```

## What to put in your notes

- Why seconds fail as a primary metric (CPU speed, `-O0` vs `-O2`, cache misses) and what `steady_clock` still tells us.
- The RAM model: 1-unit scalar operations and flat 64-bit word access, vs real x86-64 cache effects and multi-word objects like `std::string`.
- How to choose input parameters: `n`, `m`, `k`, graph `(V, E)`, value range `U`, and bit length `log_2 N`.
- Exact loop counting: `for` test runs `n + 1` times, triangular nested loop runs `n(n - 1)/2` times, hidden costs in `std::sort`, `vector::insert`, and by-value loops.
- Call cost on x86-64 Linux: register arguments, inlining under `-O2`, indirect call penalty, `const &` vs value copies, and 8 MiB stack depth.
- Why constant factors decide small `n` while the leading term decides large `n`.
