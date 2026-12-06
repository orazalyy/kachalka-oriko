# Backtracking and pruning

## The template

Backtracking searches a tree of partial solutions. At every node it tries each possible next choice, recurses, and then undoes the choice before trying the next one:

```cpp
void search(State& s) {
    if (complete(s)) { record(s); return; }
    for (Choice c : choices(s)) {
        if (!allowed(s, c)) continue;  // pruning
        apply(s, c);                   // choose
        search(s);                     // explore
        undo(s, c);                    // unchoose
    }
}
```

Two rules make it correct:

- **Every change made before the call is undone after it.** The state seen by the next sibling must be exactly the state the parent had.
- **The state is shared**, passed by reference or global. Copying a big state into every call works, but costs O(size) per node.

Pruning (the `allowed` check and any bound) is what makes backtracking fast. It does not change the worst case, which is still exponential, but on real inputs it can cut the visited nodes by many orders of magnitude.

## N-queens with arrays

Place n queens on an n × n board so that no two attack each other. Every row holds exactly one queen, so we choose the column row by row. A cell (r, c) is attacked through its column c, its diagonal r + c and its anti-diagonal r - c + n - 1. Three boolean arrays answer "is this cell attacked?" in O(1).

```cpp run
#include <iostream>
#include <vector>

int n, solutions = 0;
long long nodes = 0;
std::vector<bool> col, d1, d2;

void place(int r) {
    nodes++;
    if (r == n) { solutions++; return; }
    for (int c = 0; c < n; c++) {
        if (col[c] || d1[r + c] || d2[r - c + n - 1]) continue;
        col[c] = d1[r + c] = d2[r - c + n - 1] = true;
        place(r + 1);
        col[c] = d1[r + c] = d2[r - c + n - 1] = false;
    }
}

int main() {
    n = 8;
    col.assign(n, false); d1.assign(2 * n - 1, false); d2.assign(2 * n - 1, false);
    place(0);
    std::cout << solutions << ' ' << nodes << '\n'; //> 92 2057
}
```

Only 2057 nodes are visited. Trying all 8^8 ≈ 1.7 · 10^7 placements, or all 8! = 40320 permutations and checking each one, is far more work: pruning cuts a branch the moment two queens attack each other.

## N-queens with bitmasks

The same search with integers instead of arrays: `cols`, `ld` and `rd` hold attacked columns for the current row. Moving to the next row shifts the diagonal masks by one. `free & -free` isolates the lowest free column.

```cpp run
#include <iostream>

long long solve(int n, unsigned cols, unsigned ld, unsigned rd) {
    unsigned full = (1u << n) - 1;
    if (cols == full) return 1;
    long long total = 0;
    unsigned free = full & ~(cols | ld | rd);
    while (free) {
        unsigned bit = free & -free;
        free -= bit;
        total += solve(n, cols | bit, (ld | bit) << 1, (rd | bit) >> 1);
    }
    return total;
}

int main() {
    for (int n = 4; n <= 10; n++) std::cout << solve(n, 0, 0, 0) << ' ';
    std::cout << '\n'; //> 2 10 4 40 92 352 724
}
```

There is no explicit undo: the state is passed by value in three registers, so "undo" is free. That is a general trick: when the state is a few machine words, pass it by value. For n = 14 (365 596 solutions) this version runs in well under a second; the array version is several times slower.

> [note] `(ld | bit) << 1` can push bits beyond column n - 1. That is harmless because `free` is masked with `full`. With n up to 31 an `unsigned` is wide enough.

## Subset sum with pruning

Find whether some subset of positive numbers sums to exactly S. Sorting in decreasing order and keeping the sum of the remaining elements gives two prunes:

- the current sum already exceeds S: stop (all numbers are positive);
- the current sum plus everything that is left is still below S: stop.

```cpp run
#include <algorithm>
#include <functional>
#include <iostream>
#include <vector>

std::vector<long long> a, rest;
long long target, visited = 0;

bool found(std::size_t i, long long sum) {
    visited++;
    if (sum == target) return true;
    if (i == a.size() || sum > target || sum + rest[i] < target) return false;
    return found(i + 1, sum + a[i]) || found(i + 1, sum);
}

int main() {
    a = {41, 34, 30, 28, 22, 19, 13, 11, 8, 3};
    std::sort(a.begin(), a.end(), std::greater<>());
    rest.assign(a.size() + 1, 0);
    for (int i = (int)a.size() - 1; i >= 0; i--) rest[i] = rest[i + 1] + a[i];
    target = 100;
    bool ok = found(0, 0);
    std::cout << ok << ' ' << visited << '\n'; //> 1 17
}
```

`rest[i]` is the sum of `a[i..]`, precomputed in O(n). The `||` short-circuits: once a solution is found, no more branches are explored. Sorting large numbers first makes the "too big" prune fire early.

## Sudoku with candidate masks

A sudoku solver is backtracking over empty cells. Two improvements make it fast:

