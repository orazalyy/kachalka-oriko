# Tail recursion and removing recursion

## What a tail call is

A call inside function `g` is a **tail call** if `g` does no work after the call returns, other than immediately returning its value (or returning from a `void` function). If the callee is `g` itself, the function is **tail recursive**.

```cpp run
#include <iostream>

int sum_non_tail(int n) {
    if (n <= 0) return 0;
    return n + sum_non_tail(n - 1); // addition waits until the call returns
}

int gcd_tail(int a, int b) {
    if (b == 0) return a;
    return gcd_tail(b, a % b);      // nothing happens after the call returns
}

int main() {
    std::cout << sum_non_tail(5) << '\n'; //> 15
    std::cout << gcd_tail(48, 18) << '\n'; //> 6
}
```

In `sum_non_tail(n)`, `n` must stay alive while `sum_non_tail(n - 1)` runs, so every active call needs its own stack frame. In `gcd_tail(a, b)`, `a % b` is computed *before* the call, and nothing in `gcd_tail`'s frame is ever read again.

```mem
0x7fff1060 | sum_non_tail(4) | n = 4, ret -> main | waits to compute 4 + ...
0x7fff1040 | sum_non_tail(3) | n = 3, ret -> n=4  | waits to compute 3 + ...
0x7fff1020 | sum_non_tail(2) | n = 2, ret -> n=3  | waits to compute 2 + ...
0x7fff1000 | sum_non_tail(1) | n = 1, ret -> n=2  | waits to compute 1 + ...
```

A function with two recursive calls such as `fib(n - 1) + fib(n - 2)` has no tail calls: even the second call waits for `+` to add the first result.

## Accumulator parameters

Many recursive functions combine results on the way back up. To make them tail recursive, move the pending operation *before* the call by adding an **accumulator parameter** `acc` that carries the partial answer downward.

```cpp run
#include <iostream>

long long fact_acc(int n, long long acc = 1) {
    if (n <= 1) return acc;
    return fact_acc(n - 1, acc * n);
}

int main() {
    std::cout << fact_acc(6) << '\n'; //> 720
}
```

Instead of computing `((1 * 2) * 3) * 4` while unwinding four frames, `fact_acc` computes `(((1 * 4) * 3) * 2)` on the way down and returns `acc` at the base case. Reordering operations works only when the operation is associative, such as addition, multiplication modulo `m`, `min`, or `max`.

If the accumulated result is a container such as `std::string` or `std::vector<int>`, passing `acc` by value copies O(n) bytes at each of the n calls, turning O(n) work into O(n^2). Pass a mutable reference instead: the function returns `void`, and the recursive call stays in tail position.

```cpp run
#include <cstddef>
#include <iostream>
#include <string>

void filter_digits(const std::string& s, std::size_t i, std::string& out) {
    if (i == s.size()) return;
    if (s[i] >= '0' && s[i] <= '9') out.push_back(s[i]);
    filter_digits(s, i + 1, out); // tail call: nothing runs after this line
}

int main() {
    std::string out;
    filter_digits("a1b23c4", 0, out);
    std::cout << out << '\n'; //> 1234
}
```

## Tail call optimization in GCC

On x86-64 Linux, GCC enables `-foptimize-sibling-calls` at `-O2`, `-O3`, and `-Os`. When a call is in tail position and satisfies the ABI rules, GCC overwrites the argument registers (`rdi`, `rsi`, ...) and emits a `jmp` instead of `call`. No return address is pushed and no new stack frame is allocated: stack space drops from O(d) frames (typically 32 to 64 bytes each) to O(1) space.

> [note] C++20 does not guarantee tail call optimization. Even with `-O2`, several common C++ patterns force GCC to keep `call` and grow the stack by O(d) frames.

GCC cannot turn a tail call into a jump in these cases:

1. **Non-trivial destructors in scope.** C++ destroys local objects in reverse construction order *after* the `return` expression finishes. A local `std::string`, `std::vector`, or `std::unique_ptr` runs its destructor after the callee returns, so the caller's frame must stay on the stack.
2. **A local's address or reference passed to the callee.** If the caller passes `&local` or binds a reference parameter to a local variable, the callee may dereference it while executing. Reusing the caller's frame would overwrite `local`.
3. **Unoptimized builds (`-O0`) and sanitizers.** At `-O0`, sibling-call optimization is off. Under AddressSanitizer (`-fsanitize=address`) at `-O0` (and often when locals have ASan redzones), stack instrumentation prevents frame reuse.

