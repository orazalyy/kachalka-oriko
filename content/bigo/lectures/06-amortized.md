# Amortized analysis

## Worst single operation versus sequence cost

A single `std::vector::push_back` usually writes one value and increments a pointer, taking about 1 ns. Occasionally the buffer is full, so `push_back` allocates a new buffer and moves `n` existing elements, taking `Theta(n)` time.

Multiplying the worst single operation by `n` gives `O(n^2)` for `n` insertions, which is wrong by a factor of `n`. The expensive resize cannot happen on every step because each resize creates space for many cheap insertions.

**Amortized analysis** bounds the total cost `T(n)` of *any* valid sequence of `n` operations starting from an empty structure. The **amortized cost** per operation is `T(n) / n`. It says nothing about individual calls: one call can still cost `Theta(n)`, while the sequence averages `O(1)` per call.

## Dynamic array doubling and the aggregate method

The **aggregate method** computes the exact worst-case cost `T(n)` of `n` operations as a sum and divides by `n`.

Start with an empty dynamic array (`capacity = 0`). When `size == capacity`, allocate a buffer of size `max(1, 2 * capacity)`, move all existing elements into it, and append the new element. Over `n` insertions:

- Writing the `n` new elements costs `n` writes.
- Reallocations occur when `size` reaches `1, 2, 4, ..., 2^k < n`, copying `1 + 2 + 4 + ... + 2^k < n` elements.

Total element writes across all `n` calls are strictly less than `2n`, so the amortized cost per `push_back` is `O(1)`.

### Why fixed-step growth is quadratic

Suppose the buffer instead grows by a constant step `k` each time it fills. Over `n` insertions, it reallocates `floor(n / k)` times, copying `k, 2k, 3k, ...` elements:

`T_copy(n) = k + 2k + ... + (floor(n/k) - 1) * k = Theta(n^2 / k)`

For `n = 10^6` `int`s and `k = 1000`, there are `999` reallocations copying about `5 * 10^8` elements (`2 GiB` of memory traffic, hundreds of milliseconds). Doubling performs `20` reallocations and copies at most `2^20 - 1 ~ 10^6` elements (`4 MiB`, under `2 ms`). Fixed-step growth has `Theta(n)` amortized cost per insertion.

```cpp run
#include <cstddef>
#include <iostream>

std::size_t sim_linear(int n, std::size_t step) {
    std::size_t cap = 0, sz = 0, copies = 0;
    for (int i = 0; i < n; ++i) {
        if (sz == cap) {
            copies += sz;
            cap += step;
        }
        ++sz;
    }
    return copies;
}

std::size_t sim_double(int n) {
    std::size_t cap = 0, sz = 0, copies = 0;
    for (int i = 0; i < n; ++i) {
        if (sz == cap) {
            copies += sz;
            cap = cap == 0 ? 1 : cap * 2;
        }
        ++sz;
    }
    return copies;
}

int main() {
    std::cout << sim_linear(10000, 100) << '\n'; //> 495000
    std::cout << sim_double(10000) << '\n';      //> 16383
}
```

### Why the growth factor matters

Any constant factor `a > 1` gives `O(1)` amortized cost. If reallocations occur at sizes `m_0, m_1, ..., m_r < n` with `m_j ~ a m_j-1`, the geometric series of copies sums to at most `(n)/(a - 1)`:

| Growth factor `a` | Max total copies | Amortized writes / push | Max unused capacity |
|---|---|---|---|
| `2.0` | `n` | `2` | `50%` |
| `1.5` | `2n` | `3` | `33%` |
| `1.25` | `4n` | `5` | `20%` |

Smaller factors trade extra copies for less wasted memory. A factor below the golden ratio `phi ~ 1.618` also lets the allocator reuse old freed blocks later: once `1 + a + ... + a^(k-2) >= a^k` (with growth factor `a`), adjacent previously freed buffers coalesce into enough space for a future growth step. With `a = 2`, every new block is larger than the sum of all previous freed blocks combined.

## The accounting method

