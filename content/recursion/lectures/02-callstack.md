# The call stack

Every active function call needs somewhere to store its return address, saved registers, and local variables. On x86-64 Linux, that storage is a contiguous region of memory called the **call stack**.

## What happens on a function call

Under the System V AMD64 ABI used on Linux, arguments do not start on the stack when registers can hold them:

| Kind | Where passed / returned | Overflow when full |
|---|---|---|
| Integer / pointer arguments 1–6 | `rdi`, `rsi`, `rdx`, `rcx`, `r8`, `r9` | pushed onto the stack |
| Floating-point arguments 1–8 | `xmm0`–`xmm7` | pushed onto the stack |
| Struct > 16 bytes by value | copied onto the caller's stack | — |
| Return value (integer / pointer) | `rax` (and `rdx` up to 128 bits) | hidden pointer in `rdi` |
| Return value (floating-point) | `xmm0` (and `xmm1`) | hidden pointer in `rdi` |

The stack pointer register `rsp` holds the address of the current top of the stack. The ABI requires `rsp` to be **16-byte aligned** (`rsp % 16 == 0`) immediately before a `call` instruction.

When a caller invokes a function, five things happen in order:

1. **Arguments** are placed into registers (and onto the stack if there are more than six integer arguments or an oversized struct).
2. **`call target`** subtracts 8 from `rsp`, writes the 8-byte **return address** (the instruction right after `call`) at `[rsp]`, and jumps to `target`. On entry to the callee, `rsp % 16 == 8`.
3. **Callee-saved registers** (`rbx`, `rbp`, `r12`–`r15`) that the callee modifies are pushed onto the stack so the caller's values survive. At `-O0` or with frame pointers enabled, the prologue runs `push rbp; mov rbp, rsp`, restoring 16-byte alignment.
4. **Local variables** are allocated by subtracting a fixed constant from `rsp`, keeping `rsp` 16-byte aligned before any nested `call`.
5. **`ret`** runs after the epilogue restores `rsp` and saved registers. It reads the 8-byte return address from `[rsp]`, adds 8 to `rsp`, and jumps back to the caller.

```cpp run
#include <iostream>

int add_scaled(int a, int b) {
    int sum = a + b;
    return sum * 2;
}

int main() {
    int x = 3, y = 4;
    int z = add_scaled(x, y);
    std::cout << x << ' ' << y << ' ' << z << '\n'; //> 3 4 14
}
```

Here `x` and `y` are passed in `edi` and `esi`, and `sum * 2` returns in `eax`. In optimized builds (`-O2`), a simple function that fits all locals in caller-saved registers (`rax`, `rcx`, `rdx`, `rsi`, `rdi`, `r8`–`r11`) may not even touch stack memory for its locals; only the 8-byte return address is pushed by `call` (and if the function is a leaf—makes no calls—it may use up to 128 bytes below `rsp`, the **red zone**, without adjusting `rsp`).

Together, one call's spilled arguments, return address, saved registers, and local variables form its **stack frame**:

```mem
0x7ffd4c2a196c | main: y      | 4              | 4 bytes (rsp before call = ...60)
0x7ffd4c2a1968 | main: x      | 3              | 4 bytes (+ 8 bytes alignment pad)
0x7ffd4c2a1958 | return addr  | 0x40118a       | 8 bytes, pushed by call
0x7ffd4c2a1950 | saved rbp    | 0x7ffd4c2a1970 | 8 bytes, callee prologue (16B aligned)
0x7ffd4c2a194c | sum          | 7              | 4 bytes, callee local (rsp = ...40)
```

Allocating and freeing a frame takes one subtraction and one addition on `rsp`: O(1) time, with zero heap-allocator bookkeeping.

## The stack grows down

On x86-64 Linux, the main stack starts at a high virtual address near `0x7fff...` (shifted slightly on each run by ASLR) and grows toward **lower** addresses. Each nested call places its frame below its caller's frame.

Taking the address of a local variable forces the compiler to give it a real slot on the stack:

```cpp
#include <iostream>

int probe(int depth) {
    int x = depth;
    std::cout << "depth " << depth << ": " << &x << '\n';
    if (depth == 3) return x;
    return x + probe(depth + 1);
}

int main() {
    return probe(0) == 6 ? 0 : 1;
}
```

