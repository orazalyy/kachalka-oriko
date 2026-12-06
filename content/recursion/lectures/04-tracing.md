# Tracing recursion

## Call trees on paper

A call tree shows every function invocation as a node and every recursive call as an edge downward. Leaves are base cases that return without calling further.

```text
                fib(4)
               /      \
          fib(3)      fib(2)
          /    \      /    \
      fib(2)  fib(1) fib(1) fib(0)
      /    \
  fib(1)  fib(0)
```

Read the tree in depth-first order: go down the left branch to a leaf, return its value, then descend the right branch. The whole tree does not sit in memory at once. Only the single path from the root to the active node exists on the call stack at any instant.

On x86-64 Linux, the default thread stack (`ulimit -s`) is 8 MiB (`8,388,608` bytes). GCC aligns the stack pointer to 16 bytes before each `call`, so a small scalar frame takes at least 16 bytes (8 bytes for the return address plus saved registers and locals) and typically 32 to 48 bytes at `-O0`. For `fib(4)`, the tree has 9 nodes in total, while the maximum stack depth is 4 frames (roughly 128 bytes).

## Work before vs. after the recursive call

Where you place statements relative to the recursive call decides whether they run while the stack grows or while it unwinds.

```cpp run
#include <iostream>

void print_down(int n) {
    if (n <= 0) return;
    std::cout << n << (n == 1 ? "" : " "); // before the call
    print_down(n - 1);
}

void print_up(int n) {
    if (n <= 0) return;
    print_up(n - 1);
    std::cout << (n == 1 ? "" : " ") << n; // after the call
}

int main() {
    print_down(4);
    std::cout << '\n'; //> 4 3 2 1
    print_up(4);
    std::cout << '\n'; //> 1 2 3 4
}
```

In `print_down(4)`, each frame prints its own `n` before pushing the next frame. In `print_up(4)`, no frame prints until `print_up(0)` hits the base case and returns. Every suspended frame resumes after the call and prints its saved `n` from deepest to shallowest.

At the deepest point of `print_up(3)`, before `print_up(0)` returns, the stack looks like this on x86-64 Linux:

```mem
0x7fffffffe040 | main::ret  | ...       | caller frame
0x7fffffffe020 | f(3)::n    | 3         | ret addr + locals = 32 B frame
0x7fffffffe000 | f(2)::n    | 2         | stack grows downward (-32 B)
0x7fffffffdfe0 | f(1)::n    | 1         | deepest active frame before base case
```

Both functions make n + 1 calls and reach depth n + 1 frames. At 32 bytes per frame, `print_up(100'000)` uses about 3.2 MiB and succeeds; `print_up(300'000)` exceeds 8 MiB and crashes with a segmentation fault (`SIGSEGV`) at `-O0`.

## Indentation tracing with a depth parameter

When a call tree has more than a handful of nodes, add a `depth` parameter that increases by `1` on each recursive call. Printing a prefix proportional to `depth` turns stdout into the call tree itself.

```cpp run
#include <iostream>

int trace_fib(int n, int depth = 0) {
    for (int i = 0; i < depth; ++i) std::cout << "| ";
    std::cout << "fib(" << n << ")\n";
    if (n <= 1) {
        for (int i = 0; i < depth; ++i) std::cout << "| ";
        std::cout << "-> " << n << '\n';
        return n;
    }
    int a = trace_fib(n - 1, depth + 1);
    int b = trace_fib(n - 2, depth + 1);
    int res = a + b;
    for (int i = 0; i < depth; ++i) std::cout << "| ";
    std::cout << "-> " << res << '\n';
    return res;
}

int main() {
    trace_fib(3);
    //> fib(3)
    //> | fib(2)
    //> | | fib(1)
    //> | | -> 1
    //> | | fib(0)
    //> | | -> 0
    //> | -> 1
    //> | fib(1)
    //> | -> 1
    //> -> 2
}
```

> [note] In C++20, the operands of `+` are unsequenced with respect to each other. Writing `trace_fib(n - 1, d + 1) + trace_fib(n - 2, d + 1)` lets the compiler evaluate the right call before the left one. Bind each subcall to its own variable (`a`, then `b`) whenever trace order matters.

Printing indentation costs O(d) characters at depth d. On linear recursion of depth n, printing every level takes O(n^2) characters, so keep trace inputs small (n ≤ 10).

## Counting calls

To measure work without flooding stdout, pass a counter by reference and increment it at the top of every call.