In the **accounting method**, each operation is assigned an artificial **amortized cost** `amort_c_i`. When `amort_c_i > c_i`, the excess `amort_c_i - c_i` is stored as credit on the data structure. When `amort_c_i < c_i`, stored credit pays the difference. As long as total credit never drops below zero, `sum amort_c_i >= sum c_i` holds for every sequence.

For dynamic array doubling, charge `amort_c_i = 3` per `push_back`:

- `1` unit pays to write the new element.
- `1` unit stays on the new element to pay its own copy at the next resize.
- `1` unit is placed on one element from the older half whose credit was already spent.

Right after growing from capacity `m` to `2m`, elements in `[0, m)` have `0` credit and `[m, 2m)` are empty. Over the next `m` insertions into `[m, 2m)`, each insertion pairs with one element in `[0, m)` and deposits `1` credit on both. When capacity `2m` fills, all `2m` elements hold `1` credit each, paying the full `2m`-element copy without borrowing.

### Stack with multipop

Consider a stack supporting `push(x)`, `pop()`, and `multipop(k)`, which pops `min(k, size)` elements. A single `multipop` can pop all `n` items in `Theta(n)` time, yet any sequence of `n` operations takes `O(n)` total time.

Assign `amort_c(push) = 2` and `amort_c(pop) = amort_c(multipop) = 0`:

- `push` spends `1` unit to insert the element and stores `1` credit on it.
- Every pop in `pop` or `multipop` consumes the `1` credit on the removed element.

Credit equals the current stack size, so it is never negative. Total cost of `n` operations is at most `2n`, giving `O(1)` amortized cost per operation.

```cpp run
#include <algorithm>
#include <iostream>
#include <vector>

struct Stack {
    std::vector<int> data;
    int ops = 0;

    void push(int x) {
        data.push_back(x);
        ++ops;
    }

    void multipop(int k) {
        int count = std::min(k, static_cast<int>(data.size()));
        for (int i = 0; i < count; ++i) {
            data.pop_back();
            ++ops;
        }
    }
};

int main() {
    Stack s;
    for (int i = 0; i < 100; ++i) {
        s.push(i);
        if (i == 49 || i == 99) s.multipop(100);
    }
    std::cout << s.ops << ' ' << s.data.size() << '\n'; //> 200 0
}
```

## The potential method

Instead of tracking credit on individual items, the **potential method** defines a scalar function `Phi(D_i)` of the whole state `D_i` after step `i`, with `Phi(D_0) = 0` and `Phi(D_i) >= 0` for all `i`. The amortized cost of step `i` is:

`amort_c_i = c_i + Phi(D_i) - Phi(D_i-1)`

Summing over `n` operations makes the potential differences telescope:

`sum of amort_c_i = sum of c_i + Phi(D_n) - Phi(D_0) >= sum of c_i` (sums over `i = 1 .. n`)

For dynamic array doubling with `n` elements and capacity `C >= 1` (`n >= C/2`), let `Phi = 2n - C >= 0` (and `Phi = 0` when `C = 0`):

- **No resize** (`n < C`): `c_i = 1`, `Delta Phi = 2`, so `amort_c_i = 3`.
- **Resize** (`n = C`, new `C' = 2C`, new `n' = C + 1`): `c_i = C + 1`, and `Delta Phi = (2(C + 1) - 2C) - (2C - C) = 2 - C`, so `amort_c_i = (C + 1) + (2 - C) = 3`.

### Binary counter

Consider incrementing a `k`-bit binary counter starting from `0`. Flipping one bit costs `1`. Incrementing from `01111111` to `10000000` flips `8` bits (`Theta(k)` worst case).

Define `Phi(D_i)` as the number of `1`-bits in the counter. Initially `Phi(D_0) = 0` and always `Phi(D_i) >= 0`. If an increment flips `t` trailing `1`s to `0` and one `0` to `1`:

- Actual cost: `c_i = t + 1`.
- Potential change: `Delta Phi = 1 - t`.
- Amortized cost: `amort_c_i = (t + 1) + (1 - t) = 2`.

Over `n` increments, total bit flips are at most `2n`, so each increment is `O(1)` amortized.

