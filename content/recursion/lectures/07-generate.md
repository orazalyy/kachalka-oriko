# Generating subsets, combinations and permutations

## Count before you generate

Generation problems output every object of some kind. Before writing code, count the objects: the count is a lower bound on the running time, and it tells you whether the task is possible at all.

| Objects | Count | n = 10 | n = 20 | n = 30 |
|---|---|---|---|---|
| Subsets of n | 2^n | 1 024 | 1 048 576 | 1.07 · 10^9 |
| k-subsets, k = 3 | C(n, 3) | 120 | 1 140 | 4 060 |
| Permutations | n! | 3 628 800 | 2.4 · 10^18 | 2.7 · 10^32 |
| Balanced bracket strings of length 2n | Catalan C(n) | 16 796 | 6.6 · 10^9 | 3.8 · 10^15 |

Printing 10^7 short lines takes roughly a second. So listing permutations stops being realistic around n = 10 or 11, and subsets around n = 23. Beyond that a problem either asks for a count, or for the k-th object, or it prunes most of the search.

## Subsets: include or exclude

The simplest generator walks over the elements and, for each, makes two recursive calls: one where the element is in the subset and one where it is not. The current subset lives in a vector passed by reference: push before the call, pop after it.

```cpp run
#include <iostream>
#include <vector>

void subsets(const std::vector<int>& a, std::size_t i, std::vector<int>& cur) {
    if (i == a.size()) {
        std::cout << '{';
        for (int x : cur) std::cout << x;
        std::cout << "} ";
        return;
    }
    cur.push_back(a[i]);       // include a[i]
    subsets(a, i + 1, cur);
    cur.pop_back();            // undo
    subsets(a, i + 1, cur);    // exclude a[i]
}

int main() {
    std::vector<int> a{1, 2, 3}, cur;
    subsets(a, 0, cur);
    std::cout << '\n'; //> {123} {12} {13} {1} {23} {2} {3} {} 
}
```

The call tree is a full binary tree of depth n with 2^n leaves and 2^(n+1) - 1 calls. The depth is only n, so the stack is never a concern here; time is.

> [note] The program prints a space after every subset, including the last one. When the exact output format matters, print a separator between items instead of after each one.

## Subsets as bitmasks

The same 2^n subsets correspond to the integers 0 ... 2^n - 1: bit i of the mask says whether element i is in. This iterative twin is often shorter and faster.

```cpp run
#include <iostream>
#include <vector>

int main() {
    std::vector<int> a{3, 5, 9};
    int n = (int)a.size(), hits = 0;
    for (int mask = 0; mask < (1 << n); mask++) {
        int sum = 0;
        for (int i = 0; i < n; i++)
            if (mask >> i & 1) sum += a[i];
        if (sum == 14) { hits++; std::cout << mask << ' '; }
    }
    std::cout << "| " << hits << '\n'; //> 6 | 1
}
```

Mask 6 is binary 110: elements 1 and 2, that is 5 + 9 = 14. Bitmasks fit n ≤ 62 in a `uint64_t`, but iterating over all masks is only feasible for n up to about 25. Recursion has one advantage over the mask loop: it can **prune**, skipping a whole subtree as soon as a partial choice is hopeless. Masks cannot skip anything.

## Combinations of k from n

To list k-element subsets in lexicographic order, choose elements in increasing index order. The next element starts after the previous one, and we stop early when not enough elements are left.

```cpp run
#include <iostream>
#include <vector>

int calls = 0;
void combos(int n, int k, int start, std::vector<int>& cur) {
    calls++;
    if ((int)cur.size() == k) {
        for (int x : cur) std::cout << x;
        std::cout << ' ';
        return;
    }
    int need = k - (int)cur.size();
    for (int v = start; v <= n - need + 1; v++) {   // leave room for the rest
        cur.push_back(v);
        combos(n, k, v + 1, cur);
        cur.pop_back();
    }
}

int main() {
    std::vector<int> cur;
    combos(5, 3, 1, cur);
    std::cout << "| calls " << calls << '\n'; //> 123 124 125 134 135 145 234 235 245 345 | calls 20
}
```

Without the bound `v <= n - need + 1` the loop would enter branches that can never reach size k. Here that would cost a few extra calls; for k close to n it is the difference between C(n, k) and 2^n calls.

## Permutations with a used array

A permutation picks, at each position, any element not picked yet. A `std::vector<bool> used` tracks what is taken. Trying candidates in increasing order produces permutations in lexicographic order.

