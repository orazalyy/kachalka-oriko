# Bit manipulation

Bit-level operations manipulate individual bits or packed fields inside an integer without branches. On x86-64, most of them compile to one or two machine instructions.

## Masks and single-bit operations

Bits in an `N`-bit unsigned integer are numbered from `0` (least significant bit, LSB) to `N - 1` (most significant bit, MSB). A **mask** is an integer whose `1` bits select the positions you want to read or modify.

A single-bit mask for bit `k` is `1U << k` for 32-bit values, or `UINT64_C(1) << k` for 64-bit values. Never write `1 << k` when `k` can reach `31`: `1` has signed type `int`.

| Operation | Expression | Effect on bit `k` (`m = 1U << k`) |
|---|---|---|
| Set | `x \|= m` | forces bit `k` to `1` |
| Clear | `x &= ~m` | forces bit `k` to `0` |
| Toggle | `x ^= m` | flips bit `k` |
| Test (bool) | `(x & m) != 0` | `1` if set, `0` if clear |
| Test (0 or 1) | `(x >> k) & 1U` | extracts bit `k` into bit `0` |
| Conditional set | `x = (x & ~m) \| (-b & m)` | sets bit `k` to `b` (`0` or `1`) without a branch |

```c run
#include <stdint.h>
#include <stdio.h>

int main(void) {
    uint32_t flags = 0;
    flags |= (1U << 2) | (1U << 5);          // set bits 2 and 5
    printf("%u\n", (flags >> 5) & 1U);       //> 1
    flags &= ~(1U << 2);                     // clear bit 2
    flags ^= (1U << 5) | (1U << 0);          // toggle bits 5 and 0
    printf("0x%x\n", flags);                 //> 0x1
}
```

## Ranges of bits: extract and insert

To address a contiguous field of width `w` starting at bit `pos`, first build a low `w`-bit mask: `(1U << w) - 1U`. When `w` can equal the full type width (`32`), `1U << 32` is undefined behavior, so guard it or compute `~0U >> (32U - w)` (valid for `1 <= w <= 32`).

- **Extract**: shift right by `pos` and mask: `(x >> pos) & mask`.
- **Insert**: clear the target window in `x`, mask `val` to `w` bits so high bits cannot spill into neighbors, shift `val` to `pos`, and OR them together: `(x & ~(mask << pos)) | ((val & mask) << pos)`.

```c run
#include <stdint.h>
#include <stdio.h>

static uint32_t get_bits(uint32_t x, unsigned pos, unsigned w) {
    uint32_t mask = (w == 32) ? ~0U : (1U << w) - 1U;
    return (x >> pos) & mask;
}
static uint32_t set_bits(uint32_t x, unsigned pos, unsigned w, uint32_t val) {
    uint32_t mask = (w == 32) ? ~0U : (1U << w) - 1U;
    return (x & ~(mask << pos)) | ((val & mask) << pos);
}
int main(void) {
    uint32_t reg = 0x12345678U;
    printf("0x%x\n", get_bits(reg, 8, 12)); //> 0x456
    reg = set_bits(reg, 8, 12, 0xabcU);
    printf("0x%08x\n", reg);                 //> 0x123abc78
}
```

> [note] With BMI1/BMI2 enabled (`-mbmi -mbmi2`), GCC may compile such extracts to `bextr`, `bzhi` or `shrx` instead of separate shifts and masks.

## Shifts, integer promotions, and UB

Before evaluating `<<`, `>>`, or `~`, C and C++ apply the **integer promotions**: types narrower than `int` (`uint8_t`, `uint16_t`, `char`) are promoted to signed `int` (32-bit on x86-64 Linux).

```c
uint8_t a = 0xff;
uint32_t b = a << 24; // a promotes to int; 0xff << 24 overflows int!
uint8_t c = ~a;       // ~a has type int (-256), not uint8_t
```

Cast narrow operands to `uint32_t` or `unsigned` before shifting (`(uint32_t)a << 24`).

> [ub] Shifting by a negative count or by a count `>= width` of the promoted left operand is undefined behavior in C17, C23, and C++20. On x86-64, `shl` and `shr` mask the shift count modulo 32 (or 64), so `x << 32` evaluates to `x` in hardware—or gets deleted by the optimizer because it is UB.

