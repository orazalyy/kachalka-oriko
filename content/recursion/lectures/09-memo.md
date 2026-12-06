# Memoization

## Overlapping subproblems

A recursive function is slow when it solves the same subproblem many times. Naive Fibonacci is the classic case: `fib(n)` calls `fib(n-1)` and `fib(n-2)`, and `fib(n-1)` calls `fib(n-2)` again. The number of calls is 2F(n+1) - 1, which grows like 1.618^n.

```cpp run
#include <iostream>

long long calls = 0;
long long fib(int n) {
    calls++;
    return n < 2 ? n : fib(n - 1) + fib(n - 2);
}

int main() {
    std::cout << fib(30) << ' ' << calls << '\n'; //> 832040 2692537
}
```

Two and a half million calls for 31 distinct arguments. For n = 50 it would be about 4 · 10^10 calls: tens of seconds.

**Memoization** stores the answer for every argument the first time it is computed and returns the stored value on later calls. The function stays recursive; only a lookup is added at the top.

## Memo in a vector

When the arguments are small integers, a `std::vector` indexed by the argument is the fastest cache. A sentinel value such as `-1` marks "not computed yet"; it must be a value that can never be a real answer.

```cpp run
#include <iostream>
#include <vector>

std::vector<long long> memo;
long long calls = 0;

long long fib(int n) {
    calls++;
    if (n < 2) return n;
    if (memo[n] != -1) return memo[n];
    return memo[n] = fib(n - 1) + fib(n - 2);
}

int main() {
    memo.assign(91, -1);
    std::cout << fib(90) << ' ' << calls << '\n'; //> 2880067194370816120 179
}
```

179 calls instead of an astronomically many: every n ≥ 2 is computed once and makes two calls. F(90) is the largest Fibonacci number that comfortably fits a signed 64-bit integer (F(92) is the last one that fits at all).

> [note] `return memo[n] = ...` evaluates the right side first and then stores it. In C++17 and later the right operand of `=` is sequenced before the left, so even if the recursive calls resized the vector, `memo[n]` is looked up after them. With a `std::vector` that never resizes during the recursion it is safe in any standard.

## Choosing the state

The hard part of memoization is deciding **what the subproblem is**. The state is the set of parameters that fully determines the answer of a call. Everything else must be either constant or derived from the state.

Example: count paths from the top-left corner of a grid to the bottom-right, moving right or down, avoiding blocked cells. The answer from cell (r, c) depends only on (r, c), so the state is the pair, and there are n · m states.

```cpp run
#include <iostream>
#include <string>
#include <vector>

const long long MOD = 1000000007;
std::vector<std::string> g;
std::vector<std::vector<long long>> memo;

long long paths(int r, int c) {
    int n = (int)g.size(), m = (int)g[0].size();
    if (r >= n || c >= m || g[r][c] == '#') return 0;
    if (r == n - 1 && c == m - 1) return 1;
    long long& res = memo[r][c];
    if (res != -1) return res;
    return res = (paths(r + 1, c) + paths(r, c + 1)) % MOD;
}

int main() {
    g = {"....", ".#..", "...#", "#..."};
    memo.assign(g.size(), std::vector<long long>(g[0].size(), -1));
    std::cout << paths(0, 0) << '\n'; //> 3
}
```

`long long& res = memo[r][c]` is a reference into the table: reading and writing go through it without repeating the index. That is safe here because the table never resizes during the recursion.

Signs of a wrong state: the function reads a global that changes during the search (a "used" array, a running sum) but that global is not part of the key. Then two calls with the same key can have different answers, and the memo returns wrong results.

## Cost of a memoized solution

The time is **(number of states) times (work per state, not counting recursive calls)**. The memory is the number of states times the size of a stored answer.

| Problem | States | Work per state | Time |
|---|---|---|---|
| Fibonacci | n | O(1) | O(n) |
| Grid paths | n m | O(1) | O(nm) |
| Binomial C(n, k) via Pascal | n k | O(1) | O(nk) |
| Interval splitting (parenthesizations) | n^2 | O(n) | O(n^3) |
| Subsets with last element (Hamiltonian paths) | 2^n n | O(n) | O(2^n n^2) |

For a 1000 × 1000 grid with `long long` answers the table is 8 MB; with `int` it is 4 MB. Check the memory limit before choosing the type.