```cpp run
#include <array>
#include <cstddef>
#include <iostream>

int main() {
    std::array<int, 8> bits{};
    int flips = 0;
    for (int step = 0; step < 16; ++step) {
        std::size_t i = 0;
        while (i < bits.size() && bits[i] == 1) {
            bits[i] = 0;
            ++flips;
            ++i;
        }
        if (i < bits.size()) {
            bits[i] = 1;
            ++flips;
        }
    }
    std::cout << flips << '\n'; //> 31
}
```

## Queue from two stacks

Two stacks `in` and `out` implement a FIFO queue: `enqueue(x)` pushes `x` onto `in`, and `dequeue()` pops from `out`. When `out` is empty, `dequeue()` transfers every element from `in` to `out`, reversing their order.

```mem
0x1000 | in  | [4, 5]    | newest items wait on in (top = 5)
0x1020 | out | [3, 2, 1] | oldest items ready on out (top = 1)
```

A single `dequeue()` that triggers a transfer of `m` items takes `2m + 1` stack operations (`Theta(n)` worst case). Set `Phi = 2 * |in| >= 0`, counting `1` stack push or pop as `1` unit of cost:

- `enqueue`: `c_i = 1`, `Delta Phi = +2 => amort_c_i = 3`.
- `dequeue` without transfer: `c_i = 1`, `Delta Phi = 0 => amort_c_i = 1`.
- `dequeue` transferring `m` items: `c_i = 2m + 1` (`m` pops from `in`, `m` pushes to `out`, `1` pop from `out`), `Delta Phi = -2m => amort_c_i = 1`.

Every queue operation has amortized cost at most `3`, so any sequence of `n` operations executes at most `3n` stack operations.

```cpp run
#include <iostream>
#include <vector>

struct Queue {
    std::vector<int> in, out;
    int stack_ops = 0;

    void enqueue(int x) {
        in.push_back(x);
        ++stack_ops;
    }

    int dequeue() {
        if (out.empty()) {
            while (!in.empty()) {
                out.push_back(in.back());
                in.pop_back();
                stack_ops += 2;
            }
        }
        int val = out.back();
        out.pop_back();
        ++stack_ops;
        return val;
    }
};

int main() {
    Queue q;
    for (int i = 1; i <= 5; ++i) q.enqueue(i);
    std::cout << q.dequeue() << ' ' << q.dequeue() << '\n'; //> 1 2
    q.enqueue(6);
    std::cout << q.dequeue() << ' ' << q.dequeue() << ' '
              << q.dequeue() << ' ' << q.dequeue() << '\n'; //> 3 4 5 6
    std::cout << q.stack_ops << '\n';                       //> 24
}
```

## Amortized versus average and breaking amortization

Amortized analysis and average-case analysis answer different questions:

| Guarantee | Source of bound | Adversarial input | Single-call guarantee |
|---|---|---|---|
| Worst-case `O(1)` | Every single step | Safe | Always `O(1)` |
| Amortized `O(1)` | Worst sequence of `n` steps | Safe | One call can take `Theta(n)` |
| Average-case `O(1)` | Random input or randomness | Can force `Theta(n)` every step | One call can take `Theta(n)` |

An `O(1)` amortized structure still suffers single-operation latency spikes. Reallocating a `std::vector` of `10^7` `int`s copies `40 MiB` and stalls for several milliseconds; for heavy objects with heap fields, one `push_back` can stall for tens of milliseconds and miss a `16.6 ms` frame deadline.

Amortization also breaks when an operation repeatedly crosses a resize threshold or discards capacity:

- **Shrinking at half capacity**: if a dynamic array shrinks to `C/2` as soon as `n < C/2`, alternating `push` and `pop` at `n = C/2` reallocates on every step (`Theta(n)` per operation). Shrinking only when `n <= C/4` restores `O(1)` amortized cost (with `Phi = |2n - C|` for `n >= C/2` and `Phi = C/2 - n` for `n < C/2`, a shrink at `n = C/4` drops potential by `C/4 - 1`).
- **Calling `shrink_to_fit()` inside a growth loop**: forcing capacity back down to `size` turns every subsequent `push_back` into an `O(n)` reallocation.

`std::vector::pop_back` never reduces capacity, so oscillating at the capacity boundary does not reallocate.