```c run ub
#include <stdint.h>
#include <stdio.h>

int main(void) {
    uint32_t x = 1;
    unsigned shift = 32;
    printf("%u\n", x << shift); // shift exponent 32 is too large for 32-bit type
}
```

Signed shifts are a major divergence between C and C++20:

> [c] In C17 and C23, left-shifting a negative value (`-1 << 1`) or shifting a positive signed value into or past the sign bit (`1 << 31` on 32-bit `int`) is **undefined behavior**. Right-shifting a negative signed value (`-8 >> 1`) is **implementation-defined** (GCC performs an arithmetic shift, filling with the sign bit).

> [cpp] C++20 mandates two's complement representation for signed integers. Left shift `E1 << E2` (with `0 <= E2 < width`) is well-defined even for negative `E1` or sign-bit overflow: it yields `E1 * 2^E2` reduced modulo `2^N`. Right shift `E1 >> E2` is guaranteed to be an arithmetic shift (`floor(E1 / 2^E2)`).

Even in C++20, keep bit masks and shifts in **unsigned** types. Unsigned arithmetic wraps cleanly modulo `2^N` with no signed overflow pitfalls in either language.

## Unsigned arithmetic and lowest-bit tricks

In `N`-bit unsigned arithmetic, negation is `-x == ~x + 1U` modulo `2^N`. Flipping all bits turns trailing zeros into ones; adding `1` carries through those ones and stops at the lowest set bit of `x`.

```mem
op       | name       | value     | comment
x        | original   | 0101 1000 | 0x58
~x + 1U  | -x         | 1010 1000 | bits above bit 3 are inverted
x & -x   | lowest bit | 0000 1000 | isolates bit 3 (0x08)
x - 1U   | x - 1      | 0101 0111 | flips bit 3 and all trailing zeros
x&(x-1U) | cleared    | 0101 0000 | clears bit 3 (0x50)
```

- **Isolate lowest set bit**: `x & -x` (returns `0` if `x == 0`).
- **Clear lowest set bit**: `x & (x - 1U)`.
- **Power-of-two test**: a nonzero integer has a single set bit iff clearing its lowest bit yields zero: `x != 0 && (x & (x - 1U)) == 0`.

```c run
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>

static bool is_pow2(uint32_t x) { return x != 0 && (x & (x - 1U)) == 0; }

int main(void) {
    uint32_t x = 0x58U;
    printf("0x%x 0x%x\n", x & -x, x & (x - 1U));                 //> 0x8 0x50
    printf("%d %d %d\n", is_pow2(0), is_pow2(8), is_pow2(12));   //> 0 1 0
}
```

## Counting bits: `<bit>`, `<stdbit.h>`, and builtins

Modern CPUs have dedicated instructions for bit counting and bit scans (`popcnt`, `lzcnt`/`bsr`, `tzcnt`/`bsf`, `rol`/`ror`).

C++20 standardizes these in `<bit>` for all unsigned integer types (`unsigned`, `uint32_t`, `uint64_t`, etc.):

| C++20 `<bit>` | C23 `<stdbit.h>` | Meaning | On `0` |
|---|---|---|---|
| `std::popcount(x)` | `stdc_count_ones(x)` | number of `1` bits | `0` |
| `std::countl_zero(x)` | `stdc_leading_zeros(x)` | leading `0` bits from MSB | `width` |
| `std::countr_zero(x)` | `stdc_trailing_zeros(x)` | trailing `0` bits from LSB | `width` |
| `std::bit_width(x)` | `stdc_bit_width(x)` | `width - countl_zero(x)` | `0` |
| `std::has_single_bit(x)` | `stdc_has_single_bit(x)` | `x` is a power of two | `false` |
| `std::rotl(x, s)`, `std::rotr(x, s)` | — | circular bitwise rotation | `0` |

```cpp run
#include <bit>
#include <cstdint>
#include <iostream>

int main() {
    std::uint32_t x = 0x2cU; // 0010_1100
    std::cout << std::popcount(x) << ' '
              << std::countl_zero(x) << ' '
              << std::countr_zero(x) << ' '
              << std::bit_width(x) << '\n'; //> 3 26 2 6
    std::cout << std::countl_zero(0U) << ' '
              << std::has_single_bit(16U) << " 0x"
              << std::hex << std::rotr(0x12345678U, 8) << '\n'; //> 32 1 0x78123456
}
```