The addition after `probe(depth + 1)` prevents tail-call optimization, so all four frames exist at the same time. Typical output on x86-64 Linux looks like this:

```text
depth 0: 0x7ffd4c2a194c
depth 1: 0x7ffd4c2a191c
depth 2: 0x7ffd4c2a18ec
depth 3: 0x7ffd4c2a18bc
```

Every call drops the address of `x` by `0x30` (48 bytes): 8 bytes for the return address, 8 bytes for saved registers, and 32 bytes for locals and 16-byte alignment padding.

Because each call gets its own frame, outer calls keep their local variables untouched while deeper calls run:

```cpp run
#include <cstddef>
#include <iostream>
#include <vector>

void trace(int depth, std::vector<int> &log) {
    int local = depth * 10;
    log.push_back(local);
    if (depth > 0) trace(depth - 1, log);
    log.push_back(local + 1);
}

int main() {
    std::vector<int> log;
    trace(2, log);
    for (std::size_t i = 0; i < log.size(); ++i) {
        if (i) std::cout << ' ';
        std::cout << log[i];
    }
    std::cout << '\n'; //> 20 10 0 1 11 21
}
```

While `trace(0, log)` executes, three distinct `local` integers (`20`, `10`, `0`) coexist at three separate addresses on the stack. As each frame returns, its `local` disappears and the caller resumes with its own copy intact.

## Stack limits and stack overflow

The call stack is bounded. On x86-64 Linux, the default soft limit for the main thread's stack is **8 MiB** (`8192` KiB, or `8,388,608` bytes). You can inspect or change it in a shell with `ulimit -s`:

```text
$ ulimit -s
8192
$ ulimit -s 65536   # raise stack limit to 64 MiB for this shell
```

> [note] `ulimit -s` only affects processes you launch locally; worker threads created with `std::thread` may get smaller stacks, and judges typically enforce an 8 MiB stack (or match the memory limit). Never assume more than 8 MiB when designing recursive code.

Divide `8,388,608` bytes by the size of one frame to find the maximum safe recursion depth:

| Frame contents | Typical frame size | Max depth on 8 MiB |
|---|---|---|
| Trivial helper (no locals spilled) | 16–32 B | ~260,000–520,000 |
| Normal recursive function (a few `int`s) | 48–64 B | ~130,000–174,000 |
| Local `std::array<int, 1024>` | 4,096+ B | ~2,000 |
| Local `std::array<int, 262144>` (1 MiB) | 1,048,576+ B | 7 |
| Local `std::array<int, 2621440>` (10 MiB) | 10,485,760+ B | 0 (crashes on entry) |

In practice, keep recursion depth comfortably below 10^5 on an 8 MiB stack, or rewrite deep linear recursion as an explicit loop.

Past the bottom of the allowed stack sits an unmapped **guard page** (4 KiB). When a call pushes `rsp` into the guard page or exceeds `RLIMIT_STACK`, the CPU raises a page fault, the Linux kernel delivers `SIGSEGV`, and the process dies with **Segmentation fault**. Unlike heap exhaustion (`std::bad_alloc`), a stack overflow cannot be caught with `try` and `catch`.

When compiled with AddressSanitizer (`-fsanitize=address`), ASan registers a separate signal stack via `sigaltstack` so its handler can still run after the main stack runs out. It prints `ERROR: AddressSanitizer: stack-overflow on address 0x...` followed by the repeating call trace:

```cpp run ub
int overflow(int depth) {
    volatile int buf[1024]; // 4096 bytes per frame
    buf[0] = depth;
    return buf[0] + overflow(depth + 1);
}

int main() {
    return overflow(1);
}
```

At 4 KiB per frame, `overflow` exhausts 8 MiB in roughly 2,040 calls and crashes immediately.

## Large local arrays and by-value parameters

Because stack frames hold local arrays directly, declaring a large fixed-size array inside a function inflates every frame of that function. A `std::vector` avoids this: its stack object is only three pointers (24 bytes on x86-64), while the elements live on the heap.

```cpp run
#include <array>
#include <iostream>
#include <vector>

int main() {
    std::array<int, 1024> stack_buf{};
    std::vector<int> heap_buf(1024);
    std::cout << sizeof(stack_buf) << ' ' << sizeof(heap_buf) << '\n'; //> 4096 24
}
```

