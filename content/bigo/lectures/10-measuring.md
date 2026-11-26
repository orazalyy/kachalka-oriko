# Measuring and estimating in practice

## Clocks: std::chrono and clock_gettime

Big O hides constant factors and hardware effects. To check a complexity bound or compare implementations on x86-64 Linux, measure elapsed time, CPU time, and hardware counters directly.

Never benchmark with `std::chrono::system_clock`: NTP adjustments can step it backward. In GCC's libstdc++, `std::chrono::high_resolution_clock` is an alias for `system_clock`, so avoid it as well. Use `std::chrono::steady_clock`, which is monotonic and calls `clock_gettime(CLOCK_MONOTONIC, ...)` through the Linux vDSO in user space (~15–25 ns, no syscall).

For explicit control over the clock source, `<ctime>` exposes Linux's `clock_gettime`:

| Clock | Typical overhead | What it measures | Use when |
|---|---|---|---|
| `steady_clock` / `CLOCK_MONOTONIC` | ~15–25 ns (vDSO) | Monotonic wall time, NTP-slewed | Default for elapsed time |
| `CLOCK_MONOTONIC_RAW` | ~20–40 ns (vDSO) | Raw hardware timer, no NTP slew | Short tight microbenchmarks |
| `CLOCK_THREAD_CPUTIME_ID` | ~150–300 ns (syscall) | CPU time of the calling thread | Excluding OS sleep and blocking |
| `system_clock` | ~15–25 ns (vDSO) | Civil wall time, can jump backward | Timestamps, never intervals |

```cpp run
#include <chrono>
#include <ctime>
#include <iostream>

int main() {
    using clock = std::chrono::steady_clock;
    volatile int n = 1000;
    long long sum = 0;

    auto t0 = clock::now();
    for (int i = 0; i < n; ++i) sum += i;
    auto t1 = clock::now();
    auto ns_chrono = std::chrono::duration_cast<std::chrono::nanoseconds>(t1 - t0).count();

    timespec ts0{}, ts1{};
    clock_gettime(CLOCK_MONOTONIC, &ts0);
    for (int i = 0; i < n; ++i) sum += i;
    clock_gettime(CLOCK_MONOTONIC, &ts1);
    long long ns_posix = (ts1.tv_sec - ts0.tv_sec) * 1'000'000'000LL
                       + (ts1.tv_nsec - ts0.tv_nsec);

    std::cout << (ns_chrono >= 0) << ' ' << (ns_posix >= 0) << ' ' << sum << '\n'; //> 1 1 999000
}
```

Always subtract whole seconds before nanoseconds, because `ts1.tv_nsec - ts0.tv_nsec` is negative across a second boundary.

## Defeating dead-code elimination

At `-O2` or `-O3`, GCC removes computations whose results are never observed and folds closed-form loops into a single constant.

```cpp
auto t0 = std::chrono::steady_clock::now();
long long sum = 0;
for (int i = 0; i < 1'000'000; ++i) sum += i;
auto t1 = std::chrono::steady_clock::now();
// At -O2, GCC deletes the loop because sum is unused: t1 - t0 measures ~0 ns.
```

To force GCC to run the work you intend to measure:

- Feed runtime inputs (not compile-time constants) so GCC cannot constant-fold the call.
- Consume the result via an empty `asm volatile` barrier (`do_not_optimize`), which forces GCC to materialize the value in a register or memory without emitting extra instructions.
- Use `asm volatile("" : : : "memory")` (`clobber_memory`) before or after mutating a buffer so GCC cannot hoist or sink loads and stores across the timer.

> [cpp] Avoid putting `volatile` on variables inside the hot loop: a `volatile` store adds ~1 ns of memory traffic per iteration. Keep the loop clean and escape only the final result once.