C23 provides type-generic macros in `<stdbit.h>` (plus typed suffixes `_uc`, `_us`, `_ui`, `_ul`, `_ull`):

```c
// C23 (-std=c23)
#include <stdbit.h>
unsigned ones = stdc_count_ones(0x2cU);        // 3
unsigned lz   = stdc_leading_zeros(0U);        // 32 (safe for 0)
unsigned bw   = stdc_bit_width(0x2cU);         // 6
```

In C17 with GCC or Clang, you can use compiler builtins (`__builtin_popcount`, `__builtin_clz`, `__builtin_ctz`, with `l` for `unsigned long` and `ll` for `unsigned long long`).

> [ub] `__builtin_clz(0)` and `__builtin_ctz(0)` (and their `l`/`ll` variants) are **undefined behavior**. Always guard against `0` before calling them; `<bit>` and `<stdbit.h>` already handle `0` safely.

## Iterating set bits and subsets

To visit every set bit in a mask `m` in `O(popcount(m))` steps instead of scanning all 32 or 64 bits, combine `countr_zero` (or `__builtin_ctz` since `m != 0` inside the loop) with `m &= m - 1U`:

```cpp
while (m) {
    int bit = std::countr_zero(m);
    // use bit
    m &= m - 1U;
}
```

To enumerate all non-empty submasks of a bitmask `mask` in strictly decreasing order:

```cpp
for (std::uint32_t s = mask; s; s = (s - 1U) & mask) { ... }
```

Subtracting `1` flips the lowest set bit of `s` to `0` and sets all lower bits to `1`; masking with `& mask` keeps only the bits that belong to `mask`. Iterating submasks of every `mask` in `{0 .. 2^n - 1}` takes `3^n - 2^n` steps in total (`O(3^n)`): each of the `n` bits is in one of three states, absent from `mask`, in `mask` but not `s`, or in both, which gives `3^n` pairs, and the `2^n` pairs with `s = 0` are skipped.

```cpp run
#include <bit>
#include <cstdint>
#include <iostream>

int main() {
    std::uint32_t m = 0x16U; // bits 1, 2, 4
    for (bool first = true; m; first = false, m &= m - 1U)
        std::cout << (first ? "" : " ") << std::countr_zero(m);
    std::cout << '\n'; //> 1 2 4

    std::uint32_t mask = 0xbU; // 1011
    for (std::uint32_t s = mask; s; s = (s - 1U) & mask)
        std::cout << (s == mask ? "" : " ") << s;
    std::cout << '\n'; //> 11 10 9 8 3 2 1
}
```

## Bit arrays

A `bool` array takes 1 byte per element. Packing `N` flags into an array of `uint64_t` cuts memory by 8x and lets bitwise operations (`&`, `|`, `^`, `popcount`) process 64 flags per instruction.

For bit index `i`:
- Word index: `i >> 6` (`i / 64`).
- Bit offset inside word: `i & 63` (`i % 64`).

```c run
#include <stdint.h>
#include <stdio.h>

static void bs_set(uint64_t *a, size_t i)   { a[i >> 6] |= UINT64_C(1) << (i & 63); }
static void bs_clear(uint64_t *a, size_t i) { a[i >> 6] &= ~(UINT64_C(1) << (i & 63)); }
static int  bs_test(const uint64_t *a, size_t i) { return (a[i >> 6] >> (i & 63)) & 1; }

int main(void) {
    uint64_t bits[2] = {0}; // 128 bits in 16 bytes
    bs_set(bits, 5);
    bs_set(bits, 70);
    bs_clear(bits, 5);
    printf("%d %d %zu\n", bs_test(bits, 5), bs_test(bits, 70), sizeof(bits)); //> 0 1 16
}
```

> [cpp] When the size `N` is a compile-time constant, `std::bitset<N>` from `<bitset>` wraps this word array with `operator[]`, `set`, `reset`, `count`, and bitwise operators.

## Packing fields and sign extension

