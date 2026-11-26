# Space complexity

## Auxiliary versus total space

**Total space** counts all memory a program uses: input, output, and working memory. **Auxiliary space** counts only the extra memory allocated by the algorithm itself, excluding the input.

Reading an array of `n` integers takes `O(n)` total space, because the array is already in memory. Summing its elements uses one accumulator variable, so its auxiliary space is `O(1)`. Building a new array of size `n` uses `O(n)` auxiliary space.

```cpp run
#include <cstddef>
#include <iostream>
#include <vector>

long long sum_all(const std::vector<int>& a) {
    long long s = 0; // O(1) auxiliary space
    for (int x : a) s += x;
    return s;
}

std::vector<int> reversed_copy(const std::vector<int>& a) {
    std::vector<int> b(a.size()); // O(n) auxiliary space
    for (std::size_t i = 0; i < a.size(); ++i) b[i] = a[a.size() - 1 - i];
    return b;
}

int main() {
    std::vector<int> v{1, 2, 3, 4};
    std::cout << sum_all(v) << '\n';          //> 10
    auto r = reversed_copy(v);
    std::cout << r[0] << ' ' << r[3] << '\n'; //> 4 1
}
```

Passing a container by value (`std::vector<int> a`) copies the entire input on every call and silently adds `O(n)` auxiliary space. Pass read-only inputs by `const&`.

## Stack depth of recursion

Each active function call occupies a **stack frame** holding the return address (8 bytes on x86-64), saved registers, and local variables, aligned to 16 bytes by the System V ABI. A typical frame takes 32 to 64 bytes.

Space on the call stack equals the **maximum recursion depth**, not the total number of calls. Once a branch returns, its frame is popped and reused by the next branch:

- Linear recursion (`f(n - 1)`) reaches depth `O(n)`.
- Balanced divide-and-conquer or DFS on a balanced binary tree reaches depth `O(log n)`.
- DFS on a general tree or graph of `n` vertices reaches depth `O(n)` in the worst case when the graph is a single path.

```cpp run
#include <algorithm>
#include <iostream>

int binary_work(int l, int r, int depth, int& max_depth) {
    max_depth = std::max(max_depth, depth);
    if (l >= r) return 1;
    int m = l + (r - l) / 2;
    return binary_work(l, m, depth + 1, max_depth)
         + binary_work(m + 1, r, depth + 1, max_depth);
}

int main() {
    int max_d = 0;
    int leaves = binary_work(0, 1023, 1, max_d);
    std::cout << leaves << ' ' << max_d << '\n'; //> 1024 11
}
```

On x86-64 Linux, the default stack size limit (`ulimit -s`) is **8 MiB**. At 48 bytes per frame, roughly 174,000 nested calls overflow the stack and crash with a segmentation fault. For `n >= 10^5`, replace deep recursion with an explicit `std::vector` stack on the heap.

> [note] At `-O2`, GCC eliminates tail calls where the recursive call is the very last operation, turning `O(n)` stack space into `O(1)`. Do not rely on this for correctness on non-tail recursions such as tree DFS or merge sort.

## In-place algorithms

An algorithm is strictly **in-place** if it uses `O(1)` auxiliary space: a fixed set of variables and indices regardless of `n`. Examples include `std::reverse`, `std::partition`, `std::next_permutation`, and heapsort (`std::make_heap` + `std::sort_heap`).

```cpp run
#include <cstddef>
#include <iostream>
#include <utility>
#include <vector>

void three_way_partition(std::vector<int>& a, int pivot) {
    std::size_t lo = 0, mid = 0, hi = a.size();
    while (mid < hi) {
        if (a[mid] < pivot) std::swap(a[lo++], a[mid++]);
        else if (a[mid] > pivot) std::swap(a[mid], a[--hi]);
        else ++mid;
    }
}

int main() {
    std::vector<int> v{2, 0, 1, 2, 1, 0};
    three_way_partition(v, 1);
    for (std::size_t i = 0; i < v.size(); ++i)
        std::cout << (i ? " " : "") << v[i];
    std::cout << '\n'; //> 0 0 1 1 2 2
}
```

In practice, algorithms with `O(log n)` auxiliary stack space are often called in-place because `64` frames are negligible. `std::sort` (introsort) recurses on the smaller half and loops on the larger, keeping stack depth `O(log n)` with zero heap allocations. By contrast, `std::stable_sort` attempts to allocate an `O(n)` temporary buffer; only if that allocation fails does it fall back to a slower `O(n log^2 n)` merge using `O(1)` extra memory.

## Time-space trade-offs

Many algorithms trade memory to cut running time:

- **Precomputed tables**: A prefix-sum array of size `n + 1` uses `O(n)` space so every range-sum query finishes in `O(1)` time instead of `O(n)`. A 256-entry lookup table counts set bits per byte in `O(1)` using 256 bytes.
- **Memoization**: Storing solved subproblems in a `std::vector` or `std::unordered_map` turns exponential recursion into polynomial time at the cost of `O(states)` space.
- **Rolling arrays**: When dynamic programming row `i` depends only on row `i - 1`, overwriting a single 1D array in the right direction keeps the same time while cutting space from `O(nm)` to `O(m)`.

