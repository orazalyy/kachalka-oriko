# Binary formats and serialization

## Why fwrite of a struct is not a format

Writing a struct with `fwrite(&s, sizeof s, 1, f)` dumps one compiler's memory layout, not a portable format. Four things break across builds and machines:

| Property | In memory (`struct`) | On the wire |
|---|---|---|
| Padding | Indeterminate alignment gaps | Every byte offset defined |
| Byte order | Host order (LE on x86-64) | Fixed (LE or BE) |
| Type sizes | `long`, `size_t`, `enum` vary by ABI | Fixed widths (`uint32_t`) |
| Pointers | Process-local addresses | Offsets, IDs, or inline bytes |

Layout of `struct wire_bad { uint8_t type; uint32_t len; uint16_t flags; };` on x86-64 Linux:

```mem
+0x00 | type  | 1 B | offset 0
+0x01 | [pad] | 3 B | align len to 4
+0x04 | len   | 4 B | offset 4
+0x08 | flags | 2 B | offset 8
+0x0a | [pad] | 2 B | align struct to 4
```

```c run
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>

struct wire_bad {
    uint8_t  type;
    uint32_t len;
    uint16_t flags;
};

int main(void) {
    size_t field_sum = sizeof(uint8_t) + sizeof(uint32_t) + sizeof(uint16_t);
    printf("struct=%zu fields=%zu\n", sizeof(struct wire_bad), field_sum); //> struct=12 fields=7
    printf("offsets=%zu,%zu,%zu\n", offsetof(struct wire_bad, type),
           offsetof(struct wire_bad, len), offsetof(struct wire_bad, flags)); //> offsets=0,4,8
}
```

## Packed structs and their dangers

`__attribute__((packed))` (GCC/Clang) and `#pragma pack(push, 1)` strip padding so `sizeof` matches the field sum, but they do not fix endianness, `long` sizes, or pointers.

```c
struct __attribute__((packed)) hdr {
    uint8_t  tag;
    uint32_t len;   // offset 1: unaligned
};
```

Forming `uint32_t *p = &h.len` triggers `-Waddress-of-packed-member`, and dereferencing `*p` is UB even on x86-64 (UBSan traps; strict-alignment CPUs raise `SIGBUS`).

> [ub] Never bind a pointer or reference to a packed member. Copy packed fields out with `memcpy` or decode from `uint8_t *`.

## Endianness and network byte order

Multi-byte integers use one of two byte orders for `0x12345678`: **big-endian** (`12 34 56 78`, network byte order used by IP/TCP/PNG) or **little-endian** (`78 56 34 12`, native on x86-64).

POSIX `<arpa/inet.h>` provides `htons`/`ntohs` (16-bit) and `htonl`/`ntohl` (32-bit) for big-endian network order, with no ISO C/C++ 64-bit equivalent (`htobe64` in `<endian.h>` is a Linux/BSD extension). Explicit shift-and-mask functions on `uint8_t *` work for any width, alignment, and endianness. Cast each byte to the target unsigned type before shifting so `uint8_t` does not promote to signed `int` and overflow (`0x80 << 24` is UB).

```c run
#include <stdint.h>
#include <stdio.h>

static void put_u32_be(uint8_t *p, uint32_t v) {
    p[0] = (uint8_t)(v >> 24); p[1] = (uint8_t)(v >> 16);
    p[2] = (uint8_t)(v >> 8);  p[3] = (uint8_t)v;
}

static uint32_t get_u32_be(const uint8_t *p) {
    return ((uint32_t)p[0] << 24) | ((uint32_t)p[1] << 16) |
           ((uint32_t)p[2] << 8)  |  (uint32_t)p[3];
}

static void put_u32_le(uint8_t *p, uint32_t v) {
    p[0] = (uint8_t)v;         p[1] = (uint8_t)(v >> 8);
    p[2] = (uint8_t)(v >> 16); p[3] = (uint8_t)(v >> 24);
}

static uint32_t get_u32_le(const uint8_t *p) {
    return  (uint32_t)p[0]        | ((uint32_t)p[1] << 8) |
           ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

int main(void) {
    uint8_t buf[8];
    put_u32_be(buf, 0x12345678u);
    put_u32_le(buf + 4, 0x12345678u);
    printf("%02x %02x %02x %02x\n", buf[0], buf[1], buf[2], buf[3]); //> 12 34 56 78
    printf("%02x %02x %02x %02x\n", buf[4], buf[5], buf[6], buf[7]); //> 78 56 34 12
    printf("%08x %08x\n", get_u32_be(buf), get_u32_le(buf + 4)); //> 12345678 12345678
}
```

