# Patterns, pitfalls and a checklist

## The catalogue

Almost every recursive solution falls into one of a few patterns. Recognizing the pattern tells you the cost and the usual bugs before you write a line.

| Pattern | Shape of the calls | Typical cost | Example |
|---|---|---|---|
| Linear recursion | one call on a smaller input | O(n) time, depth n | sum of a list, digit sum |
| Halving | one call on half the input | O(log n) | binary search, fast power, k-th Hanoi move |
| Divide and conquer | two or more calls on parts, then combine | O(n log n) and similar | merge sort, closest pair, Karatsuba |
| Generation | one call per choice, all leaves visited | number of objects times output size | subsets, permutations |
| Backtracking | generation with pruning and undo | exponential worst case | N-queens, sudoku |
| Memoization | many calls, few distinct arguments | states times work per state | grid paths, digit counting |
| Structural recursion | one call per child of a node | O(n), depth = height | tree size, traversals |
| Parsing | one function per grammar rule | O(n), depth = nesting | expression evaluation |

## Reading the limits

The constraints in a problem statement usually point to the pattern.

| Limit | What it suggests |
|---|---|
| n ≤ 10 to 12 | all permutations |
| n ≤ 20 to 25 | all subsets, or memo over a bitmask |
| n ≤ 40 | two halves of subsets (meet in the middle) |
| n ≤ 500 | O(n^3) memo over intervals |
| n ≤ 10^5 to 10^6 | O(n log n) divide and conquer, or O(n); no deep recursion |
| value up to 10^18, few queries | halving recursion over bits or digits, O(log) per query |

The last row is worth remembering: whenever a number like 2^60 or 10^18 appears as a size, the intended solution never materializes the object. It descends through the structure one level per bit or digit.

## Estimating before coding

Two numbers decide whether a recursion is viable: **total calls** and **maximum depth**.

```cpp run
#include <iostream>

long long calls = 0;
int maxDepth = 0;

void probe(int n, int depth) {
    calls++;
    if (depth > maxDepth) maxDepth = depth;
    if (n <= 1) return;
    probe(n / 2, depth + 1);
    probe(n / 2, depth + 1);
    probe(n / 2, depth + 1);
}

int main() {
    probe(1024, 0);
    std::cout << calls << ' ' << maxDepth << '\n'; //> 88573 10
}
```

Three calls on halves: 3^10 = 59049 leaves and (3^11 - 1) / 2 = 88573 calls in total, depth log2 1024 = 10. Counting calls on small inputs and comparing with the formula is a quick way to confirm an analysis. Then use the rule of thumb: about 10^8 simple calls per second, and about 10^5 frames before the stack becomes a concern (fewer with large frames or under sanitizers).

## Common bugs

**Missing or unreachable base case.** The recursion never stops and the stack overflows.

```cpp run ub
#include <iostream>

int digits(int n) {
    if (n == 0) return 0;          // fine for negative n too: -7 / 10 == 0
    return 1 + digits(n / 10);
}

int countdown(int n) {
    if (n == 0) return 0;          // odd n skips zero
    return 1 + countdown(n - 2);
}

int main() {
    std::cout << digits(-7) << '\n';
    std::cout << countdown(7) << '\n';
}
```

`digits(-7)` is fine, because integer division moves toward zero. `countdown(7)` jumps over 0 and goes on until the counter overflows (UB) or the stack runs out. The safe base case is `n <= 0`, a range rather than a single point.

**Shared state not restored.** In backtracking, a change made before the recursive call must be undone after it, on every path, including early `continue`s and returns. A forgotten undo makes later branches see a corrupted state; the symptom is "works on the first answer, wrong afterwards".

**Copying big arguments.** `void f(std::vector<int> v, ...)` copies the whole vector in every call. With n calls on a vector of size n, an O(n) algorithm becomes O(n^2). Pass by `const&` to read and by `&` to modify.