1. Keep a 9-bit mask of used digits per row, column and box. The candidates for a cell are `~(row[r] | col[c] | box[b]) & 0x1FF`.
2. Always fill the cell with the **fewest** candidates (the most constrained cell). If some cell has zero candidates, backtrack at once. If it has one, there is no branching at all.

```cpp run
#include <bit>
#include <iostream>
#include <string>

int row[9], col[9], box[9];
std::string g;

bool solve() {
    int best = -1, bestCount = 10;
    for (int i = 0; i < 81; i++) {
        if (g[i] != '.') continue;
        int r = i / 9, c = i % 9, b = r / 3 * 3 + c / 3;
        int cand = ~(row[r] | col[c] | box[b]) & 0x1FF;
        int cnt = std::popcount((unsigned)cand);
        if (cnt < bestCount) { bestCount = cnt; best = i; }
    }
    if (best == -1) return true;               // no empty cells
    int r = best / 9, c = best % 9, b = r / 3 * 3 + c / 3;
    int cand = ~(row[r] | col[c] | box[b]) & 0x1FF;
    for (int d = 0; d < 9; d++) {
        if (!(cand >> d & 1)) continue;
        g[best] = char('1' + d);
        row[r] ^= 1 << d; col[c] ^= 1 << d; box[b] ^= 1 << d;
        if (solve()) return true;
        row[r] ^= 1 << d; col[c] ^= 1 << d; box[b] ^= 1 << d;
    }
    g[best] = '.';
    return false;
}

int main() {
    g = "53..7....6..195....98....6.8...6...34..8.3..17...2...6.6....28....419..5....8..79";
    for (int i = 0; i < 81; i++)
        if (g[i] != '.') {
            int d = g[i] - '1', r = i / 9, c = i % 9;
            row[r] |= 1 << d; col[c] |= 1 << d; box[r / 3 * 3 + c / 3] |= 1 << d;
        }
    std::cout << solve() << ' ' << g.substr(0, 9) << '\n'; //> 1 534678912
}
```

`std::popcount` is C++20 and compiles to a single instruction on modern CPUs. Note the undo of `g[best]` after the loop: the cell must be empty again when we return `false`, or the parent sees a stale digit.

## Partition into k equal sums

Split n numbers into k groups with equal sums. Each group must sum to T = total/k. The search assigns elements one by one to groups. Three prunes matter:

- if `total % k != 0` or the largest element exceeds T, the answer is no;
- sort in decreasing order, so big elements fail early;
- **symmetry**: if an element does not fit into an empty group, it will not fit into any other empty group either, so try only the first empty group.

```cpp run
#include <algorithm>
#include <functional>
#include <iostream>
#include <vector>

std::vector<int> a, load;
int T;
long long nodes = 0;

bool assign(std::size_t i) {
    nodes++;
    if (i == a.size()) return true;
    for (std::size_t g = 0; g < load.size(); g++) {
        if (load[g] + a[i] > T) continue;
        load[g] += a[i];
        if (assign(i + 1)) return true;
        load[g] -= a[i];
        if (load[g] == 0) break;          // all empty groups are the same
    }
    return false;
}

int main() {
    a = {4, 3, 2, 3, 5, 2, 1};
    int k = 4, total = 0;
    for (int x : a) total += x;
    T = total / k;
    std::sort(a.begin(), a.end(), std::greater<>());
    load.assign(k, 0);
    std::cout << (total % k == 0 && assign(0)) << ' ' << nodes << '\n'; //> 1 8
}
```

Eight nodes for seven elements: the search went straight down. Without the symmetry break the same impossible configurations are explored k! times, once per relabeling of the groups.

## Measuring pruning

Pruning does not have a clean formula. The honest way to know if it helps is to count visited nodes (as the examples above do) on the worst inputs you can construct. Typical bad inputs are those with **no** solution: the search must exhaust the tree. For subset sum, many equal numbers with an unreachable odd target defeat the bound prune. Always test the "NO" case with the largest allowed n.

| Problem | No pruning | With pruning (typical) |
|---|---|---|
| 8 queens | 8^8 ≈ 1.7 · 10^7 placements | 2 057 nodes |
| 14 queens | 14^14 ≈ 1.1 · 10^16 | about 2.7 · 10^7 nodes |
| Sudoku, most constrained cell | up to 9^60 | hundreds to thousands of nodes |

## What to put in your notes

- Template: choose, explore, unchoose; every change before the call is undone after it.
- Pass small state (a few integers or bitmasks) by value: the undo is free.
- N-queens: column, r + c and r - c + n - 1 arrays; bitmask version with `free & -free`.
- Subset sum: sort descending, prune by `sum > target` and `sum + rest[i] < target`; `||` stops at the first solution.
- Sudoku: row, column and box masks; fill the cell with the fewest candidates; restore the cell before returning `false`.
- Partition into k: check `total % k`, sort descending, try only the first empty group.
- Worst case stays exponential; measure visited nodes on "no solution" inputs of maximum size.