> [cpp] C++20 adds `std::endian` (`native`, `little`, `big`) and `std::bit_cast` in `<bit>`.

> [c] C17 has no standard endian macro. C23 adds `<stdbit.h>` (`__STDC_ENDIAN_NATIVE__`, `__STDC_ENDIAN_LITTLE__`, `__STDC_ENDIAN_BIG__`) and `#embed`.

```c
// C23 endian check
#include <stdbit.h>
static_assert(__STDC_ENDIAN_NATIVE__ == __STDC_ENDIAN_LITTLE__, "expected LE");
```

## Bounds-checked cursor

Checking `pos + n <= len` breaks if `pos + n` overflows `size_t`. Subtract remaining bytes instead (`end - p >= n`) and keep a sticky `err` flag on the cursor so callers check once at the end.

```c run
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>

typedef struct { uint8_t *p, *end; int err; } writer;
typedef struct { const uint8_t *p, *end; int err; } reader;

static void w_u16_be(writer *w, uint16_t v) {
    if (w->err || (size_t)(w->end - w->p) < 2) { w->err = 1; return; }
    w->p[0] = (uint8_t)(v >> 8); w->p[1] = (uint8_t)v;
    w->p += 2;
}

static uint16_t r_u16_be(reader *r) {
    if (r->err || (size_t)(r->end - r->p) < 2) { r->err = 1; return 0; }
    uint16_t v = (uint16_t)(((uint16_t)r->p[0] << 8) | r->p[1]);
    r->p += 2;
    return v;
}

int main(void) {
    uint8_t buf[3];
    writer w = {buf, buf + sizeof buf, 0};
    w_u16_be(&w, 0xCAFE);
    w_u16_be(&w, 0xBABE);
    printf("w_err=%d\n", w.err); //> w_err=1

    reader r = {buf, buf + 2, 0};
    uint16_t a = r_u16_be(&r), b = r_u16_be(&r);
    printf("a=%04x b=%u r_err=%d\n", a, b, r.err); //> a=cafe b=0 r_err=1
}
```

In C++20, `std::span<const uint8_t>` pairs pointer and length, advancing via `subspan()`.

```cpp run
#include <cstdint>
#include <iostream>
#include <optional>
#include <span>
#include <string_view>

struct Reader {
    std::span<const uint8_t> rem;
    std::optional<uint16_t> u16_be() {
        if (rem.size() < 2) return std::nullopt;
        uint16_t v = static_cast<uint16_t>((uint16_t{rem[0]} << 8) | rem[1]);
        rem = rem.subspan(2);
        return v;
    }
    std::optional<std::string_view> str16() {
        auto len = u16_be();
        if (!len || rem.size() < *len) return std::nullopt;
        std::string_view s(reinterpret_cast<const char *>(rem.data()), *len);
        rem = rem.subspan(*len);
        return s;
    }
};

int main() {
    const uint8_t wire[] = {0x00, 0x05, 'h', 'e', 'l', 'l', 'o', 0x00, 0x09};
    Reader r{wire};
    auto s1 = r.str16(), s2 = r.str16();
    std::cout << s1.value_or("err") << ' ' << s2.value_or("err") << '\n'; //> hello err
}
```

## Strings, length prefixes, and TLV

NUL-terminated strings (`"abc\0"`) forbid embedded `\0` bytes and require an O(n) scan before allocation. A **length prefix** (`[len][bytes...]`) is binary-safe and gives the size in O(1). Always verify `len <= remaining` and enforce a maximum length before allocating.

**TLV (Type-Length-Value)** encodes each field as `(type, length, value)`. Readers skip unknown tags in O(1) by advancing `length` bytes, giving forward compatibility.

```mem
0x00 | T=0x01 | L=0x02 | 0x00 0x2a      | known id
0x04 | T=0x7f | L=0x03 | 0xaa 0xbb 0xcc | unknown tag (skipped)
0x09 | T=0x02 | L=0x01 | 0x07           | known flags
```

