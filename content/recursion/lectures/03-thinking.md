# Thinking recursively

A recursive function solves a problem by calling itself on one or more smaller instances of the same problem. The code mirrors the mathematical definition of the task, and every call leaves a frame on the call stack until its subproblems return.

## Base case and recursive step

Every sound recursive function has two parts:

1. **Base case**: the simplest input, answered directly with no recursive call.
2. **Recursive step**: reduces the current input to one or more strictly smaller inputs, calls itself, and combines the results.

Factorial is the canonical example: `0! = 1`, and `n! = n * (n - 1)!` for `n > 0`.

```cpp run
#include <cassert>
#include <iostream>

long long factorial(int n) {
    assert(n >= 0 && n <= 20);
    if (n == 0) return 1;              // base case
    return n * factorial(n - 1);       // recursive step
}

int main() {
    std::cout << factorial(0) << '\n';  //> 1
    std::cout << factorial(5) << '\n';  //> 120
    std::cout << factorial(10) << '\n'; //> 3628800
}
```

`factorial(n)` makes `n + 1` calls and runs in `O(n)` time. On x86-64 Linux (System V ABI, 16-byte stack alignment), a frame of `factorial` takes around 32 bytes (return address, saved registers, and `n`), so `factorial(20)` uses roughly 640 bytes of stack (`O(n)` space). Signed 64-bit `long long` holds up to `20! = 2432902008176640000`; `21!` exceeds `2^63 - 1`.

At the moment `factorial(3)` reaches its base case, four frames sit on the stack simultaneously, growing toward lower addresses:

```mem
0x7fffffffe040 | factorial(3) | n=3, ret=main    | waits for factorial(2)
0x7fffffffe020 | factorial(2) | n=2, ret=fact(3) | waits for factorial(1)
0x7fffffffe000 | factorial(1) | n=1, ret=fact(2) | waits for factorial(0)
0x7fffffffdfe0 | factorial(0) | n=0, ret=fact(1) | base case returns 1
```

> [note] Choose the simplest base case that stops the chain. Using `n == 0` handles `factorial(0)` directly; using `n <= 1` saves one frame for positive `n` and still handles `0`.

## The leap of faith

When designing a recursive function, do not trace every nested call down to the bottom in your head. That mental unrolling collapses past depth three or four. Instead, take the **leap of faith**:

1. Verify the base cases return the exact answer for the smallest valid inputs.
2. Assume every recursive call on a strictly smaller valid input already returns the exact right answer.
3. Write the recursive step assuming that contract holds.

Consider summing and finding the maximum of a half-open vector range `[l, r)`, where `0 <= l <= r <= v.size()`. Half-open ranges are idiomatic in C++ because `r - l` is the element count and `[l, l)` represents an empty range naturally.

- For `range_sum`: if `l >= r`, the range is empty, so return `0`. Otherwise assume `range_sum(v, l + 1, r)` returns the sum of `[l + 1, r)`, and add `v[l]`.
- For `range_max`: the maximum of an empty range is undefined, so require `l < r`. The base case is a single element (`l + 1 == r`), returning `v[l]`. Otherwise assume `range_max(v, l + 1, r)` returns the maximum of `[l + 1, r)`, and take `std::max` with `v[l]`.

```cpp run
#include <algorithm>
#include <cassert>
#include <cstddef>
#include <iostream>
#include <vector>

long long range_sum(const std::vector<int> &v, std::size_t l, std::size_t r) {
    assert(r <= v.size());
    if (l >= r) return 0;
    return v[l] + range_sum(v, l + 1, r);
}

int range_max(const std::vector<int> &v, std::size_t l, std::size_t r) {
    assert(l < r && r <= v.size());
    if (l + 1 == r) return v[l];
    return std::max(v[l], range_max(v, l + 1, r));
}

int main() {
    std::vector<int> a{4, -2, 9, 3, 7};
    std::cout << range_sum(a, 0, a.size()) << '\n'; //> 21
    std::cout << range_sum(a, 1, 4) << '\n';        //> 10
    std::cout << range_sum(a, 2, 2) << '\n';        //> 0
    std::cout << range_max(a, 0, a.size()) << '\n'; //> 9
    std::cout << range_max(a, 3, 5) << '\n';        //> 7
}
```