The **depth** of the recursion is the longest chain of calls, not the number of states. Grid paths from (0,0) go at most n + m levels deep: 2000 frames is fine. But a memoized recursion over 10^6 states in a chain (for example f(i) calls f(i+1)) is a million frames deep and will overflow the stack. Then write it bottom-up.

## Sparse states: std::map and unordered_map

When the arguments are large or sparse, a vector would be too big. Use `std::map` (O(log n) per lookup) or `std::unordered_map` (expected O(1)). The Collatz sequence is a good example: values jump far above the starting range.

```cpp run
#include <iostream>
#include <unordered_map>

std::unordered_map<long long, int> memo;

int length(long long x) {          // number of values from x down to 1
    if (x == 1) return 1;
    auto it = memo.find(x);
    if (it != memo.end()) return it->second;
    int r = 1 + length(x % 2 ? 3 * x + 1 : x / 2);
    memo[x] = r;
    return r;
}

int main() {
    int best = 0, arg = 0;
    for (int x = 1; x < 1000; x++) {
        int l = length(x);
        if (l > best) { best = l; arg = x; }
    }
    std::cout << arg << ' ' << best << ' ' << memo.size() << '\n'; //> 871 179 2227
}
```

Here `memo[x] = r` is written after the recursive call, not as `return memo[x] = 1 + length(...)`: inserting into an `unordered_map` can rehash, and keeping a reference across the call would be risky. `find` plus a later insert is the safe pattern.

For a pair key, `std::map<std::pair<int,int>, T>` works out of the box. `std::unordered_map` has no hash for pairs; combine the two values into one 64-bit key instead: `(long long)a << 32 | (unsigned)b`.

## Top-down versus bottom-up

The same recurrence can be filled in a loop, in an order where every dependency is computed first. That is dynamic programming bottom-up.

```cpp run
#include <iostream>
#include <vector>

int main() {
    int n = 30, k = 15;
    std::vector<std::vector<long long>> C(n + 1, std::vector<long long>(k + 1, 0));
    for (int i = 0; i <= n; i++) {
        C[i][0] = 1;
        for (int j = 1; j <= std::min(i, k); j++) C[i][j] = C[i - 1][j - 1] + (j <= i - 1 ? C[i - 1][j] : 0);
    }
    std::cout << C[n][k] << '\n'; //> 155117520
}
```

| | Top-down (memo) | Bottom-up (table) |
|---|---|---|
| Code | follows the recurrence directly | needs an evaluation order |
| States computed | only reachable ones | all of them |
| Stack | depth of the call chain | none |
| Speed | function call per state | tight loops, cache-friendly |

Start top-down when the order is not obvious or only a few states are reachable. Switch to bottom-up when the depth is too large or you need the last factor of speed.

## Digit recursion

Counting numbers in [0, N] with some digit property (N up to 10^18) is a recursion over digit positions. The state is (position, some summary of digits so far, whether the prefix still equals N's prefix). Only states with `tight == false` are memoized, because a tight state occurs once.

```cpp run
#include <cstring>
#include <iostream>
#include <string>

std::string D;
long long memo[20][200];

// numbers formed by positions pos.. whose digits add up to exactly `need`
long long count(int pos, int need, bool tight) {
    if (need < 0) return 0;
    if (pos == (int)D.size()) return need == 0;
    if (!tight && memo[pos][need] != -1) return memo[pos][need];
    int lim = tight ? D[pos] - '0' : 9;
    long long r = 0;
    for (int d = 0; d <= lim; d++) r += count(pos + 1, need - d, tight && d == lim);
    if (!tight) memo[pos][need] = r;
    return r;
}

int main() {
    D = "1000";
    std::memset(memo, -1, sizeof memo);
    std::cout << count(0, 5, true) << '\n'; //> 21
}
```

There are 21 numbers in [0, 1000] with digit sum 5. The memo is valid for any N of the same length only for non-tight states; to reuse it across queries with different lengths, index positions from the right end instead.

## What to put in your notes

- Memoization = recursion + a cache keyed by the state; naive Fibonacci makes 2F(n+1) - 1 calls.
- `std::vector` with a sentinel for small dense keys; `std::map` or `unordered_map` for sparse keys; pairs packed into 64 bits for hashing.
- The state must determine the answer; hidden mutable globals break memoization.
- Time = states times work per state; memory = states times answer size.
- Depth is the longest call chain, not the number of states; deep chains need bottom-up.
- Do not hold a reference into a `std::map` or `unordered_map` across a recursive call that inserts.
- Digit recursion: (position, summary, tight); memoize only non-tight states.