```c run
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>

int main(void) {
    const uint8_t pkt[] = {
        0x01, 0x02, 0x00, 0x2a,
        0x7f, 0x03, 0xaa, 0xbb, 0xcc,
        0x02, 0x01, 0x07
    };
    const uint8_t *p = pkt, *end = pkt + sizeof pkt;
    uint16_t id = 0; uint8_t flags = 0;
    while (end - p >= 2) {
        uint8_t tag = p[0], len = p[1];
        p += 2;
        if ((size_t)(end - p) < len) break;
        if (tag == 1 && len == 2) id = (uint16_t)(((uint16_t)p[0] << 8) | p[1]);
        else if (tag == 2 && len == 1) flags = p[0];
        p += len;
    }
    printf("id=%u flags=%u left=%td\n", id, flags, end - p); //> id=42 flags=7 left=0
}
```

## Varints (LEB128) and ZigZag

Fixed 64-bit fields waste space when most numbers are small. **LEB128** packs 7 payload bits per byte, least-significant group first, using bit 7 (`0x80`) as a continuation flag (`1` = more bytes, `0` = last).

For signed integers, `-1` sets all 64 bits and takes 10 bytes in raw LEB128. **ZigZag** maps signed integers to small unsigned values (`0 -> 0, -1 -> 1, 1 -> 2, -2 -> 3`):

| `n` | ZigZag `u` | LEB128 |
|---|---|---|
| `0` | `0` | `00` |
| `-1` | `1` | `01` |
| `300` | `600` | `d8 04` |

64-bit ZigZag encode is `((uint64_t)n << 1) ^ -(uint64_t)(n < 0)` (avoiding signed right shift, which is implementation-defined in C17 but arithmetic in C++20); decode is `(int64_t)((u >> 1) ^ -(u & 1))`. Cap 64-bit varints at 10 bytes (`b <= 1` on byte 9) to prevent infinite loops and shift UB.

```c run
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>

static uint64_t zigzag_enc(int64_t n) { return ((uint64_t)n << 1) ^ -(uint64_t)(n < 0); }
static int64_t zigzag_dec(uint64_t u) { return (int64_t)((u >> 1) ^ -(u & 1)); }

static size_t put_varint(uint8_t *p, uint64_t v) {
    size_t i = 0;
    while (v >= 0x80) { p[i++] = (uint8_t)((v & 0x7f) | 0x80); v >>= 7; }
    p[i++] = (uint8_t)v;
    return i;
}

static size_t get_varint(const uint8_t *p, size_t max, uint64_t *out) {
    uint64_t v = 0;
    for (size_t i = 0; i < max && i < 10; i++) {
        uint8_t b = p[i];
        if (i == 9 && b > 1) return 0;
        v |= (uint64_t)(b & 0x7f) << (7 * i);
        if ((b & 0x80) == 0) { *out = v; return i + 1; }
    }
    return 0;
}

int main(void) {
    int64_t vals[] = {0, -1, 300, -1000};
    for (size_t i = 0; i < 4; i++) {
        uint8_t buf[10];
        size_t n = put_varint(buf, zigzag_enc(vals[i]));
        uint64_t raw = 0;
        get_varint(buf, n, &raw);
        printf("%s%lld(%zu)->%lld", i ? " " : "",
               (long long)vals[i], n, (long long)zigzag_dec(raw));
    }
    printf("\n"); //> 0(1)->0 -1(1)->-1 300(2)->300 -1000(2)->-1000
}
```

## Magic numbers, versioning, and checksums

- **Magic number**: fixed bytes at offset 0 (`"\x7fELF"`, `"\x89PNG\r\n\x1a\n"`) to reject wrong file types immediately.
- **Version**: split `major` and `minor`. Reject unknown `major`; skip unknown TLV tags or trailing header bytes (via a `header_size` field) for newer `minor` versions.
- **Checksum (CRC)**: CRC-32 divides the message polynomial over GF(2) by a generator (IEEE 802.3 uses `0xEDB88320`), catching bit flips, burst errors, and byte swaps that plain sums miss. Placing the CRC in a trailer enables single-pass streaming writes.

> [note] CRC detects accidental corruption, not tampering. Use a cryptographic MAC (e.g. HMAC-SHA-256) against attackers.