Both functions run in `O(n)` time and `O(n)` stack space for `n = r - l` elements. Passing `v` by `const &` avoids copying the vector (`O(1)` per frame instead of `O(n)`). Even so, a linear recursion of depth `n` is limited by the stack: the default `8 MiB` thread stack on x86-64 Linux holds roughly `130,000` to `260,000` frames at 32–64 bytes each, so calling `range_sum` on `1,000,000` elements will overflow the stack. Splitting `[l, r)` in half cuts depth to `O(log n)`, covered in Chapter 06.

## Proving correctness by induction

The leap of faith is **strong induction** written as code:

1. **Base case**: prove the function returns the right result for minimal inputs.
2. **Inductive step**: assume the function is correct for all valid inputs strictly smaller than the current one, and prove the expression in the recursive step produces the right result for the current input.

Strong induction (assuming all smaller inputs work, not only `n - 1`) is essential whenever a step jumps by more than one, such as halving an exponent in fast power:

- `x^0 = 1`.
- If `e` is even (`e = 2k`): `x^e = (x^k)^2`.
- If `e` is odd (`e = 2k + 1`): `x^e = x * (x^k)^2`.

```cpp run
#include <iostream>

long long ipow(long long x, unsigned long long e) {
    if (e == 0) return 1;
    long long half = ipow(x, e / 2);
    long long sq = half * half;
    return (e % 2 == 0) ? sq : x * sq;
}

int main() {
    std::cout << ipow(2, 0) << '\n';  //> 1
    std::cout << ipow(2, 10) << '\n'; //> 1024
    std::cout << ipow(3, 13) << '\n'; //> 1594323
}
```

Proof for `ipow(x, e)` (assuming the result fits in `long long`):

- **Base case** (`e = 0`): returns `1 = x^0`.
- **Inductive step** (`e > 0`): since `0 <= floor(e / 2) < e`, the strong induction hypothesis gives `half == x^(floor(e / 2))`. When `e = 2k`, `sq == x^(2k) == x^e`. When `e = 2k + 1`, `x * sq == x * x^(2k) == x^e`.

Saving `half` in a local variable makes `ipow` execute one recursive call per bit of `e`: depth is `floor(log2(e)) + 1` (at most 64 frames, ~2 KiB of stack for any 64-bit `e`), so both time and stack space are `O(log e)`. Writing `ipow(x, e / 2) * ipow(x, e / 2)` instead would make two identical calls at every level and degrade time to `O(e)`.

## Termination and decreasing measures

Induction proves *partial* correctness: if the function returns, the answer is right. To prove it always returns (**total correctness**), exhibit a **decreasing measure** (variant) `M(args)`: an integer expression such that:

1. `M(args) >= 0` for all valid inputs.
2. Every recursive call satisfies `M(next) < M(current)`.
3. Reaching `M = 0` (or below a fixed threshold) hits a base case.

Because a strictly decreasing sequence of non-negative integers must be finite, the recursion cannot run forever.

For the Euclidean algorithm `gcd(a, b)` with `a >= 0, b >= 0`, choose `M(a, b) = b`:

- When `b = 0`, the base case returns `a`.
- When `b > 0`, the recursive call is `gcd(b, a % b)`, and remainder satisfies `0 <= a % b < b`, so `M` strictly decreases on every call.