```cpp
#include <string>

int helper(const int* p, int n);

int has_destructor(int n) {
    std::string tag = "step";
    if (n <= 0) return static_cast<int>(tag.size());
    return has_destructor(n - 1); // NOT tail-optimizable: ~tag() runs after return
}

int local_escapes(int n) {
    int local = n;
    if (n <= 0) return 0;
    return helper(&local, n - 1); // NOT tail-optimizable: helper may read local
}
```

| Pattern | GCC `-O2` | GCC `-O0` or ASan at `-O0` | Stack space for depth d |
|---|---|---|---|
| Clean tail call, trivial locals | `jmp` (reuses frame) | `call` (new frame) | O(1) at `-O2`, O(d) at `-O0` |
| Local with destructor (`std::string`) | `call` | `call` | O(d) always |
| Pointer or ref to local passed down | `call` | `call` | O(d) always |
| Non-tail call (`n * f(n - 1)`) | `call` (or loop rewrite) | `call` | O(d) unless rewritten |

## Converting tail recursion to a loop

Because a tail call needs nothing from the current frame, any tail-recursive function translates mechanically into a `while` loop:

1. Turn parameters into local variables.
2. Wrap the body in `while (true)`.
3. Replace each base-case `return val;` with `return val;`.
4. Replace `return f(e1, e2, ...);` by updating the parameters to `e1, e2, ...` and continuing the loop.

```cpp run
#include <iostream>

long long pow_mod(long long base, long long exp, long long mod) {
    long long acc = 1 % mod;
    base %= mod;
    while (exp > 0) {
        if (exp % 2 == 1) acc = (acc * base) % mod;
        base = (base * base) % mod;
        exp /= 2;
    }
    return acc;
}

int main() {
    std::cout << pow_mod(2, 10, 1000) << '\n'; //> 24
}
```

When one new parameter depends on an old value of another, compute the new value into a temporary before overwriting. Writing `a = b; b = a % b;` in `gcd` corrupts `a` before `a % b` runs.

```cpp run
#include <iostream>

int gcd_iter(int a, int b) {
    while (b != 0) {
        int next = a % b;
        a = b;
        b = next;
    }
    return a;
}

int main() {
    std::cout << gcd_iter(48, 18) << '\n'; //> 6
}
```

The iterative version runs in guaranteed O(1) stack space (32 bytes or fewer in one frame) regardless of optimization flags, destructors, or sanitizers.

## Converting general recursion to an explicit stack

Non-tail recursion has work left after a recursive call returns, or makes two or more recursive calls. A plain loop cannot discard the caller's variables, so you store pending frames yourself in a `std::vector` on the heap.

When all work happens *before* the recursive calls (pre-order), each frame only needs the node or arguments. To match the exact left-to-right visit order of recursion, push children onto the stack in reverse order.

```cpp run
#include <iostream>
#include <vector>

int main() {
    std::vector<std::vector<int>> children = {{1, 2}, {3, 4}, {}, {}, {}};
    std::vector<int> st = {0};
    const char* sep = "";
    while (!st.empty()) {
        int u = st.back();
        st.pop_back();
        std::cout << sep << u;
        sep = " ";
        for (auto it = children[u].rbegin(); it != children[u].rend(); ++it) {
            st.push_back(*it);
        }
    }
    std::cout << '\n'; //> 0 1 3 4 2
}
```

When work happens *between* or *after* recursive calls (in-order, post-order, subtree sums, or entry/exit timestamps), turn the function into a small state machine. Store the local state and a `phase` field in a `Frame` struct:

- `phase == 0`: entry work, then advance to `phase = 1`.
- `phase == 1`: pick the next child or subproblem, advance the child index, and push the child frame. When no children remain, advance to `phase = 2`.
- `phase == 2`: post-order work (using results finished by children), then `pop_back()`.

```cpp run
#include <cstddef>
#include <iostream>
#include <vector>

struct Frame { int u, p; std::size_t i; int phase; };

int main() {
    std::vector<std::vector<int>> adj = {{1, 2}, {0, 3, 4}, {0}, {1}, {1}};
    std::vector<int> sz(5), tin(5), tout(5);
    int timer = 0;

    std::vector<Frame> st;
    st.push_back({0, -1, 0, 0});
    while (!st.empty()) {
        Frame& cur = st.back();
        if (cur.phase == 0) {
            tin[cur.u] = timer++;
            sz[cur.u] = 1;
            cur.phase = 1;
        } else if (cur.phase == 1) {
            while (cur.i < adj[cur.u].size() && adj[cur.u][cur.i] == cur.p) cur.i++;
            if (cur.i < adj[cur.u].size()) {
                int u = cur.u;
                int v = adj[u][cur.i++];
                st.push_back({v, u, 0, 0}); // cur may dangle after push_back
            } else {
                cur.phase = 2;
            }
        } else {
            tout[cur.u] = timer++;
            if (cur.p != -1) sz[cur.p] += sz[cur.u];
            st.pop_back();
        }
    }
    std::cout << sz[0] << ' ' << sz[1] << ' ' << tout[0] << '\n'; //> 5 3 9
}
```