```c run
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

static uint32_t crc32(const uint8_t *p, size_t n) {
    uint32_t c = 0xFFFFFFFFu;
    for (size_t i = 0; i < n; i++) {
        c ^= p[i];
        for (int b = 0; b < 8; b++)
            c = (c >> 1) ^ ((c & 1u) ? 0xEDB88320u : 0u);
    }
    return ~c;
}

static uint32_t get_u32_be(const uint8_t *p) {
    return ((uint32_t)p[0] << 24) | ((uint32_t)p[1] << 16) |
           ((uint32_t)p[2] << 8)  |  (uint32_t)p[3];
}

static int check_frame(const uint8_t *f, size_t n) {
    if (n < 10 || memcmp(f, "MYF1", 4) != 0) return -1;
    if (f[4] != 1) return -2; // major version mismatch
    return crc32(f, n - 4) == get_u32_be(f + n - 4) ? 0 : -3;
}

int main(void) {
    uint8_t frame[12] = {'M','Y','F','1', 0x01,0x02, 0xaa,0xbb};
    uint32_t c = crc32(frame, 8);
    frame[8] = (uint8_t)(c >> 24); frame[9] = (uint8_t)(c >> 16);
    frame[10] = (uint8_t)(c >> 8); frame[11] = (uint8_t)c;
    printf("ok=%d\n", check_frame(frame, sizeof frame)); //> ok=0
    frame[6] ^= 0x01;
    printf("bad=%d\n", check_frame(frame, sizeof frame)); //> bad=-3
}
```

## Alignment in memory-mapped files

`mmap` returns a page-aligned pointer (4096 bytes on x86-64 Linux). Zero-copy reads from mapped records require three rules:

1. **No implicit padding**: order fields largest-alignment-first, fill gaps with `reserved` fields, and verify with `static_assert`.
2. **Aligned offsets**: a `uint64_t` after a 6-byte header sits at misaligned offset 6. Pad headers and records to 8 or 16 bytes.
3. **Lifetime and strict aliasing**: a declared `uint8_t` array must not be read through a `struct Header *` in either language (strict aliasing). Mapped memory has no declared type, so C allows it there; formally C++17 does not, because no object was created. Copying into a local struct with `memcpy` is right everywhere.

> [cpp] C++20 implicit-lifetime rules let `std::memcpy` and allocation functions implicitly create aggregates of scalars. The standard does not say that `mmap` does the same; C++23 adds `std::start_lifetime_as` for exactly this case. Until then `memcpy` into a local struct is the portable choice, and it is needed anyway when bytes must be swapped.

```cpp run
#include <array>
#include <bit>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <iostream>

struct MappedHeader {
    uint32_t magic;
    uint16_t version;
    uint16_t flags;
    uint64_t payload_len;
};
static_assert(sizeof(MappedHeader) == 16);
static_assert(offsetof(MappedHeader, payload_len) % alignof(uint64_t) == 0);

int main() {
    alignas(MappedHeader) const std::array<uint8_t, 16> raw = {
        0x4d, 0x41, 0x50, 0x31, 0x01, 0x00, 0x02, 0x00,
        0x40, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00
    };
    MappedHeader h{};
    std::memcpy(&h, raw.data(), sizeof h);
    if constexpr (std::endian::native == std::endian::little) {
        std::cout << h.version << ' ' << h.flags << ' ' << h.payload_len << '\n'; //> 1 2 64
    }
}
```

## What to put in your notes

- Why `fwrite` of a struct fails: padding, endianness, ABI widths, pointers.
- Why packed structs are unsafe: unaligned member pointers cause UB.
- Explicit shift-and-mask helpers; `std::endian` (C++20) vs `<stdbit.h>` (C23) vs `<arpa/inet.h>`.
- Bounds-checked cursor (`end - p >= n`) and `std::span` (C++20).
- Length-prefixed strings vs NUL-terminated; TLV for forward compatibility.
- LEB128 varint (7 bits + `0x80` flag, 10-byte max) and ZigZag for signed integers.
- Magic numbers, major/minor versioning, and CRC-32 vs cryptographic MAC.
- `mmap` alignment rules, `static_assert`, and `memcpy` vs C++20 implicit-lifetime types.
