# Бинарные форматы и сериализация

## Почему fwrite структуры — это не формат

Запись структуры с помощью `fwrite(&s, sizeof s, 1, f)` сбрасывает раскладку памяти одного конкретного компилятора, а не переносимый формат. Между сборками и машинами ломаются четыре вещи:

| Свойство | В памяти (`struct`) | При передаче (on the wire) |
|---|---|---|
| Выравнивание (padding) | Неопределённые промежутки выравнивания | Смещение каждого байта определено |
| Порядок байтов | Порядок хоста (LE на x86-64) | Фиксированный (LE или BE) |
| Размеры типов | `long`, `size_t`, `enum` зависят от ABI | Фиксированная разрядность (`uint32_t`) |
| Указатели | Адреса внутри процесса | Смещения, идентификаторы или встроенные байты |

Раскладка `struct wire_bad { uint8_t type; uint32_t len; uint16_t flags; };` на x86-64 Linux:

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

## Упакованные структуры и их опасности

`__attribute__((packed))` (GCC/Clang) и `#pragma pack(push, 1)` убирают выравнивание, так что `sizeof` совпадает с суммой размеров полей, но не исправляют порядок байтов, размеры `long` и указатели.

```c
struct __attribute__((packed)) hdr {
    uint8_t  tag;
    uint32_t len;   // offset 1: unaligned
};
```

Формирование `uint32_t *p = &h.len` вызывает `-Waddress-of-packed-member`, а разыменование `*p` является неопределённым поведением (UB) даже на x86-64 (UBSan срабатывает; процессоры со строгим выравниванием генерируют `SIGBUS`).

> [ub] Никогда не привязывайте указатель или ссылку к полю упакованной структуры. Копируйте поля упакованной структуры через `memcpy` или декодируйте из `uint8_t *`.

## Порядок байтов (endianness) и сетевой порядок байтов

Многобайтовые целые числа для `0x12345678` используют один из двух порядков байтов: **big-endian** (`12 34 56 78`, сетевой порядок байтов, используемый в IP/TCP/PNG) или **little-endian** (`78 56 34 12`, родной для x86-64).

POSIX `<arpa/inet.h>` предоставляет `htons`/`ntohs` (16 бит) и `htonl`/`ntohl` (32 бита) для сетевого порядка big-endian, но в ISO C/C++ нет 64-битного аналога (`htobe64` в `<endian.h>` — это расширение Linux/BSD). Явные функции со сдвигами и масками над `uint8_t *` работают для любой разрядности, любого выравнивания и любого порядка байтов. Перед сдвигом приводите каждый байт к целевому беззнаковому типу, чтобы `uint8_t` не расширялся до знакового `int` и не переполнялся (`0x80 << 24` — неопределённое поведение).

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

> [cpp] В C++20 добавлены `std::endian` (`native`, `little`, `big`) и `std::bit_cast` в `<bit>`.

> [c] В C17 нет стандартного макроса порядка байтов. В C23 добавлены `<stdbit.h>` (`__STDC_ENDIAN_NATIVE__`, `__STDC_ENDIAN_LITTLE__`, `__STDC_ENDIAN_BIG__`) и `#embed`.

```c
// C23 endian check
#include <stdbit.h>
static_assert(__STDC_ENDIAN_NATIVE__ == __STDC_ENDIAN_LITTLE__, "expected LE");
```

## Курсор с проверкой границ

Проверка `pos + n <= len` ломается, если `pos + n` переполняет `size_t`. Вместо этого вычитайте из оставшегося числа байтов (`end - p >= n`) и храните в курсоре «липкий» (sticky) флаг `err`, чтобы вызывающий код делал проверку один раз в конце.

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

В C++20 `std::span<const uint8_t>` объединяет указатель и длину, продвигаясь через `subspan()`.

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

## Строки, префиксы длины и TLV

Строки с завершающим нулём (NUL-terminated, `"abc\0"`) запрещают вложенные байты `\0` и требуют прохода за O(n) перед выделением памяти. **Префикс длины** (length prefix, `[len][bytes...]`) безопасен для двоичных данных и даёт размер за O(1). Всегда проверяйте `len <= remaining` и ограничивайте максимальную длину перед выделением памяти.

**TLV (Type-Length-Value)** кодирует каждое поле как `(type, length, value)`. Читатели пропускают неизвестные теги за O(1), сдвигаясь на `length` байтов, что обеспечивает прямую совместимость (forward compatibility).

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

## Переменно-длинные целые (varint, LEB128) и ZigZag