```cpp run
#include <cstddef>
#include <iostream>
#include <vector>

int main() {
    std::vector<int> v{1, 2, 3, 4}; // size == 4, capacity == 4
    std::size_t reallocs = 0;
    for (int i = 0; i < 1000; ++i) {
        std::size_t old_cap = v.capacity();
        v.push_back(i);
        if (v.capacity() != old_cap) ++reallocs;
        v.pop_back();
    }
    std::cout << reallocs << ' ' << v.capacity() << '\n'; //> 1 8
}
```

## std::vector and realloc in practice

On x86-64 Linux with GCC (`libstdc++`), `std::vector` is 24 bytes (three pointers: start, finish, and end of storage) and doubles capacity starting from `0 -> 1 -> 2 -> 4 -> 8 ...`

```cpp run
#include <cstddef>
#include <iostream>
#include <vector>

int main() {
    std::vector<int> v;
    std::cout << v.capacity();
    for (int i = 0; i < 9; ++i) {
        std::size_t old = v.capacity();
        v.push_back(i);
        if (v.capacity() != old) std::cout << ' ' << v.capacity();
    }
    std::cout << '\n'; //> 0 1 2 4 8 16
}
```

`std::vector` does not expand its buffer in place with a `realloc`-style call:

- `std::allocator<T>` provides only `allocate` and `deallocate`, with no in-place resize operation.
- C++ objects have identity, constructors, and destructors rather than being raw bytes. Relocating an object to a new address must run its move or copy constructor and destroy the old object.
- Even for raw byte buffers, `realloc` can only grow in place when adjacent heap space is free (or via Linux `mremap` page remapping for large `mmap` blocks above `128 KiB`). Once neighboring heap chunks are occupied, `realloc` allocates a new block and copies all `n` bytes, which is still `Theta(n)`.

> [cpp] `std::vector` relocates elements with `std::move_if_noexcept`. If your type's move constructor is not marked `noexcept` and the type is copyable, reallocation **copies** every element instead of moving it to preserve the strong exception guarantee.

```cpp run
#include <iostream>
#include <vector>

struct Slow {
    static inline int copies = 0, moves = 0;
    Slow() = default;
    Slow(const Slow &) { ++copies; }
    Slow(Slow &&) { ++moves; } // missing noexcept
};

struct Fast {
    static inline int copies = 0, moves = 0;
    Fast() = default;
    Fast(const Fast &) { ++copies; }
    Fast(Fast &&) noexcept { ++moves; }
};

int main() {
    std::vector<Slow> a;
    for (int i = 0; i < 5; ++i) a.emplace_back();
    std::cout << Slow::copies << ' ' << Slow::moves << '\n'; //> 7 0

    std::vector<Fast> b;
    for (int i = 0; i < 5; ++i) b.emplace_back();
    std::cout << Fast::copies << ' ' << Fast::moves << '\n'; //> 0 7
}
```

> [note] When the final count `n` is known in advance, call `v.reserve(n)` once. It allocates `n` slots upfront, giving `O(1)` worst-case `push_back` with zero reallocations and zero wasted capacity.

## What to put in your notes

- Aggregate method: sum total work of `n` steps and divide by `n`; why doubling copies `< n` items while `+k` growth copies `Theta(n^2 / k)`.
- Growth factor `a > 1`: total copies `<= n / (a - 1)`; smaller `a` saves space and (`a < 1.618`) lets freed blocks be reused.
- Accounting method: `amort_c_i` stored as non-negative credit on elements (`3` for `push_back`; `2` for `push` with `multipop`).
- Potential method: `amort_c_i = c_i + Phi(D_i) - Phi(D_i-1)` with `Phi >= Phi_0`; `Phi = 2n - C` for dynamic arrays, `Phi = popcount` for a binary counter, `Phi = 2|in|` for a two-stack queue.
- Amortized `O(1)` holds for adversarial sequences, unlike average-case `O(1)`, but a single call can still take `Theta(n)` time.
- Shrinking an array requires hysteresis (`n <= C/4 -> C/2`, not `n < C/2`).
- `std::vector` doubles capacity, cannot use `realloc`, and falls back from moves to copies unless the move constructor is `noexcept`.