```cpp run
#include <iostream>
#include <vector>

long long copies = 0;
struct Big {
    std::vector<int> data;
    Big(int n) : data(n) {}
    Big(const Big& o) : data(o.data) { copies += (long long)data.size(); }
};

long long by_value(Big b, int i) { return i == (int)b.data.size() ? 0 : 1 + by_value(b, i + 1); }
long long by_ref(const Big& b, int i) { return i == (int)b.data.size() ? 0 : 1 + by_ref(b, i + 1); }

int main() {
    Big b(1000);
    by_ref(b, 0);
    std::cout << copies << '\n';  //> 0
    by_value(b, 0);
    std::cout << copies << '\n';  //> 1001000
}
```

A thousand calls copied a million integers.

**Overflow in counts.** The number of paths, subsets or permutations exceeds 32 bits quickly: C(34, 17) > 2^31, 13! > 2^31, 2^31 subsets of 31 elements. Use `long long`, `unsigned long long` or a modulus from the start. For a shift, write `1LL << k`, never `1 << k` with k ≥ 31.

**Exponential blow-up without memo.** Two recursive calls on n - 1 and n - 2, or on the same interval split in every possible way, repeat work exponentially. If the same arguments come back, add a memo.

**Stack depth.** Linear recursion over 10^6 elements, DFS on a long chain or a snake-shaped grid, and destroying a long `unique_ptr` list each need a million frames. Use a loop, an explicit stack, or a bounded depth.

## Choosing between recursion and iteration

| Use recursion when | Use iteration when |
|---|---|
| the data or the grammar is recursive (trees, nested input) | the recursion is a simple chain (tail recursion) |
| the depth is small or logarithmic | the depth can reach 10^5 or more |
| the code would need a hand-written stack otherwise | the hot loop must be as fast as possible |
| backtracking with many local variables to restore | the order of states is easy (bottom-up DP) |

Recursion is a tool for writing the solution clearly. When depth or speed becomes a problem, the same logic can always be rewritten with an explicit stack: the stack frame becomes a struct, and the return point becomes a phase field.

## A checklist

Before submitting a recursive solution, go through these questions:

1. Is there a base case for every possible input, including n = 0, empty containers and negative values?
2. Does every call make progress toward the base case?
3. How many calls in total? How deep at most? Do both fit the limits?
4. Are big arguments passed by reference?
5. Is every change to shared state undone after the recursive call?
6. Can the same arguments appear twice? Then is there a memo, and does its key contain everything the answer depends on?
7. Do counts, sums and shifts use 64-bit types?
8. On the deepest allowed input (a chain, a snake, maximum nesting), does it still run under ASan?

## Summary

```cpp run
#include <iostream>

// three faces of one idea: solve a smaller copy of the same problem
long long hanoi_moves(int n) { return n == 0 ? 0 : 2 * hanoi_moves(n - 1) + 1; }
long long gcd(long long a, long long b) { return b == 0 ? a : gcd(b, a % b); }
long long power(long long a, int b) { return b == 0 ? 1 : (b % 2 ? a : 1) * power(a * a, b / 2); }

int main() {
    std::cout << hanoi_moves(20) << ' ' << gcd(1071, 462) << ' ' << power(3, 13) << '\n'; //> 1048575 21 1594323
}
```

## What to put in your notes

- The eight patterns with their call shapes and costs.
- Limits table: n ≤ 12 permutations, ≤ 20 to 25 subsets or bitmask memo, ≤ 500 interval memo, ≤ 10^6 no deep recursion, 10^18 means descend by bits or digits.
- Estimate total calls and maximum depth before coding; about 10^8 calls per second, about 10^5 frames as a safe depth.
- Bugs: point base cases (`n == 0`) that can be skipped, missing undo, copied arguments, 32-bit counts and `1 << k`, missing memo, deep chains.
- Prefer recursion for recursive data and shallow depth; iteration for chains and deep inputs.
- The eight-question checklist.