```cpp run
#include <algorithm>
#include <cstddef>
#include <iostream>
#include <vector>

int knapsack_1d(const std::vector<int>& w, const std::vector<int>& v, int cap) {
    std::vector<int> dp(cap + 1, 0); // O(cap) space instead of O(n * cap)
    for (std::size_t i = 0; i < w.size(); ++i) {
        for (int c = cap; c >= w[i]; --c) {
            dp[c] = std::max(dp[c], dp[c - w[i]] + v[i]);
        }
    }
    return dp[cap];
}

int main() {
    std::vector<int> w{2, 3, 4}, v{3, 4, 5};
    std::cout << knapsack_1d(w, v, 5) << '\n'; //> 7
}
```

Iterating `c` downward guarantees `dp[c - w[i]]` still holds the value from item `i - 1`, avoiding the second row altogether.

## Sizeof and memory layout of C++ structures

On x86-64 Linux (LP64), `char` is 1 byte, `int` is 4 bytes, and `double`, `std::size_t`, and all pointers are 8 bytes. The compiler aligns each struct member to a multiple of its own alignment and rounds `sizeof` up to a multiple of the largest alignment in the struct.

Putting small fields between large fields inserts hidden padding bytes:

```mem
0x00 | Bad::a (1 B)  | 'x' | 7 bytes padding follow
0x08 | Bad::b (8 B)  | 1.5 | aligned to 8 bytes
0x10 | Bad::c (1 B)  | 'y' | 7 bytes trailing padding -> total 24 B
```

Ordering fields from largest alignment to smallest removes the internal gap and shrinks an array of `10^7` structs from 240 MB to 160 MB.

```cpp run
#include <iostream>
#include <vector>

struct Bad  { char a; double b; char c; };
struct Good { double b; char a; char c; };

int main() {
    std::vector<int> v(1000);
    std::cout << sizeof(Bad) << ' ' << sizeof(Good) << '\n'; //> 24 16
    std::cout << sizeof(v) << '\n';                           //> 24
}
```

`sizeof(v)` is always 24 bytes: three pointers (`begin`, `end`, `capacity_end`) on the stack. The `1000 * 4 = 4000` bytes of elements live separately on the heap.

Node-based standard containers pay a steep price per element because every node is an individual heap allocation. Under glibc `ptmalloc2` on x86-64, every allocation adds an 8-byte size header and is rounded up to a 16-byte multiple (minimum 32 bytes per chunk):

| Container of `int` | Payload + node pointers | Allocator overhead | Total per element |
|---|---|---|---|
| `std::vector<int>` | 4 B | 0 B (contiguous) | 4 B (+ spare capacity) |
| `std::vector<bool>` | 1 bit (packed) | 0 B | 0.125 B |
| `std::forward_list<int>` | 8 B (`next`) + 4 B + 4 B pad | 8 B header + 8 B align | 32 B |
| `std::list<int>` | 16 B (`prev`, `next`) + 4 B + 4 B pad | 8 B header | 32 B |
| `std::set<int>` | 32 B (color + 3 ptrs) + 4 B + 4 B pad | 8 B header | 48 B |
| `std::unordered_set<int>` | 8 B (`next`) + 4 B + 4 B pad | 8 B header + 8 B align | 32 B + bucket array |

For `std::unordered_set` and `std::unordered_map`, the container also allocates a bucket pointer array of `bucket_count() * 8` bytes. `std::map<int, int>` uses 48 bytes per node, twelve times the size of two packed `int`s.

## Memory limits in megabytes

Judges and production services impose hard memory limits in MiB (`1 MiB = 1,048,576 bytes ~ 10^6 bytes`). Under a **256 MiB** limit (`2.68 * 10^8` bytes), approximate ceilings are:

| Type / Structure | Bytes per item | Max items in 256 MiB |
|---|---|---|
| `int` in `std::vector<int>` | 4 B | `~ 6.7 * 10^7` |
| `long long` or `double` | 8 B | `~ 3.3 * 10^7` |
| `std::vector<int>` header | 24 B | `~ 1.1 * 10^7` (empty vectors) |
| `std::set<int>` node | 48 B | `~ 5.5 * 10^6` |

Always compute **peak** memory, not just final size. In GCC's libstdc++, `std::vector` doubles its capacity when full. When a vector holding `4 * 10^7` `int`s (~153 MiB) reallocates to `8 * 10^7` `int`s (~305 MiB), both buffers exist in memory during the copy, requiring ~458 MiB at peak. Calling `reserve(n)` allocates the exact buffer once and avoids both the temporary spike and repeated copies.