> [ub] `std::vector::push_back` may reallocate the buffer and invalidate `cur` (`Frame& cur = st.back()`). Always read fields out of `cur` before `push_back`, and never touch `cur` afterward in that iteration.

On x86-64, `Frame` above is 24 bytes (`16` bytes if `i` is `uint32_t`). A path of 10^6 nodes uses 24 MB on the heap instead of overflowing the 8 MiB call stack. If a simulated function needs to return a value to its parent, store that value in a shared `ret` variable (read by the parent when it resumes) or write it directly into `st[st.size() - 2]` before popping.

## When depth is a real limit

On x86-64 Linux, the default stack size limit (`ulimit -s`) is **8 MiB** (`8,388,608` bytes). Every non-leaf `call` pushes an 8-byte return address and keeps `%rsp` 16-byte aligned before `call`. Even a tiny recursive function with a couple of saved registers uses 32 to 64 bytes per frame at `-O2`; at `-O0` or under ASan, frames routinely reach 128 to 256 bytes because of spilled locals and redzones.

| Frame size | Max frames in 8 MiB | Typical build |
|---|---|---|
| 32 B | ≈ 2.6 × 10^5 | Tiny DFS, `-O2` |
| 64 B | ≈ 1.3 × 10^5 | Typical tree DFS, `-O2` |
| 128 B | ≈ 6.5 × 10^4 | `-O0` or several local arrays/vectors |
| 256 B | ≈ 3.2 × 10^4 | `-O0` with ASan/UBSan redzones |

Depth in the **10^5 to 10^6** range is where stack overflow strikes in practice. A balanced binary tree with 10^6 nodes has depth around 20 (less than 2 KiB of stack, completely safe), whereas a skewed line graph of 2 × 10^5 nodes reaches depth 2 × 10^5 and crashes with `SIGSEGV`. When worst-case depth can reach 10^5, convert to a loop or an explicit `std::vector` stack.

## Growing the stack as a last resort

When you cannot rewrite a deep recursive routine immediately, two Linux mechanisms raise the stack limit. Treat both as last resorts.

1. **`ulimit -s` in the shell.** Running `ulimit -s 65536` raises the main thread's stack limit to 64 MiB (`ulimit -s unlimited` removes the soft cap up to the hard limit). This only changes the environment on your machine: it does not apply on an online judge or another user's system, and it does not enlarge stacks created for worker threads.
2. **A thread with an explicit stack size.** Standard `std::thread` has no stack-size parameter in C++20, so on Linux you use POSIX `pthread_attr_setstacksize`.

```cpp
#include <pthread.h>

void* worker(void* arg) {
    // Deep recursion runs here on the 64 MiB stack.
    return arg;
}

void run_with_large_stack() {
    pthread_attr_t attr;
    pthread_attr_init(&attr);
    pthread_attr_setstacksize(&attr, 64ULL * 1024 * 1024); // 64 MiB
    pthread_t tid;
    pthread_create(&tid, &attr, worker, nullptr);
    pthread_attr_destroy(&attr);
    pthread_join(tid, nullptr);
}
```

Both workarounds are non-portable, still waste per-frame ABI overhead, and fail if a sandbox caps virtual address space or forbids threads. An explicit `std::vector` stack has none of these drawbacks.

## What to put in your notes

- Definition of a tail call and why `n + f(n - 1)` is not one.
- Moving work into an accumulator parameter, and using a mutable reference instead of copying a container.
- Why GCC's `-O2` tail-call jump (`jmp`) is not guaranteed: non-trivial destructors, escaping local addresses, `-O0`, and ASan.
- Mechanical conversion of tail recursion to a `while` loop (watch out for dependent parameter updates).
- Converting general recursion to a `std::vector<Frame>` state machine with `phase` (`0` enter, `1` next child, `2` exit) and the `push_back` reference-invalidation trap.
- Concrete stack limit on x86-64 Linux: 8 MiB default, 32–128+ B per frame, crashing around 10^5–10^6 frames.
- Why `ulimit -s` and `pthread_attr_setstacksize` are last resorts compared to an explicit `std::vector` stack.