Фиксированные 64-битные поля тратят место впустую, когда большинство чисел малы. **LEB128** упаковывает по 7 значащих битов на байт, начиная с младшей группы, используя бит 7 (`0x80`) как флаг продолжения (`1` = есть ещё байты, `0` = последний).

Для знаковых целых чисел `-1` устанавливает все 64 бита и в обычном LEB128 занимает 10 байтов. **ZigZag** отображает знаковые целые числа в небольшие беззнаковые значения (`0 -> 0, -1 -> 1, 1 -> 2, -2 -> 3`):

| `n` | ZigZag `u` | LEB128 |
|---|---|---|
| `0` | `0` | `00` |
| `-1` | `1` | `01` |
| `300` | `600` | `d8 04` |

64-битное кодирование ZigZag — это `((uint64_t)n << 1) ^ -(uint64_t)(n < 0)` (чтобы избежать сдвига вправо знакового числа, который зависит от реализации в C17, но является арифметическим в C++20); декодирование — `(int64_t)((u >> 1) ^ -(u & 1))`. Ограничивайте 64-битные varint 10 байтами (`b <= 1` на 9-м байте), чтобы предотвратить бесконечные циклы и неопределённое поведение при сдвиге.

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

## Магические числа, версионирование и контрольные суммы

- **Магическое число (magic number)**: фиксированные байты со смещением 0 (`"\x7fELF"`, `"\x89PNG\r\n\x1a\n"`), чтобы сразу отклонять файлы неверного типа.
- **Версия**: разделяйте `major` и `minor`. Отклоняйте неизвестные `major`; для более новых версий `minor` пропускайте неизвестные теги TLV или лишние байты в конце заголовка (через поле `header_size`).
- **Контрольная сумма (CRC)**: CRC-32 делит многочлен сообщения над полем GF(2) на порождающий многочлен (IEEE 802.3 использует `0xEDB88320`), выявляя инверсии битов, пакетные ошибки (burst errors) и перестановки байтов, которые пропускают обычные суммы. Размещение CRC в завершающем блоке (trailer) позволяет вести потоковую запись за один проход.

> [note] CRC обнаруживает случайное повреждение данных, но не подделку. Для защиты от злоумышленников используйте криптографический MAC (например, HMAC-SHA-256).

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

## Выравнивание в отображаемых в память файлах (memory-mapped files)

`mmap` возвращает указатель, выровненный по границе страницы (4096 байтов на x86-64 Linux). Чтение записей из отображённой памяти без копирования (zero-copy) требует трёх правил:

1. **Отсутствие неявного выравнивания**: располагайте поля от большего выравнивания к меньшему, заполняйте промежутки полями `reserved` и проверяйте с помощью `static_assert`.
2. **Выровненные смещения**: `uint64_t` после 6-байтового заголовка оказывается на невыровненном смещении 6. Дополняйте заголовки и записи до 8 или 16 байтов.
3. **Время жизни и строгое алиасирование (strict aliasing)**: объявленный массив `uint8_t` нельзя читать через `struct Header *` ни в одном из двух языков (строгое алиасирование). Отображённая память не имеет объявленного типа, поэтому в C это там разрешено; формально в C++17 — нет, так как объект не был создан. Копирование в локальную структуру через `memcpy` корректно везде.

> [cpp] Правила неявного времени жизни (implicit-lifetime) в C++20 позволяют `std::memcpy` и функциям выделения памяти неявно создавать агрегаты скалярных типов. Стандарт не говорит, что `mmap` делает то же самое; именно для этого случая в C++23 добавлена функция `std::start_lifetime_as`. До тех пор переносимым выбором остаётся `memcpy` в локальную структуру, и оно всё равно необходимо, когда требуется переставлять байты.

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

## Что записать в конспект

- Почему `fwrite` структуры не работает: выравнивание, порядок байтов, разрядность типов в ABI, указатели.
- Почему упакованные структуры небезопасны: невыровненные указатели на поля вызывают неопределённое поведение.
- Явные вспомогательные функции со сдвигами и масками; `std::endian` (C++20) против `<stdbit.h>` (C23) и `<arpa/inet.h>`.
- Курсор с проверкой границ (`end - p >= n`) и `std::span` (C++20).
- Строки с префиксом длины против строк с завершающим нулём; TLV для прямой совместимости.
- Varint LEB128 (7 битов + флаг `0x80`, максимум 10 байтов) и ZigZag для знаковых целых.
- Магические числа, мажорное/минорное версионирование, а также CRC-32 против криптографического MAC.
- Правила выравнивания `mmap`, `static_assert` и `memcpy` против типов с неявным временем жизни в C++20.