```cpp run
#include <iostream>
#include <numeric>
#include <vector>

template <class T>
void do_not_optimize(T &val) {
    asm volatile("" : "+r,m"(val) : : "memory");
}

void clobber_memory() {
    asm volatile("" : : : "memory");
}

int main() {
    std::vector<int> v(100);
    std::iota(v.begin(), v.end(), 1);
    clobber_memory();                  // compiler cannot assume v is unchanged across the call
    long long sum = std::accumulate(v.begin(), v.end(), 0LL);
    do_not_optimize(sum);              // forces GCC to compute and materialize sum
    std::cout << sum << '\n'; //> 5050
}
```

## Warmup, noise, and robust summaries

The first execution of a function is systematically slower than steady state:

- Instruction cache, data cache, and TLB start cold.
- Linux demand-zeroes newly allocated heap pages lazily on first write, adding a ~1–2 us minor page fault per 4 KiB page.
- CPU frequency governors scale up from idle (~800 MHz) to boost clocks (4+ GHz) over tens of milliseconds.
- Without `LD_BIND_NOW=1`, dynamic library calls resolve lazily through the PLT on first invocation (~1–5 us).

Even after warmup, OS preemption or interrupts inject 10–500 us spikes. One spike ruins the arithmetic mean. Report the **minimum** (closest to hardware capacity without OS interference) alongside the **median** and a tail percentile such as p95. Pinning the process with `taskset -c 0 ./bench` prevents cross-core migration and L1/L2 cache loss.

```cpp run
#include <algorithm>
#include <chrono>
#include <iostream>
#include <numeric>
#include <vector>

int main() {
    using clock = std::chrono::steady_clock;
    std::vector<int> v(10'000, 3);
    long long check = 0;

    for (int w = 0; w < 2; ++w) {      // warmup: touches pages and warms caches
        check = std::accumulate(v.begin(), v.end(), 0LL);
    }

    std::vector<long long> samples;
    for (int trial = 0; trial < 9; ++trial) {
        auto t0 = clock::now();
        long long s = std::accumulate(v.begin(), v.end(), 0LL);
        asm volatile("" : "+r,m"(s) : : "memory");
        auto t1 = clock::now();
        samples.push_back(std::chrono::duration_cast<std::chrono::nanoseconds>(t1 - t0).count());
        check = s;
    }

    std::sort(samples.begin(), samples.end());
    long long min_ns = samples.front();
    long long med_ns = samples[samples.size() / 2];
    std::cout << (min_ns <= med_ns) << ' ' << check << '\n'; //> 1 30000
}
```

## Doubling experiments and log-log plots

When you do not know an algorithm's empirical exponent, double the input size `n, 2n, 4n, 8n, ...` and compute the ratio `r = T(2n) / T(n)`:

| Doubling ratio `r = T(2n)/T(n)` | Local exponent `log_2 r` | Complexity class |
|---|---|---|
| `~ 1.0` | `~ 0` | `O(1)` or `O(log n)` |
| `~ 2.0` | `~ 1` | `O(n)` |
| `~ 2.0 + 2 / log_2 n` (e.g. `2.12` at `n = 10^5`) | `~ 1.08` | `O(n log n)` |
| `~ 4.0` | `~ 2` | `O(n^2)` |
| `~ 8.0` | `~ 3` | `O(n^3)` |

If `T(n) ~ c * n^k`, taking base-2 logs gives a straight line:

`log_2 T(n) = k * log_2 n + log_2 c`

On a **log-log plot** (`log_2 n` on the horizontal axis, `log_2 T(n)` on the vertical axis), the slope is the exponent `k` and the intercept gives the constant factor `c`. Deviations from a straight line are diagnostic: a flat left tail shows fixed setup overhead (~50–500 ns) dominating small `n`, while a sudden upward bend on the right marks the working set spilling out of L1, L2, or L3 cache into main memory.