Even with `std::vector`, do not construct a large `std::vector` inside a deep recursive function—doing so would allocate gigabytes on the heap across 10^4 calls. Allocate the buffer once in the caller and pass it down by reference (`std::vector<int> &`).

The same rule applies to parameters. Under the System V ABI, passing a struct larger than 16 bytes by value copies the entire struct onto the stack on every call; passing by `const &` passes a single 8-byte pointer in a register.

```cpp run
#include <array>
#include <iostream>

bool is_copy(std::array<int, 64> a, const void *orig) {
    return &a != orig;
}

bool is_same(const std::array<int, 64> &a, const void *orig) {
    return &a == orig;
}

int main() {
    std::array<int, 64> buf{};
    std::cout << is_copy(buf, &buf) << ' ' << is_same(buf, &buf) << '\n'; //> 1 1
}
```

Passing a 256-byte `std::array<int, 64>` by value at depth 30,000 copies 7.68 MB of memory and nearly fills an 8 MiB stack by itself. Passing `const &` adds zero bytes of copy and 8 bytes (or 0 bytes, if kept in `rdi`) per frame.

## Returning a pointer or reference to a local

A local variable's lifetime ends the moment its function returns and `rsp` moves back up. Any pointer or reference to that local now points below `rsp` into dead stack space:

```cpp
int *bad_ptr() {
    int x = 42;
    return &x; // bug: x's lifetime ends on return
}

int &bad_ref() {
    int x = 42;
    return x;  // bug: reference outlives the stack frame
}
```

> [ub] Dereferencing a pointer or using a reference to a dead local is undefined behavior. The very next function call reuses those exact stack bytes for its own return address, saved registers, and locals. GCC warns with `-Wreturn-local-addr` and replaces a returned local address with `nullptr`, causing a segfault on use.

If the callee creates a value for the caller, return it by value (`int`, `std::vector<int>`, or a struct—the compiler uses registers or writes directly into the caller's slot via copy elision). If the object must outlive the frame dynamically, return a `std::unique_ptr`.

## Static locals live outside the stack

A `static` local variable has static storage duration, not automatic storage duration. The compiler places it in `.bss` (if zero-initialized) or `.data` (if initialized to a non-zero value), at low virtual addresses alongside global variables rather than at `0x7fff...` on the stack.

```cpp run
#include <iostream>

const int *step(int depth, int &seen) {
    static int calls = 0;
    ++calls;
    seen = calls;
    if (depth == 0) return &calls;
    const int *inner = step(depth - 1, seen);
    return inner == &calls ? &calls : nullptr;
}

int main() {
    int seen = 0;
    const int *addr = step(2, seen);
    std::cout << (addr != nullptr) << ' ' << seen << '\n'; //> 1 3
}
```

`calls` is initialized once on first entry, keeps its value until the program exits, and resides at the exact same address at depth 2, depth 1, and depth 0.

> [note] Because every active frame of a recursive function shares the same `static` local, mutating it inside recursion modifies the value seen by all outer frames. Use `static` locals for call counters or single shared scratch space, never for per-call state.

## What to put in your notes

- System V AMD64 ABI: first 6 integer/pointer args in `rdi, rsi, rdx, rcx, r8, r9`, first 8 float args in `xmm0`–`xmm7`, returns in `rax`/`rdx` or `xmm0`, `rsp` 16-byte aligned before `call`.
- Stack frame parts: spilled args, 8-byte return address (pushed by `call`), saved callee-saved registers (`rbx, rbp, r12`–`r15`), locals, alignment padding.
- Stack growth: high addresses to low addresses; frame allocation/teardown is O(1) (`sub`/`add` on `rsp`).
- Default Linux main-thread stack is 8 MiB (`ulimit -s` prints `8192` KiB); normal frames allow ~100k–250k depth, while large local arrays slash max depth proportionally.
- Stack overflow hits the guard page -> `SIGSEGV` (cannot be caught); ASan catches it via `sigaltstack` and reports `stack-overflow`.
- Prefer `std::vector` (24 bytes on stack) and `const &` for large objects in recursive functions.
- Never return a pointer or reference to a local variable; return by value or smart pointer.
- `static` locals live in `.bss`/`.data`, have one shared address across all calls and depths, and persist until program exit.