```cpp run
#include <cstdint>
#include <iostream>

int fib(int n, std::uint64_t &calls) {
    ++calls;
    if (n <= 1) return n;
    int a = fib(n - 1, calls);
    int b = fib(n - 2, calls);
    return a + b;
}

void report(int n) {
    std::uint64_t calls = 0;
    int val = fib(n, calls);
    std::cout << "n=" << n << " val=" << val << " calls=" << calls << '\n';
}

int main() {
    report(0); //> n=0 val=0 calls=1
    report(3); //> n=3 val=2 calls=5
    report(5); //> n=5 val=5 calls=15
    report(6); //> n=6 val=8 calls=25
}
```

Each call does O(1) work besides its children, so total time is proportional to the call count C(n) = C(n - 1) + C(n - 2) + 1 = 2 F(n+1) - 1. Depth grows linearly while call count grows exponentially (O(φ^n), where φ ≈ 1.618).

| n | `fib(n)` calls | Max depth | Stack at 48 B/frame | `print_up(n)` calls |
|---|---|---|---|---|
| 5 | 15 | 6 frames | 288 B | 6 |
| 10 | 177 | 11 frames | 528 B | 11 |
| 20 | 21,891 | 21 frames | 1,008 B | 21 |
| 40 | 331,160,281 | 41 frames | 1,968 B | 41 |

At `n = 40`, `fib` uses under 2 KiB of stack yet executes over 331 million calls, taking roughly half a second on a modern x86-64 core.

> [ub] Returning `int` in `fib` overflows signed 32-bit `int` (max `2,147,483,647`) at `fib(47) = 2,971,215,073`. Signed integer overflow is undefined behavior in C++20; use `std::uint64_t` for larger Fibonacci numbers, up to `fib(93)`.

## Multiple recursive calls per frame

A function can make two or more recursive calls with work before, between, and after them. Each call suspends the current frame at a distinct resume address on the stack.

```cpp run
#include <iostream>

void ruler(int n) {
    if (n <= 0) return;
    ruler(n - 1);
    std::cout << n << ' ';
    ruler(n - 1);
}

int main() {
    ruler(1);
    std::cout << '\n'; //> 1
    ruler(2);
    std::cout << '\n'; //> 1 2 1
    ruler(3);
    std::cout << '\n'; //> 1 2 1 3 1 2 1
}
```

Trace `ruler(3)` as an in-order traversal of a binary tree of height 3:

1. `ruler(3)` suspends at its first call, running `ruler(2)`.
2. `ruler(2)` prints `1 2 1` and returns to the line after the first call inside `ruler(3)`.
3. `ruler(3)` prints `3`.
4. `ruler(3)` calls `ruler(2)` a second time, printing `1 2 1` again.

For `ruler(n)`, the number of printed integers is 2^n - 1, the total number of calls (including the base cases `ruler(0)`) is 2^(n+1) - 1, and the maximum stack depth is n + 1 frames.

## Mutual recursion and forward declarations

Two or more functions are mutually recursive when they call each other in a cycle. Because C++ parses declarations top-to-bottom, the first function cannot call the second unless the second has already been declared.

```cpp bad
bool is_even(unsigned n) {
    return n == 0 ? true : is_odd(n - 1); // error: 'is_odd' was not declared
}

bool is_odd(unsigned n) {
    return n == 0 ? false : is_even(n - 1);
}

int main() { return is_even(4); }
```

Place a forward declaration (`bool is_odd(unsigned n);`) above `is_even` so the compiler knows its parameter and return types before seeing its body.

```cpp run
#include <iostream>

bool is_odd(unsigned n);

bool is_even(unsigned n) {
    return n == 0 ? true : is_odd(n - 1);
}

bool is_odd(unsigned n) {
    return n == 0 ? false : is_even(n - 1);
}

int main() {
    std::cout << std::boolalpha << is_even(4) << ' ' << is_odd(4) << '\n'; //> true false
    std::cout << std::boolalpha << is_even(7) << ' ' << is_odd(7) << '\n'; //> false true
}
```

Trace `is_even(4)`: `is_even(4)` -> `is_odd(3)` -> `is_even(2)` -> `is_odd(1)` -> `is_even(0)` -> `true`. Both functions sit on the same call stack, alternating frames up to depth n + 1. With 32-byte frames at `-O0`, `n = 400'000` overflows an 8 MiB stack; always prefer `n % 2 == 0` in real code.

Mutual recursion shines when parsing nested grammars, where each grammar rule maps to one function. Here `expr` handles `+`, `term` handles `*`, and `factor` handles digits and parenthesized `(expr)`:

```cpp run
#include <cstddef>
#include <iostream>
#include <string_view>

int parse_expr(std::string_view s, std::size_t &i);

int parse_factor(std::string_view s, std::size_t &i) {
    if (s[i] == '(') {
        ++i;
        int val = parse_expr(s, i);
        ++i;
        return val;
    }
    return s[i++] - '0';
}

int parse_term(std::string_view s, std::size_t &i) {
    int val = parse_factor(s, i);
    while (i < s.size() && s[i] == '*') {
        ++i;
        val *= parse_factor(s, i);
    }
    return val;
}

int parse_expr(std::string_view s, std::size_t &i) {
    int val = parse_term(s, i);
    while (i < s.size() && s[i] == '+') {
        ++i;
        val += parse_term(s, i);
    }
    return val;
}

int main() {
    std::size_t i = 0;
    std::cout << parse_expr("2*(3+4)+5", i) << '\n'; //> 19
}
```

The recursion cycle is `parse_expr` -> `parse_term` -> `parse_factor` -> `parse_expr` (only entered on `'('`). Each pair of nested parentheses adds 3 frames to the stack, so k nested parentheses reach depth 3k + 3 frames while `+` and `*` chains stay at constant depth inside `while` loops.

## Predicting output of tricky recursive programs

Most mistakes when tracing unfamiliar recursion come from mixing up per-frame state with shared state. Follow four rules on paper:

1. Separate local state (value parameters and local variables, saved per frame) from shared state (references `&`, pointers, `static` locals, globals).
2. Mark the suspension point of every frame before jumping into a child call.
3. Never reuse the return value of an earlier branch if shared state changed in between.
4. Check sequencing: semicolons, `&&`, `||`, `,`, and `?:` force left-to-right order; `+` and comma-separated function arguments do not.

Consider a function with one value parameter `n` and one reference parameter `x`:

```cpp run
#include <iostream>

int mystery(int n, int &x) {
    if (n <= 0) {
        ++x;
        return x;
    }
    int a = mystery(n - 1, x);
    x += n;
    int b = mystery(n - 1, x);
    return a + b;
}

int main() {
    int x = 0;
    int ans = mystery(2, x);
    std::cout << ans << ' ' << x << '\n'; //> 18 8
}
```

Assuming `mystery(1, x)` returns `4` both times gives the wrong answer `8`. Tracing `x` through every step in order reveals why:

| Step | Active call | Action | `x` after | Return |
|---|---|---|---|---|
| 1 | `mystery(2, x)` | enters `a = mystery(1, x)` | `0` | — |
| 2 | `mystery(1, x)` | calls `mystery(0, x)` (`++x`) | `1` | `1` |
| 3 | `mystery(1, x)` | `x += 1`, calls `mystery(0, x)` | `3` | `3` |
| 4 | `mystery(1, x)` | returns `1 + 3` | `3` | `4` |
| 5 | `mystery(2, x)` | `a = 4`, runs `x += 2`, calls `b = mystery(1, x)` | `5` | — |
| 6 | `mystery(1, x)` | calls `mystery(0, x)` | `6` | `6` |
| 7 | `mystery(1, x)` | `x += 1`, calls `mystery(0, x)` | `8` | `8` |
| 8 | `mystery(1, x)` | returns `6 + 8` | `8` | `14` |
| 9 | `mystery(2, x)` | returns `4 + 14` | `8` | `18` |

The second `mystery(1, x)` starts with `x = 5` instead of `0`, so its return value jumps from `4` to `14`.

## What to put in your notes

- Call tree vs. call stack: total nodes is total work, longest root-to-leaf path is peak stack depth (about 32–48 B per frame on x86-64 GCC out of 8 MiB).
- Work before the recursive call runs going down (`n..1`); work after runs while unwinding (`1..n`).
- Indentation tracing with `depth`: keep inputs small (O(d) per line), and separate subcalls into local variables because `+` has unsequenced operands in C++20.
- Counting calls via `std::uint64_t &calls`: naive `fib(n)` takes 2 F(n+1) - 1 calls at depth n + 1.
- Two recursive calls per frame suspend at two distinct return addresses (`ruler(n)` prints 2^n - 1 values in 2^(n+1) - 1 calls).
- Mutual recursion needs a forward declaration; nested grammars cycle through `expr` -> `term` -> `factor` -> `expr` at depth 3k + 3 for k nested parentheses.
- When tracing by hand, track value parameters per frame and reference/shared variables in a single global column.