```cpp run
#include <cstddef>
#include <iostream>
#include <vector>

int main() {
    std::vector<int> a, b;
    int reallocs = 0;
    for (int i = 0; i < 1000; ++i) {
        std::size_t old_cap = a.capacity();
        a.push_back(i);
        if (a.capacity() != old_cap) ++reallocs;
    }
    b.reserve(1000);
    std::cout << reallocs << ' ' << a.capacity() << ' ' << b.capacity() << '\n'; //> 11 1024 1000
}
```

For large sparse graphs (`10^6` vertices, `2 * 10^6` edges), storing `std::vector<std::vector<int>>` wastes 24 MB just on outer vector headers plus spare capacity inside each list. A flat Compressed Sparse Row (CSR) layout using two `std::vector<int>` arrays uses only 12 MB total.

## Cache effects as a constant factor that can dominate

Big-O treats every memory read as `O(1)`, yet on x86-64 hardware the cost of a read spans two orders of magnitude:

| Level | Typical size | Latency |
|---|---|---|
| L1d cache | 32–48 KiB per core | ~1 ns (~4 cycles) |
| L2 cache | 256 KiB–1 MiB per core | ~4 ns (~12–14 cycles) |
| L3 cache | 8–32 MiB shared | ~15–20 ns (~40–60 cycles) |
| Main RAM | Gigabytes | ~60–100 ns (~200+ cycles) |

Memory moves between RAM and cache in **64-byte cache lines** (16 `int`s or 8 `double`s). Three layout choices often matter more than a log factor:

1. **Contiguous storage vs pointer chasing**: Scanning a `std::vector<int>` reads 16 elements per cache line and activates the CPU's hardware prefetcher. Walking a `std::list<int>` jumps to scattered heap addresses, paying a ~200-cycle RAM stall per node. Both are `O(n)`, yet `std::vector` typically runs 10x to 30x faster. Binary search on a sorted `std::vector` (`O(log n)`) also beats `std::unordered_set` (`O(1)` expected) on medium-sized tables when cache misses dominate.
2. **Array of Structs (AoS) vs Struct of Arrays (SoA)**: If a loop scans only one field of a large struct, AoS pulls all unused fields into the cache line with it. Splitting hot fields into parallel arrays loads only the data the loop uses.

```cpp run
#include <cstddef>
#include <iostream>
#include <vector>

struct ParticleAoS {
    double x, y, z;
    double vx, vy, vz;
    int id, active;
};

struct ParticlesSoA {
    std::vector<double> x, y, z, vx, vy, vz;
    std::vector<int> id, active;
    explicit ParticlesSoA(std::size_t n)
        : x(n), y(n), z(n), vx(n), vy(n), vz(n), id(n), active(n) {}
};

int main() {
    constexpr std::size_t n = 100000;
    std::vector<ParticleAoS> aos(n);
    ParticlesSoA soa(n);
    std::cout << sizeof(ParticleAoS) << ' ' << sizeof(double) << '\n'; //> 56 8
    std::cout << aos.size() * sizeof(ParticleAoS) << ' '
              << soa.x.size() * sizeof(double) << '\n';               //> 5600000 800000
}
```

3. **Row-major traversal**: Store 2D matrices in a flat `std::vector<int>` indexed as `r * cols + c` rather than `std::vector<std::vector<int>>`, and loop over rows in the outer loop and columns in the inner loop so consecutive accesses share a cache line.

```cpp
// Fast: sequential access along 64-byte cache lines
long long sum_row_major(const std::vector<int>& grid, int rows, int cols) {
    long long s = 0;
    for (int r = 0; r < rows; ++r)
        for (int c = 0; c < cols; ++c)
            s += grid[static_cast<std::size_t>(r) * cols + c];
    return s;
}

// Slow: striding by cols * 4 bytes causes a cache miss on almost every read
long long sum_col_major(const std::vector<int>& grid, int rows, int cols) {
    long long s = 0;
    for (int c = 0; c < cols; ++c)
        for (int r = 0; r < rows; ++r)
            s += grid[static_cast<std::size_t>(r) * cols + c];
    return s;
}
```

## What to put in your notes

- Auxiliary space excludes the input; passing containers by value hides `O(n)` copies.
- Recursion stack space depends on maximum depth, not total calls; Linux defaults to an 8 MiB stack, so convert `O(n)` depth `>= 10^5` to an explicit `std::vector` stack.
- Strict in-place means `O(1)` auxiliary space (`std::reverse`, heapsort); `std::sort` uses `O(log n)` stack and no heap allocation.
- Time-space trade-offs: prefix sums, memoization, and rolling 1D DP arrays (`dp[c]` updated downward for 0/1 knapsack).
- Order struct fields from largest alignment to smallest to eliminate internal padding; `sizeof(std::vector<T>)` is 24 bytes on x86-64.
- Node-based containers (`std::list`, `std::set`, `std::map`) spend 32 to 48 bytes per `int` on pointers and glibc allocator headers.
- Estimate megabyte budgets from element counts plus `std::vector` 2x reallocation peaks; call `reserve` when the size is known.
- Sequential access over contiguous arrays uses 64-byte cache lines and beats pointer chasing and column-major strides by an order of magnitude.
