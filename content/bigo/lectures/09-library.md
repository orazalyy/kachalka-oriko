# Complexity of C++ standard library operations

## Iterator categories and std::distance

Standard library algorithms state their complexity in iterator operations, not just element counts. The same algorithm can take O(log n) time on a `std::vector` and O(n) time on a `std::list`.

| Category | O(1) operations | Examples |
|---|---|---|
| Input / Output | `++it`, single-pass read or write | `std::istream_iterator`, `std::back_insert_iterator` |
| Forward | `++it`, multi-pass | `std::forward_list` |
| Bidirectional | `++it`, `--it` | `std::list`, `std::set`, `std::map` |
| Random access | `it + k`, `it2 - it1`, `it[k]` | `std::deque` |
| Contiguous (C++20) | random access, adjacent in memory | `std::vector`, `std::string`, `std::array`, `T *` |

`std::distance(first, last)` and `std::advance(it, k)` pick their implementation at compile time from the iterator category. On random-access and contiguous iterators they compute `last - first` and `it += k` in O(1). On forward and bidirectional iterators they execute `++it` one node at a time in Theta(n).

> [note] Calling `std::distance(c.begin(), it)` inside a loop over a `std::list` or `std::set` turns an O(n) scan into O(n^2).

## std::vector, std::copy and std::memmove

On x86-64 Linux, a `std::vector<T>` header is 24 bytes (three pointers: begin, end of elements, end of capacity). In GCC's libstdc++, growing a full vector doubles its capacity (`1, 2, 4, 8, ...`).

- `push_back`: amortized O(1), worst-case O(n) when capacity runs out and every element moves to a new buffer. Reallocation moves elements only if `T`'s move constructor is `noexcept` (or `T` is non-copyable); otherwise it copies. Call `reserve(n)` when the target size is known to skip intermediate reallocations.
- `pop_back` and `operator[]`: O(1).
- `insert` and `erase` at index `i`: O(n - i), so O(n) in the middle or at the front because every trailing element shifts.

```cpp run
#include <cstddef>
#include <iostream>
#include <vector>
int main() {
    std::vector<int> v;
    int reallocs = 0;
    std::size_t cap = v.capacity();
    for (int i = 0; i < 16; ++i) {
        v.push_back(i);
        if (v.capacity() != cap) { ++reallocs; cap = v.capacity(); }
    }
    std::cout << reallocs << ' ' << cap << '\n'; //> 5 16
    v.insert(v.begin(), 99);
    std::cout << v[0] << ' ' << v[1] << ' ' << v.capacity() << '\n'; //> 99 0 32
}
```

`std::copy(first, last, out)` always takes Theta(n) time in the number of elements—it is never O(1). When the iterators are contiguous and `T` is trivially copyable (such as `int`, `double`, or plain structs), GCC lowers `std::copy` to `std::memmove` (`__builtin_memmove`). Instead of an element-by-element loop, `std::memmove` copies 32- or 64-byte SIMD lanes at ~20–50 GB/s in cache (~10 GB/s in RAM), so shifting 10^6 `int`s (4 MB) takes roughly 0.2–0.5 ms. `std::copy` handles overlapping ranges shifted left (`out < first`); `std::copy_backward` shifts overlapping ranges right; `std::memmove` handles both directions.

## std::deque and std::list

`std::deque` stores elements across fixed-size contiguous chunks indexed by a small array of block pointers. In libstdc++, each chunk is 512 bytes (128 `int`s per block, or 1 element when `sizeof(T) >= 512`).

- `push_front`, `push_back`, `pop_front`, `pop_back`, and `operator[]` are all O(1): growing at either end allocates one new chunk without copying existing elements.
- `operator[]` needs two pointer dereferences plus division and remainder by the chunk capacity, making random access roughly 2–3x slower than `std::vector`.
- `insert` and `erase` in the middle take O(n), shifting whichever end is closer (at most n/2 elements).

`std::list` is a doubly linked list. Every node is a separate heap allocation containing `prev` and `next` pointers (16 bytes on x86-64), the element, and glibc allocator metadata (~16 bytes; minimum 32-byte chunk for `std::list<int>`).

- `push_front`, `push_back`, `insert`, `erase`, and `splice` (given an iterator) are O(1) with no element copies or shifts. `size()` is O(1) since C++11.
- There is no `operator[]`. Advancing `k` steps takes O(k) time. A full scan is O(n) operations, yet out-of-cache pointer hops stall on DRAM (~50–80 ns per miss), making large scans 10x–50x slower than `std::vector`.

```mem
0x1000 | vector buffer | [10][20][30][40]              | 16 contiguous bytes (1 cache line)
0x2000 | deque block   | [10][20]...[128 ints]         | 512-byte chunk via pointer map
0x3000 | list node 0   | prev=0, next=0x3400, val=10   | 24 bytes + malloc header
0x3400 | list node 1   | prev=0x3000, next=..., val=20 | separate heap allocation
```