```cpp run
#include <cmath>
#include <cstddef>
#include <iomanip>
#include <iostream>
#include <vector>

int main() {
    struct Point { double n, ns; };
    std::vector<Point> data{{1000, 120}, {2000, 490}, {4000, 1950}, {8000, 7820}};

    std::cout << std::fixed << std::setprecision(2);
    for (std::size_t i = 1; i < data.size(); ++i) {
        double ratio = data[i].ns / data[i - 1].ns;
        std::cout << ratio << ' ';
    }
    double sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (auto [n, ns] : data) {
        double x = std::log2(n), y = std::log2(ns);
        sx += x; sy += y; sxx += x * x; sxy += x * y;
    }
    double m = static_cast<double>(data.size());
    double slope = (m * sxy - sx * sy) / (m * sxx - sx * sx);
    std::cout << slope << '\n'; //> 4.08 3.98 4.01 2.01
}
```

## Reading hardware counters with perf stat

Wall time alone does not tell you why a linear pass is slow. On Linux, `perf stat ./prog` reads the CPU's Performance Monitoring Unit (PMU) via `perf_event_open`:

- `cycles` and `instructions`: their ratio is **IPC** (instructions per cycle). Modern x86-64 cores retire up to 4–6 instructions per cycle; an IPC below 1.0 usually points to cache misses or branch mispredictions.
- `branches` and `branch-misses`: misprediction rate above ~2–5% destroys pipeline throughput.
- `cache-misses`: last-level cache (L3) misses that forced a slow trip to DRAM.
- `context-switches`: confirms whether the OS preempted your run.

```text
$ perf stat -e cycles,instructions,branches,branch-misses,cache-misses ./scan
     1,240,812,410  cycles
     3,102,044,900  instructions              # 2.50 insn per cycle
       510,112,004  branches
           180,221  branch-misses             # 0.04% of all branches
            42,310  cache-misses
       0.312418920 seconds time elapsed
```

An IPC of 2.50 with 0.04% branch misses indicates compute- or bandwidth-bound streaming; if IPC drops to 0.30 while `cache-misses` jumps by 100x, memory latency is the bottleneck.

## Comparing two algorithms fairly

Benchmark comparisons break when the two contenders do different amounts of hidden work:

- **Compile with `-O2 -DNDEBUG`**: at `-O0`, `std::vector::operator[]` and iterator operations emit real function calls instead of single instructions, inflating overhead 5–20x.
- **Pass identical fresh inputs**: never sort an already-sorted `std::vector` with the second algorithm. Copy the generated base input before starting each timer.
- **Exclude setup from the timer**: keep RNG generation, I/O, and buffer allocation outside the measured region unless allocation cost is what you are comparing.
- **Verify identical results**: check correctness (`a == b`) before reading any timing numbers.
- **Test a range of sizes**: `O(n^2)` insertion sort beats `std::sort` for `n <= 32` because it has no recursion or partitioning overhead; a single `n` hides the crossover point.
- **Interleave runs**: for long runs, thermal throttling slows whichever algorithm runs second.

```cpp run
#include <algorithm>
#include <cstddef>
#include <iostream>
#include <random>
#include <vector>

void insertion_sort(std::vector<int> &a) {
    for (std::size_t i = 1; i < a.size(); ++i) {
        int x = a[i];
        std::size_t j = i;
        while (j > 0 && a[j - 1] > x) { a[j] = a[j - 1]; --j; }
        a[j] = x;
    }
}

int main() {
    std::mt19937 rng(42);
    std::vector<int> base(200);
    for (int &x : base) x = static_cast<int>(rng() % 1000);

    std::vector<int> a = base, b = base;   // identical copies; time only the sort
    std::sort(a.begin(), a.end());
    insertion_sort(b);

    std::cout << (a == b) << ' ' << std::is_sorted(a.begin(), a.end()) << '\n'; //> 1 1
}
```

## When theory and measurement disagree

Complexity analysis assumes a uniform-cost RAM model where every memory read takes equal time. On x86-64 hardware, access latency spans two orders of magnitude:

| Level | Typical size | Latency |
|---|---|---|
| L1 data cache | 32–48 KiB per core | ~4 cycles (~1 ns) |
| L2 cache | 256 KiB–1 MiB per core | ~12–14 cycles (~3–4 ns) |
| L3 cache | 8–32 MiB shared | ~40–50 cycles (~12–15 ns) |
| Main memory (DRAM) | GiBs | ~200–300 cycles (~60–100 ns) |

