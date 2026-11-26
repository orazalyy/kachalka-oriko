# Copying, comparing, hashing

## Assignment semantics and memcpy

Assigning one structure to another (`b = a;`) copies every member value. Unlike bare arrays, fixed-size arrays wrapped inside a structure are copied element by element.

```c run
#include <stdio.h>

struct vec4 {
    int data[4];
};

int main(void) {
    struct vec4 a = {{1, 2, 3, 4}};
    struct vec4 b = a;          // copies all 4 ints
    b.data[0] = 99;
    printf("%d %d\n", a.data[0], b.data[0]); //> 1 99
}
```

In C, structure assignment copies the object's value, but padding bytes take unspecified values: the compiler may skip them or overwrite them. By contrast, `memcpy(&b, &a, sizeof a)` copies every byte literally, including padding. For any C structure without `volatile` fields, `memcpy` produces the same member values as `b = a`.

> [cpp] In C++, `b = a` invokes `operator=`, which defaults to memberwise assignment rather than a raw byte copy. `memcpy` has the same value effect only for **trivially copyable** types (`std::is_trivially_copyable_v<T>`). Calling `memcpy` on a structure with `std::string`, `std::vector`, or a user-defined destructor is undefined behavior.

## Shallow copy, deep copy, and ownership

Structure assignment always performs a shallow copy of pointer fields: the address is copied, not the target buffer. In C, a structure definition alone does not show whether a pointer field owns its memory or merely borrows a view into someone else's storage.

- **Owning field**: the structure is responsible for freeing the resource (`free` in C). Copying requires a dedicated clone function, and cleanup requires a destroy function.
- **Borrowing field**: the structure holds a non-owning pointer (for example `const char *ptr; size_t len;`). Shallow assignment is safe as long as the pointee outlives all copies.

```c run
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

struct dyn_str {
    size_t len;
    char *data;
};

struct dyn_str dyn_clone(const struct dyn_str *src) {
    struct dyn_str copy = {src->len, malloc(src->len + 1)};
    if (copy.data) memcpy(copy.data, src->data, src->len + 1);
    return copy;
}

int main(void) {
    struct dyn_str a = {3, malloc(4)};
    memcpy(a.data, "abc", 4);
    struct dyn_str b = dyn_clone(&a);
    b.data[0] = 'z';
    printf("%s %s\n", a.data, b.data); //> abc zbc
    free(a.data);
    free(b.data);
}
```

> [cpp] Express ownership directly in member types so the compiler enforces it: `std::string` and `std::vector` deep-copy on assignment, `std::unique_ptr` forbids copying and allows only moving, and `std::string_view` or `std::span` mark non-owning borrows.

## Equality and why memcmp fails

C has no built-in `==` for structures; `a == b` is a compile error. Reaching for `memcmp(&a, &b, sizeof a) == 0` is a common mistake that fails for four reasons:

1. **Padding bytes**: two structures with equal fields can hold different bytes in their padding.
2. **Negative zero**: IEEE 754 defines `-0.0 == +0.0` as true, but `-0.0` has its sign bit set (`0x80` in the top byte on x86-64), so `memcmp` returns non-zero.
3. **`NaN`**: IEEE 754 defines `NaN == NaN` as false, yet two identical `NaN` bit patterns make `memcmp` return `0`.
4. **Pointer and resource fields**: two strings `"abc"` at different addresses fail `memcmp` even though their text is equal.

```mem
0x00 | tag   | 'A'      | 1 byte
0x01 | (pad) | ?? ?? ?? | 3 unspecified bytes
0x04 | id    | 42       | 4 bytes
```

Instead, write an explicit equality function that compares each logical field in turn (using `strcmp` for C strings or deep comparison for owned buffers).

```c run
#include <math.h>
#include <stdio.h>
#include <string.h>

struct point {
    double x, y;
};

int point_eq(const struct point *a, const struct point *b) {
    return a->x == b->x && a->y == b->y;
}

int main(void) {
    struct point p = {0.0, 1.0};
    struct point q = {-0.0, 1.0};
    struct point r = {NAN, 1.0};
    struct point s = r;
    printf("%d %d\n", memcmp(&p, &q, sizeof p) == 0, point_eq(&p, &q)); //> 0 1
    printf("%d %d\n", memcmp(&r, &s, sizeof r) == 0, point_eq(&r, &s)); //> 1 0
}
```

## Information leaks through padding

Padding bytes do not only break `memcmp`; they also leak data across trust boundaries. When a structure on the stack is written raw to a file, pipe, socket, or user space (`fwrite(&msg, sizeof msg, 1, fp)`), its uninitialized padding bytes go with it and can expose previous stack contents such as keys or pointers.

In C17, initializing only some fields (`struct msg m = {1};`) or assigning members one by one does not guarantee zeroed padding. Even after `memset`, a later structure assignment `m = other;` can leave padding unspecified again.