```cpp run
#include <iostream>
#include <iterator>
#include <list>
int main() {
    std::list<int> a{10, 20, 30}, b{40};
    auto it = std::next(a.begin());
    const int *addr = &*it;
    b.splice(b.end(), a, it); // relinks pointers in O(1), no allocation
    std::cout << a.size() << ' ' << b.back() << ' ' << (&b.back() == addr) << '\n'; //> 2 20 1
}
```

## Ordered trees: std::map and std::set

`std::map` and `std::set` are red-black trees in GCC's libstdc++, bounding tree height by 2 log2(n + 1).

- `find`, `count`, `contains`, `insert`, `erase`, `lower_bound`, and `upper_bound` are guaranteed O(log n) worst-case.
- Each node is heap-allocated separately with a 32-byte tree header (`color`, padding, and `parent`, `left`, `right` pointers) plus the key/value and allocator overhead.
- Walking from `begin()` to `end()` takes O(n) total time (O(1) amortized per `++it`, though a single increment can climb O(log n) edges).

Do not pass `set` or `map` iterators to the free functions `std::find` or `std::lower_bound`: those scan or step linearly in Theta(n) time. Always call the member functions `.find(key)` and `.lower_bound(key)`.

```cpp run
#include <algorithm>
#include <iostream>
#include <set>
int main() {
    std::set<int> s;
    for (int i = 0; i < 1024; ++i) s.insert(i * 2);
    int comps = 0;
    auto it1 = std::find_if(s.begin(), s.end(), [&](int x) { ++comps; return x == 2000; });
    std::cout << (*it1 == 2000) << ' ' << comps << '\n'; //> 1 1001
    auto it2 = s.lower_bound(2000);                      // member O(log n) lookup
    std::cout << *it2 << '\n'; //> 2000
}
```

## Hash tables: std::unordered_map

`std::unordered_map` and `std::unordered_set` use separate chaining in libstdc++: an array of bucket heads (prime length, roughly doubling on growth) pointing into singly linked nodes storing the hash code, `next` pointer, and element.

- **Average case**: O(1) for `find`, `insert`, and `erase`, assuming the hash distributes keys uniformly and `load_factor()` stays bounded (`max_load_factor()` defaults to `1.0`).
- **Rehashing**: when an insertion would push `load_factor()` above `max_load_factor()`, the table allocates a larger prime bucket array and relinks every node in Theta(n) time. Insertion is O(1) amortized on good hashes; calling `reserve(n)` ahead of time avoids intermediate rehashes.
- **Worst case**: Theta(n) per operation when all keys map to the same bucket. In GCC's libstdc++, `std::hash<int>` and `std::hash<std::size_t>` are the identity function, so multiples of `bucket_count()` all collide in bucket 0.

```cpp run
#include <cstddef>
#include <iostream>
#include <unordered_map>
int main() {
    std::unordered_map<std::size_t, int> m;
    m.reserve(1000);
    std::size_t B = m.bucket_count();
    for (std::size_t i = 0; i < 500; ++i) m[i * B] = 1; // all map to bucket 0
    std::cout << (B >= 1000) << ' ' << m.bucket_size(0) << '\n'; //> 1 500
}
```

> [note] On untrusted inputs, write a custom hasher that mixes integer bits (such as splitmix64) with a per-process random seed so adversarial keys cannot force O(n) chains.

## std::string: concatenation, += and find

In GCC's libstdc++, `sizeof(std::string)` is 32 bytes. Strings of up to 15 characters live inline inside the object via Small String Optimization (SSO) with no heap allocation. Beyond 15 characters, heap capacity doubles (`30, 60, 120, ...`).

- `s += c` is amortized O(1) and `s += t` is amortized O(|t|). Appending `n` characters with `+=` takes Theta(n) total time.
- `s = s + c` (with lvalue `s` on the left of `+`) allocates a new string of size `s.size() + 1` and copies all of `s` on every step, taking Theta(n^2) total time over `n` appends. Chained expressions like `a + b + c` reuse the temporary `a + b` by moving, whereas `s = s + c` cannot steal `s` while reading it.

```cpp run
#include <cstddef>
#include <iostream>
#include <string>
int main() {
    std::string a(32, 'x'), b(32, 'x');
    std::size_t cap_a = a.capacity(), cap_b = b.capacity();
    int grow_a = 0, grow_b = 0;
    for (int i = 0; i < 32; ++i) {
        a += 'y';
        if (a.capacity() != cap_a) { ++grow_a; cap_a = a.capacity(); }
        b = b + 'y';
        if (b.capacity() != cap_b) { ++grow_b; cap_b = b.capacity(); }
    }
    std::cout << grow_a << ' ' << grow_b << '\n'; //> 1 32
}
```

`std::string::find` has two complexity traps:

1. **Matching cost**: GCC's libstdc++ implements `find` as naive character-by-character matching, which is O(|s| * |pat|) worst-case (for example, searching `"aaa...ac"` in `"aaa...ab"`). Use KMP or Z-algorithm when O(n + m) worst-case matching is required.
2. **Quadratic loops**: calling `s.erase(pos, len)` or `s = s.substr(...)` inside a `find` loop shifts or copies the remaining tail on every match, turning Theta(n) matches into Theta(n^2) work. Use `std::erase` (C++20) for single characters, or append non-matching spans into an output string while advancing `pos`.

```cpp run
#include <cstddef>
#include <iostream>
#include <string>
int main() {
    std::string s = "a,b,c,d";
    std::erase(s, ',');                 // C++20: single O(n) pass
    std::cout << s << '\n';             //> abcd
    std::string t = "ab--cd--ef", out;
    std::size_t pos = 0;
    while (true) {
        std::size_t next = t.find("--", pos);
        out.append(t, pos, next - pos); // each byte copied once: O(n) total
        if (next == std::string::npos) break;
        pos = next + 2;
    }
    std::cout << out << '\n';           //> abcdef
}
```

## std::sort, std::find and std::lower_bound

**`std::sort`** has been guaranteed since C++11 to perform O(n log n) comparisons in the worst case. GCC's libstdc++ uses Introsort: quicksort (median-of-three pivot) that switches to heapsort if recursion depth reaches `2 * floor(log2(n))`, and finishes partitions of at most 16 elements with insertion sort. On 10^6 `int`s this executes roughly 20 million comparisons (~45 ms on one x86-64 core). `std::stable_sort` is O(n log n) with an O(n) buffer, or O(n log^2 n) if allocation fails.

`std::sort` requires random-access iterators; `std::list` must use its member `lst.sort()` (an O(n log n) merge sort).

```cpp bad
#include <algorithm>
#include <list>
int main() {
    std::list<int> xs{3, 1, 2};
    std::sort(xs.begin(), xs.end()); // does not compile: bidirectional iterator
}
```

**`std::find`** scans linearly in O(n) comparisons and works on any input iterator.

**`std::lower_bound`** needs only forward iterators and performs at most `floor(log2(n)) + 1` comparisons, so it compiles on `std::list` and `std::set`. However, stepping to each midpoint calls `std::advance`. On random-access iterators (`vector`, `deque`, `array`, pointers), `advance` is O(1) and total time is O(log n). On forward or bidirectional iterators, `advance` walks node by node, making `std::lower_bound` take Theta(n) time overall.

```cpp run
#include <algorithm>
#include <iostream>
#include <iterator>
#include <vector>
int main() {
    std::vector<int> v(1024);
    for (int i = 0; i < 1024; ++i) v[i] = i * 2;
    int comps = 0;
    auto it = std::lower_bound(v.begin(), v.end(), 1400, [&](int elem, int val) {
        ++comps;
        return elem < val;
    });
    std::cout << std::distance(v.begin(), it) << ' ' << (comps <= 11) << '\n'; //> 700 1
}
```

## Complexity summary

| Operation | Complexity | Details (GCC libstdc++, x86-64) |
|---|---|---|
| `vector::push_back` | O(1) amort., O(n) worst | 2x growth; `reserve` skips intermediate reallocations |
| `vector` / `deque` middle `insert`/`erase` | O(n) | `std::copy` lowers to `std::memmove` for trivial `T` |
| `deque` ends and `[]` | O(1) | 512-byte chunks; ~2–3x slower `[]` than `vector` |
| `list` `insert`/`erase`/`splice` | O(1) | O(n) scan suffers ~50–80 ns DRAM pointer-chase misses |
| `map` / `set` operations | O(log n) | 32-byte RB-tree node header; use member `.find`/`.lower_bound` |
| `unordered_map` operations | O(1) avg, O(n) worst | O(n) rehash; identity `std::hash` on integers |
| `string +=` vs `s = s + c` | O(1) amort. vs O(n) per step | 15-char SSO; `find` is O(nm) naive matching |
| `std::sort` | O(n log n) worst | Introsort; requires random-access iterators |
| `std::lower_bound` | O(log n) rand. access, Theta(n) else | <= log2(n) + 1 comparisons, but `advance` steps nodes |
| `std::find` / `std::copy` | O(n) | `std::copy` uses `std::memmove` on contiguous trivial `T` |

## What to put in your notes

- The five iterator categories plus `contiguous_iterator`, and when `std::distance` and `std::advance` are O(1) vs Theta(n).
- `std::vector` layout (24 bytes), amortized doubling, `reserve`, and when `std::copy` lowers to `std::memmove`.
- `std::deque` (512-byte chunks, O(1) ends, O(n) middle) vs `std::list` (O(1) `splice`, pointer-chasing cost).
- `std::map`/`std::set` (O(log n) red-black tree) vs `std::unordered_map` (O(1) average, O(n) rehash and collision worst case).
- Why `+=` is linear overall while `s = s + c` and `erase` inside a `find` loop are quadratic, and why `std::string::find` is O(nm) worst case in libstdc++.
- `std::sort` Introsort guarantee and why `std::lower_bound` needs random-access iterators for O(log n) time.