```cpp run
#include <cassert>
#include <iostream>

long long gcd(long long a, long long b) {
    assert(a >= 0 && b >= 0);
    if (b == 0) return a;
    return gcd(b, a % b);
}

int main() {
    std::cout << gcd(48, 18) << '\n';  //> 6
    std::cout << gcd(17, 0) << '\n';   //> 17
    std::cout << gcd(0, 17) << '\n';   //> 17
    std::cout << gcd(101, 10) << '\n'; //> 1
}
```

In fact, `b` drops much faster than 1 per step: after any two calls, `b` is at least halved. For 64-bit inputs (`a, b < 2^63`), `gcd` never exceeds ~90 frames (~3 KiB of stack) and runs in `O(log min(a, b))` time.

For `digit_sum(n)`, the measure is `M(n) = n`: dividing by `10` shrinks `n` down to a single digit in `floor(log10(n)) + 1` calls (at most 20 frames for any 64-bit `unsigned long long`).

```cpp run
#include <iostream>

int digit_sum(unsigned long long n) {
    if (n < 10) return static_cast<int>(n);
    return static_cast<int>(n % 10) + digit_sum(n / 10);
}

int main() {
    std::cout << digit_sum(0) << '\n';     //> 0
    std::cout << digit_sum(7) << '\n';     //> 7
    std::cout << digit_sum(90421) << '\n'; //> 16
}
```

## Strings and base conversion

Some recursive functions shrink an interval from both ends or perform their work *after* the recursive call returns.

To check if `s[l..r)` is a palindrome, measure the length `M(l, r) = r - l`. When `r - l <= 1`, a string of 0 or 1 characters is always a palindrome. Otherwise compare `s[l]` and `s[r - 1]`; if equal, recurse on `(l + 1, r - 1)`, decreasing `M` by `2`.

```cpp run
#include <cassert>
#include <cstddef>
#include <iostream>
#include <string_view>

bool is_palindrome(std::string_view s, std::size_t l, std::size_t r) {
    assert(l <= r && r <= s.size());
    if (r - l <= 1) return true;
    if (s[l] != s[r - 1]) return false;
    return is_palindrome(s, l + 1, r - 1);
}

int main() {
    std::string_view a = "radar", b = "abba", c = "abca";
    std::cout << is_palindrome(a, 0, a.size()) << '\n'; //> 1
    std::cout << is_palindrome(b, 0, b.size()) << '\n'; //> 1
    std::cout << is_palindrome(c, 0, c.size()) << '\n'; //> 0
    std::cout << is_palindrome("", 0, 0) << '\n';       //> 1
}
```

> [cpp] Passing `std::string_view` passes a pointer and a size (16 bytes total in two registers on x86-64) with zero heap allocation. Passing `std::string` by value would copy the characters on every call, turning an `O(n)` check into `O(n^2)`.

Printing an integer in binary highlights call-order symmetry. Evaluating `n % 2` produces bits from least significant to most significant (backwards). Placing the recursive call `print_binary(n / 2)` *before* `std::cout << (n % 2)` prints the higher bits first as the stack unwinds, needing no temporary string or array.

```cpp run
#include <iostream>

void print_binary(unsigned long long n) {
    if (n >= 2) print_binary(n / 2);
    std::cout << (n % 2);
}

int main() {
    print_binary(0);  std::cout << '\n'; //> 0
    print_binary(1);  std::cout << '\n'; //> 1
    print_binary(13); std::cout << '\n'; //> 1101
    print_binary(32); std::cout << '\n'; //> 100000
}
```

Because `n == 0` skips the recursive call and outputs `0`, non-zero inputs stop at `n == 1` and never emit a leading `0`. Depth is `floor(log2(n)) + 1 <= 64` frames.

## Missing or wrong base cases

A recursion fails to terminate when any of three bugs occurs:

- **Missing base case**: every path makes a recursive call.
- **Unreachable base case**: the step skips over the base condition (for example, checking `n == 0` when stepping by `n - 2` from an odd `n`, or passing `n < 0` to `factorial`).
- **Non-decreasing measure**: a step does not strictly shrink `M` (for instance, `ipow(x, n)` calling `ipow(x, (n + 1) / 2)` when `n = 1` calls `ipow(x, 1)` forever).