Chapter 10 showed C bit-fields, whose bit ordering and padding are ABI-defined. When you need an exact bit layout—for hardware registers, tagged pointers, or compact records—pack fields explicitly into `uint32_t` or `uint64_t` with shifts and masks.

```mem
bits    | field | value  | comment
31..12  | tag   | 0x00003| 20-bit unsigned field
11..4   | flags | 0x2a   | 8-bit unsigned field
3..0    | delta | 0xd    | 4-bit signed field (-3)
```

If a packed `w`-bit field is signed (`1 <= w <= 32`), extracting it into an unsigned `uint32_t u` leaves the upper `32 - w` bits zero. To **sign-extend** bit `w - 1` into bits `w .. 31` without branches or signed right-shift UB:

```c
uint32_t m = 1U << (w - 1U);
int32_t  s = (int32_t)((u ^ m) - m);
```

When bit `w - 1` of `u` is `0`, `u ^ m` adds `m` and `- m` cancels it, leaving `u`. When bit `w - 1` is `1`, `u ^ m` clears it, and subtracting `m` wraps modulo `2^32` to produce leading `1` bits.

```c run
#include <stdint.h>
#include <stdio.h>

static int32_t sign_extend(uint32_t u, unsigned w) {
    uint32_t m = 1U << (w - 1U);
    return (int32_t)((u ^ m) - m);
}
int main(void) {
    uint32_t packed = ((uint32_t)0x3 << 12) | ((uint32_t)0x2a << 4) | 0xdU;
    uint32_t tag = (packed >> 12) & 0xfffffU;
    int32_t  off = sign_extend(packed & 0xfU, 4); // 0xd as signed 4-bit = -3
    printf("%u %d\n", tag, off); //> 3 -3
}
```

## Saturating arithmetic and byte swap

**Saturating arithmetic** clamps on overflow or underflow instead of wrapping (`UINT32_MAX` on overflow, `0` on underflow). Both operations can be written branchlessly on unsigned integers:

- **Saturating add**: `uint32_t s = a + b; s |= -(uint32_t)(s < a);`. Wraparound occurred iff `s < a`, in which case `-(uint32_t)1` is `0xffffffff` and ORing sets `s` to `UINT32_MAX`.
- **Saturating sub**: `uint32_t d = a - b; d &= -(uint32_t)(d <= a);`. Underflow occurred iff `d > a`, in which case `-(uint32_t)0` is `0` and ANDing clamps `d` to `0`.

**Byte swap** reverses the byte order of an integer (`0x12345678` becomes `0x78563412`), used when converting between little-endian x86-64 memory and big-endian network formats. You can write it with masks and shifts, use GCC's `__builtin_bswap16` / `__builtin_bswap32` / `__builtin_bswap64` (which compile to a single `bswap` or `rol` instruction), or use `std::byteswap` in C++23 (`<bit>`).

```c run
#include <stdint.h>
#include <stdio.h>

static uint32_t sat_add(uint32_t a, uint32_t b) {
    uint32_t s = a + b;
    return s | -(uint32_t)(s < a);
}
static uint32_t sat_sub(uint32_t a, uint32_t b) {
    uint32_t d = a - b;
    return d & -(uint32_t)(d <= a);
}
int main(void) {
    printf("%u %u\n", sat_add(UINT32_MAX - 5U, 20U), sat_sub(10U, 25U)); //> 4294967295 0
    printf("0x%08x\n", __builtin_bswap32(0x12345678U)); //> 0x78563412
}
```

## What to put in your notes

- Set, clear, toggle, test, and range extract/insert formulas; the `w == 32` guard.
- Integer promotions before `<<` and `~`; why shifts by `< 0` or `>= width` are UB in both languages.
- Signed shift differences: C17/C23 UB vs C++20 modular left shift and arithmetic right shift.
- `x & -x`, `x & (x - 1U)`, and `x != 0 && (x & (x - 1U)) == 0`.
- `<bit>` (C++20) vs `<stdbit.h>` (C23) vs GCC `__builtin_clz`/`ctz` (UB on `0`).
- Iterating set bits with `countr_zero` + `m &= m - 1U`; enumerating subsets in `3^n`.
- Bit array indexing (`i >> 6`, `i & 63`), branchless sign extension `(u ^ m) - m`, saturating add/sub, and `__builtin_bswap32`.