Memory moves in 64-byte **cache lines** (16 `int`s per line). A sequential scan of `std::vector<int>` triggers the hardware prefetcher, streaming at 40+ GiB/s (~0.3 ns per `int`). Chasing pointers through heap nodes (`std::list`, `std::map`, or an array of random indices) defeats prefetching: each step depends on the previous load, paying ~60–100 ns per DRAM miss. Two `O(n)` loops can differ by 100x in wall time once the working set exceeds L3.

```mem
0x1000 | v[0..15]    | 1..16        | one 64-byte cache line (~1 ns hit, prefetched)
0x1040 | v[16..31]   | 17..32       | next contiguous line (~0.3 ns/int stream)
0x4820 | node_0      | val=1, next* | scattered heap block (~70 ns on L3 miss)
0x9f40 | node_1      | val=2, next* | dependent load breaks hardware prefetcher
```

```cpp run
#include <algorithm>
#include <iostream>
#include <numeric>
#include <random>
#include <vector>

int main() {
    const int n = 1000;
    std::vector<int> a(n), order(n), next(n);
    std::iota(a.begin(), a.end(), 1);
    std::iota(order.begin(), order.end(), 0);
    std::shuffle(order.begin(), order.end(), std::mt19937(7));
    for (int i = 0; i < n; ++i) next[order[i]] = order[(i + 1) % n];

    long long seq = 0, chased = 0;
    for (int i = 0; i < n; ++i) seq += a[i];
    for (int cur = order[0], k = 0; k < n; ++k, cur = next[cur]) chased += a[cur];

    std::cout << (seq == chased) << ' ' << seq << '\n'; //> 1 500500
}
```

**Branch prediction** creates a second gap between Big O and measured time. Modern x86-64 pipelines are 14–19 stages deep, so each mispredicted branch flushes speculative work and costs ~15–20 cycles (~5 ns). Filtering an unsorted `std::vector` with `if (x >= 128)` mispredicts ~50% of branches; sorting the vector first makes the branch ~99.9% predictable and speeds up the exact same `O(n)` loop by 3–5x. Replacing the branch with arithmetic or a conditional move (`cmov`) removes the misprediction penalty on unsorted data too.

```cpp run
#include <cstdint>
#include <iostream>
#include <random>
#include <vector>

int main() {
    std::mt19937 rng(123);
    std::vector<std::uint8_t> a(1000);
    for (auto &x : a) x = static_cast<std::uint8_t>(rng() & 255);

    long long s1 = 0, s2 = 0;
    for (std::uint8_t x : a) {
        if (x >= 128) s1 += x;         // ~50% mispredicted on random bytes (~5 ns/miss)
    }
    for (std::uint8_t x : a) {
        s2 += (x >= 128) * x;          // branchless: GCC emits cmov/setae at -O2
    }

    std::cout << (s1 == s2) << '\n'; //> 1
}
```

## What to put in your notes

- Which clocks to use (`steady_clock`, `CLOCK_MONOTONIC_RAW`, `CLOCK_THREAD_CPUTIME_ID`) and why `system_clock` and GCC's `high_resolution_clock` are wrong for intervals.
- How `do_not_optimize` and `clobber_memory` stop dead-code elimination without putting `volatile` inside hot loops.
- Why warmup is needed (cold caches, lazy page faults, CPU turbo ramp) and why min and median beat the mean.
- Doubling ratios (`2`, `4`, `8`) and reading slope and cache cliffs from a log-log plot.
- What IPC, `branch-misses`, and `cache-misses` in `perf stat` reveal.
- Rules for fair comparisons (`-O2 -DNDEBUG`, fresh identical copies, correctness check, range of `n`).
- Latency numbers for L1/L2/L3/DRAM (~1, 3–4, 12–15, 60–100 ns) and branch misprediction (~5 ns).