```cpp run ub
int bad_fib(int n) {
    if (n == 0) return 0; // missing base case for n == 1
    return bad_fib(n - 1) + bad_fib(n - 2);
}

int main() {
    return bad_fib(3);
}
```

Here `bad_fib(3)` calls `bad_fib(2)`, which calls `bad_fib(1)`, which calls `bad_fib(0)` (returns `0`) and `bad_fib(-1)`. From `-1`, the left call `bad_fib(n - 1)` descends `-1, -2, -3, ...` without ever hitting `0`.

> [ub] On x86-64 Linux, unbounded non-tail recursion pushes frames past the `8 MiB` stack limit in roughly `10^5`–`5 * 10^5` calls and hits the stack guard page (`SIGSEGV`, reported as `stack-overflow` by ASan). If a compiler rewrites a faulty tail-recursive call into a loop under `-O2`, it becomes an infinite hang (or signed integer overflow UB) instead of a crash.

## Recursion versus a loop

Any recursion can be written as a loop. When each call makes at most one recursive call (linear recursion), converting to a loop eliminates all stack frames and cuts extra memory to `O(1)`.

```cpp run
#include <cassert>
#include <iostream>

long long gcd_iter(long long a, long long b) {
    assert(a >= 0 && b >= 0);
    while (b != 0) {
        long long r = a % b;
        a = b;
        b = r;
    }
    return a;
}

long long ipow_iter(long long x, unsigned long long e) {
    long long res = 1;
    while (e > 0) {
        if (e % 2 == 1) res *= x;
        e /= 2;
        if (e == 0) break;
        x *= x;
    }
    return res;
}

int main() {
    std::cout << gcd_iter(48, 18) << '\n'; //> 6
    std::cout << ipow_iter(3, 13) << '\n'; //> 1594323
}
```

Checking `if (e == 0) break;` before `x *= x` avoids an extra squaring on the final iteration that could overflow `long long` even when `x^e` itself fits.

| Criterion | Recursion | Loop |
|---|---|---|
| Extra space (single recursive call) | `O(d)` stack (~16–64 B/frame) | `O(1)` registers |
| Safe depth on x86-64 Linux | ~`10^5` calls (`8 MiB` stack) | not limited by stack |
| Extra space (branching calls) | `O(depth)` call stack | `O(depth)` manual `std::vector` |
| Clarity on trees, grids, grammars | direct | requires manual state stack |

Prefer a loop when a linear recursion could reach `10^5`+ depth (like summing a million-element vector) and `O(1)` space is trivial. Keep recursion when depth is `O(log n)` (`gcd`, `ipow`, `print_binary`, divide and conquer) or when the algorithm branches across trees, permutations, or grammars, where a loop would just reimplement the call stack by hand.

## What to put in your notes

- Base case and recursive step: what each does and why both are required.
- The leap of faith: verify base cases, assume strictly smaller calls return the right result, and write the step from that assumption without unrolling nested calls.
- Proving correctness by strong induction (needed when steps jump to `n / 2` or `a % b`).
- Proving termination with a non-negative integer measure `M` that strictly decreases on every call.
- Concrete stack limit on x86-64 Linux: `8 MiB` thread stack, ~16–64 bytes per frame, ~`10^5` frames safe limit for non-tail recursion.
- `ipow` stores `half = ipow(x, e / 2)` once (`O(log e)` instead of `O(e)`); `is_palindrome` takes `std::string_view` (`O(1)` per call instead of `O(n)` copies); `print_binary` prints after the recursive call to reverse bit order without a buffer.
- Missing or unreachable base cases (`n - 2` skipping `0` without `n == 1`) cause stack overflow or infinite loops.
- When to write a loop (`O(n)` depth linear tasks) versus keeping recursion (`O(log n)` depth or branching).