```cpp run
#include <iostream>
#include <string>
#include <vector>

void perms(const std::string& s, std::vector<bool>& used, std::string& cur) {
    if (cur.size() == s.size()) { std::cout << cur << ' '; return; }
    for (std::size_t i = 0; i < s.size(); i++) {
        if (used[i]) continue;
        used[i] = true; cur.push_back(s[i]);
        perms(s, used, cur);
        cur.pop_back(); used[i] = false;
    }
}

int main() {
    std::string s = "abc", cur;
    std::vector<bool> used(s.size());
    perms(s, used, cur);
    std::cout << '\n'; //> abc acb bac bca cab cba
}
```

Each leaf costs O(n) to print, and the loop at each level scans n candidates, so the total is O(n · n!).

## Permutations with duplicates

With repeated letters the code above prints `aab` twice. The fix: sort the input, and at each position skip a candidate equal to the previous one if the previous one is **not** used. That rule means "of identical letters, always take them in left-to-right order", so each distinct arrangement is built exactly once.

```cpp run
#include <algorithm>
#include <iostream>
#include <string>
#include <vector>

int printed = 0;
void perms(const std::string& s, std::vector<bool>& used, std::string& cur) {
    if (cur.size() == s.size()) { std::cout << cur << ' '; printed++; return; }
    for (std::size_t i = 0; i < s.size(); i++) {
        if (used[i]) continue;
        if (i > 0 && s[i] == s[i - 1] && !used[i - 1]) continue;
        used[i] = true; cur.push_back(s[i]);
        perms(s, used, cur);
        cur.pop_back(); used[i] = false;
    }
}

int main() {
    std::string s = "baa", cur;
    std::sort(s.begin(), s.end());
    std::vector<bool> used(s.size());
    perms(s, used, cur);
    std::cout << "| " << printed << '\n'; //> aab aba baa | 3
}
```

The number printed is the multinomial 3! / (2! 1!) = 3.

## std::next_permutation

The standard library rearranges a range into the next permutation in lexicographic order and returns `false` after the last one. It handles duplicates correctly and needs no recursion.

```cpp run
#include <algorithm>
#include <iostream>
#include <vector>

int main() {
    std::vector<int> v{1, 2, 2};
    int count = 0;
    do { count++; } while (std::next_permutation(v.begin(), v.end()));
    std::cout << count << '\n'; //> 3
}
```

Start from the sorted order, or you only get the permutations after the starting one. One call is O(n) in the worst case and O(1) amortized.

## The k-th object directly

Often you need only the k-th object, with k up to 10^18. Then you never generate the ones before it: you count how many objects start with each possible first choice and skip whole blocks.

For permutations of 1..n: there are (n-1)! permutations starting with each value. The first element is the floor((k-1)/(n-1)!)-th unused value; then continue with k reduced modulo (n-1)!.

```cpp run
#include <iostream>
#include <vector>

std::vector<int> kth_perm(int n, unsigned long long k) {   // k is 1-based
    std::vector<unsigned long long> fact(n + 1, 1);
    for (int i = 1; i <= n; i++) fact[i] = fact[i - 1] * i;
    std::vector<int> pool, res;
    for (int i = 1; i <= n; i++) pool.push_back(i);
    k--;
    for (int left = n; left >= 1; left--) {
        unsigned long long block = fact[left - 1];
        int idx = (int)(k / block);
        res.push_back(pool[idx]);
        pool.erase(pool.begin() + idx);
        k %= block;
    }
    return res;
}

int main() {
    for (int x : kth_perm(4, 10)) std::cout << x;
    std::cout << '\n'; //> 2341
    for (int x : kth_perm(20, 2432902008176640000ULL)) std::cout << x << ' ';
    std::cout << '\n'; //> 20 19 18 17 16 15 14 13 12 11 10 9 8 7 6 5 4 3 2 1
}
```

20! = 2 432 902 008 176 640 000 still fits in `unsigned long long` (the limit is about 1.8 · 10^19); 21! does not. The cost is O(n^2) because of `erase`, which is nothing for n = 20. The same "count, then skip blocks" idea finds the k-th combination, the k-th balanced bracket string, or the rank of a given object. When the counts are not given by a formula, they come from a memoized recursion (chapter 9).

## What to put in your notes

- Count objects first: 2^n, C(n, k), n!, Catalan numbers; about 10^7 printed lines per second.
- Include or exclude recursion: push, recurse, pop, recurse; 2^(n+1) - 1 calls, depth n.
- Bitmask loop over 0..2^n - 1 is the iterative twin, but cannot prune.
- Combinations: next index starts after the previous; bound `v <= n - need + 1`.
- Permutations: `used` array, candidates in increasing order give lexicographic order; O(n · n!).
- Duplicates: sort, skip `s[i] == s[i-1] && !used[i-1]`.
- `std::next_permutation` from the sorted order; returns `false` after the last.
- The k-th object: skip blocks of size (n-1)! (or any count); 20! fits in 64 bits, 21! does not.