```c
// Common practice: clear first, then fill the members one by one:
struct msg m;
memset(&m, 0, sizeof m);
m.type = 1;
m.len = 16;

// C23 empty initializer also zero-initializes padding:
struct msg zeroed = {};
```

> [note] Even this is not a guarantee: the standard says that storing any member may leave padding bytes with unspecified values. Compilers leave them alone in practice, but whole-struct assignment often does not. For network protocols and binary files, serializing field by field into a `uint8_t` buffer avoids padding altogether.

## Total order comparators for several keys

Standard `qsort` and `bsearch` in C require a three-way comparator returning negative (`a < b`), zero (`a == b`), or positive (`a > b`). The comparator must define a **strict weak ordering**: `cmp(x, x) == 0`, `cmp(a, b)` has the opposite sign of `cmp(b, a)`, and both `<` and `==` are transitive.

Never compare integers by subtracting (`return a->x - b->x;`): if `a->x` is `INT_MIN` and `b->x` is `1`, signed subtraction overflows, triggering UB and returning the wrong sign. Use `(a > b) - (a < b)`. For multiple keys, test from highest priority to lowest and return the first non-zero result.

```c run
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

struct job {
    int prio;
    int seq;
    const char *name;
};

static int cmp_int(int a, int b) {
    return (a > b) - (a < b);
}

int cmp_job(const void *pa, const void *pb) {
    const struct job *a = pa, *b = pb;
    int c = cmp_int(a->prio, b->prio);       // prio ascending
    if (c != 0) return c;
    c = cmp_int(b->seq, a->seq);             // seq descending
    if (c != 0) return c;
    return strcmp(a->name, b->name);         // name ascending
}

int main(void) {
    struct job v[] = {{2, 1, "b"}, {1, 3, "c"}, {1, 5, "a"}, {1, 3, "a"}};
    size_t n = sizeof v / sizeof v[0];
    qsort(v, n, sizeof v[0], cmp_job);
    for (size_t i = 0; i < n; i++)
        printf("%s%d:%d:%s", i ? " " : "", v[i].prio, v[i].seq, v[i].name);
    printf("\n"); //> 1:5:a 1:3:a 1:3:c 2:1:b
}
```

> [ub] If a key is `float` or `double` and can contain `NaN`, `(a > b) - (a < b)` returns `0` for `NaN` against every number, breaking transitivity of equivalence and corrupting `qsort` or `std::sort`. Handle `isnan` explicitly if `NaN` values can appear.

## Hashing fields and combining hashes

A hash function must obey one invariant: if two structures compare equal, their hashes must be equal. Hashing raw struct bytes (`hash_bytes(&k, sizeof k)`) breaks this invariant for the same reasons `memcmp` fails: uninitialized padding, `-0.0` vs `+0.0`, and pointer addresses.

Hash each logical field independently, normalize special representations (`-0.0` to `+0.0`), and combine the field hashes with an asymmetric mixing function. Never combine hashes with plain `h1 ^ h2`: XOR is commutative (`hash(a, b) == hash(b, a)`) and cancels equal fields (`hash(x, x) == 0`).

```c run
#include <stdint.h>
#include <stdio.h>
#include <string.h>

struct key {
    int kind;
    double weight;
};

static uint64_t splitmix64(uint64_t x) {
    x += 0x9e3779b97f4a7c15ULL;
    x = (x ^ (x >> 30)) * 0xbf58476d1ce4e5b9ULL;
    x = (x ^ (x >> 27)) * 0x94d049bb133111ebULL;
    return x ^ (x >> 31);
}

static uint64_t hash_combine(uint64_t h1, uint64_t h2) {
    return h1 ^ (h2 + 0x9e3779b97f4a7c15ULL + (h1 << 6) + (h1 >> 2));
}

uint64_t key_hash(const struct key *k) {
    double w = k->weight == 0.0 ? 0.0 : k->weight; // normalize -0.0
    uint64_t wbits;
    memcpy(&wbits, &w, sizeof wbits);
    uint64_t h1 = splitmix64((uint64_t)(uint32_t)k->kind);
    uint64_t h2 = splitmix64(wbits);
    return hash_combine(h1, h2);
}

int main(void) {
    struct key a = {1, 0.0}, b = {1, -0.0};
    struct key c = {1, 2.0}, d = {2, 1.0};
    printf("%d %d\n", key_hash(&a) == key_hash(&b), key_hash(&c) != key_hash(&d)); //> 1 1
}
```

## Defaulted comparisons in C++20

C++20 lets a structure opt into memberwise comparisons without writing boilerplate. Defaulting `operator==` synthesizes both `==` and `!=`. Defaulting `operator<=>` (the spaceship operator) synthesizes `<=>`, `==`, `!=`, `<`, `<=`, `>`, and `>=`.

Defaulted comparisons inspect bases and non-static data members in declaration order, skip padding completely, and stop at the first mismatch. When `operator<=>` uses `auto`, the compiler deduces the weakest ordering category among all members:

| Category (`<compare>`) | Values | Meaning | Example |
|---|---|---|---|
| `std::strong_ordering` | `less`, `equal`, `greater` | Equal values are indistinguishable | `int`, `std::string` |
| `std::weak_ordering` | `less`, `equivalent`, `greater` | Equivalent values may differ internally | Case-insensitive string |
| `std::partial_ordering` | `less`, `equivalent`, `greater`, `unordered` | Some pairs cannot be ordered | `double` (due to `NaN`) |

The categories convert strictly one way: `strong_ordering` -> `weak_ordering` -> `partial_ordering`. When you want to skip a cached field or change member order, write custom `operator==` and `operator<=>` using `std::tie`, which builds a zero-copy tuple of references.

```cpp run
#include <compare>
#include <iostream>
#include <string>
#include <tuple>
#include <type_traits>

struct Version {
    int major, minor;
    auto operator<=>(const Version &) const = default;
};

struct Metric {
    int id;
    double score;
    auto operator<=>(const Metric &) const = default;
};

struct Task {
    int prio;
    std::string tag;
    std::string note; // ignored in comparisons

    bool operator==(const Task &o) const {
        return std::tie(prio, tag) == std::tie(o.prio, o.tag);
    }
    auto operator<=>(const Task &o) const {
        return std::tie(prio, tag) <=> std::tie(o.prio, o.tag);
    }
};

int main() {
    static_assert(std::is_same_v<decltype(Version{1, 2} <=> Version{1, 3}), std::strong_ordering>);
    static_assert(std::is_same_v<decltype(Metric{1, 0.0} <=> Metric{1, 0.0}), std::partial_ordering>);

    Version v1{1, 2}, v2{1, 10};
    Task t1{1, "io", "first"}, t2{1, "io", "second"};
    std::cout << (v1 < v2) << ' ' << (v1 != v2) << '\n'; //> 1 1
    std::cout << (t1 == t2) << ' ' << ((t1 <=> t2) == 0) << '\n'; //> 1 1
}
```

## Unique object representations and std::hash

In C++, `std::has_unique_object_representations_v<T>` (from `<type_traits>`) reports at compile time whether `T` is trivially copyable and every equal value has one unique byte pattern. It is `false` if `T` has padding, contains `float` or `double`, or owns heap resources; it is `true` for tightly packed integers. Only when this trait is `true` are `memcmp` and raw-byte hashing sound for `T`.

The C++ standard library does not generate `std::hash<T>` for user-defined structs. To use a struct as a key in `std::unordered_set` or `std::unordered_map`, define `operator==` and specialize `std::hash<T>` (or pass a custom hasher) by hashing and combining the fields.

```cpp run
#include <cstddef>
#include <cstdint>
#include <functional>
#include <iostream>
#include <type_traits>
#include <unordered_set>

struct Packed {
    std::int32_t x, y;
    bool operator==(const Packed &) const = default;
};

struct Padded { char c; std::int32_t x; };
struct FloatPt { double x, y; };

namespace std {
template <>
struct hash<Packed> {
    size_t operator()(const Packed &p) const noexcept {
        size_t h1 = hash<int32_t>{}(p.x);
        size_t h2 = hash<int32_t>{}(p.y);
        return h1 ^ (h2 + 0x9e3779b97f4a7c15ULL + (h1 << 6) + (h1 >> 2));
    }
};
}

int main() {
    std::cout << std::has_unique_object_representations_v<Packed> << ' '
              << std::has_unique_object_representations_v<Padded> << ' '
              << std::has_unique_object_representations_v<FloatPt> << '\n'; //> 1 0 0

    std::unordered_set<Packed> s;
    s.insert({3, 4});
    s.insert({3, 4});
    std::cout << s.size() << ' ' << s.contains({3, 4}) << '\n'; //> 1 1
}
```

| Operation | C17 / C23 | C++20 |
|---|---|---|
| Copy assignment | Member values copied; padding unspecified | Calls `operator=`; `memcpy` only if trivially copyable |
| Equality `==` | Write a per-field function | `bool operator==(const T &) const = default;` |
| Ordering | Write a three-way `cmp` for `qsort` | `auto operator<=>(const T &) const = default;` |
| Hashing | Hash fields + asymmetric `hash_combine` | Specialize `std::hash<T>` or pass a custom hasher |

## What to put in your notes

- Why `b = a` copies fixed-size array members, leaves padding unspecified, and diverges from `memcpy` for non-trivially-copyable C++ types.
- Owning vs borrowing pointer fields in C, and their C++ equivalents (`unique_ptr`, `string`/`vector` vs `string_view`, `span`).
- The four reasons `memcmp` fails for struct equality (padding, `-0.0`, `NaN`, pointers) and how padding leaks stack data across I/O boundaries.
- Safe multi-key comparators using `(a > b) - (a < b)` instead of subtraction.
- The hash invariant (`eq => same hash`), why XOR fails for combining hashes, and the `hash_combine` pattern.
- C++20 `operator==`, `operator<=>`, the three `<compare>` categories, `std::tie`, and `std::has_unique_object_representations_v`.
