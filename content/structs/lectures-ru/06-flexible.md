# Гибкие члены-массивы и записи переменного размера

## Гибкие члены-массивы

Обычно структура имеет фиксированный размер, известный на этапе компиляции. Когда заголовку требуются полезные данные переменного размера (variable-length payload) в том же блоке кучи, стандарт C99 ввёл **гибкий член-массив** (flexible array member, FAM): неограниченный массив в качестве последнего члена `struct`.

```c run
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>

struct vec {
    size_t len;
    int data[];              // flexible array member
};

int main(void) {
    size_t n = 4;
    struct vec *v = malloc(sizeof *v + n * sizeof v->data[0]);
    if (!v) return 1;
    v->len = n;
    for (size_t i = 0; i < n; i++) v->data[i] = (int)(i * 10);
    printf("%zu %d %d\n", v->len, v->data[0], v->data[3]); //> 4 0 30
    free(v);
}
```

Стандартный C (C17/C23) накладывает на FAM четыре правила:

- Он должен находиться в `struct`, но никогда не в `union`.
- Он должен быть **последним** членом этого `struct`.
- Перед ним должен быть **хотя бы один именованный член**.
- `struct` с FAM не может быть элементом массива, а в стандартном C не может быть членом другого `struct` (GCC допускает вложенные структуры с FAM только как расширение GNU).

> [cpp] В стандартном C++20 **нет** гибких членов-массивов. `int data[];` принимается компиляторами GCC и Clang только как расширение GNU и завершается ошибкой при `-pedantic-errors`.

## Размер, offsetof и хвостовое заполнение

`sizeof` не учитывает элементы FAM, поскольку их количество неизвестно на этапе компиляции, но всё равно включает:

1. Любое внутреннее заполнение (internal padding), необходимое для выравнивания FAM.
2. Любое **хвостовое заполнение** (tail padding), необходимое для округления `sizeof(struct s)` вверх до выравнивания структуры.

Из-за правила 2 значение `offsetof(struct s, fam)` может быть **меньше**, чем `sizeof(struct s)`. На архитектуре x86-64, когда `uint64_t` и `uint32_t` предшествуют FAM `uint8_t`:

```mem
0x00..0x07 | a       | uint64_t | align 8, size 8
0x08..0x0b | b       | uint32_t | align 4, size 4
0x0c       | c[0]    | uint8_t  | offsetof(c) == 12, sits in tail padding
0x0d..0x0f | pad     | ...      | tail padding to align 8; sizeof == 16
```

Поскольку `uint8_t` имеет выравнивание 1, `c[0]` начинается со смещения 12, внутри 4 байтов хвостового заполнения, которые округляют `sizeof` до 16. Когда более широкий FAM следует за более узким полем, заполнение располагается *перед* FAM, и `offsetof` равно `sizeof`.

```c run
#include <stdalign.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>

struct tail_pad {
    uint64_t a;
    uint32_t b;
    uint8_t c[];
};

struct pre_pad {
    int n;
    double d[];
};

int main(void) {
    printf("%zu %zu %zu\n", sizeof(struct tail_pad), offsetof(struct tail_pad, c), alignof(struct tail_pad)); //> 16 12 8
    printf("%zu %zu %zu\n", sizeof(struct pre_pad), offsetof(struct pre_pad, d), alignof(struct pre_pad)); //> 8 8 8
}
```

Никогда не выделяйте меньше `sizeof(struct s)` байтов. Для `n = 1` на `struct tail_pad` значение `offsetof(..., c) + 1` составляет 13 байтов, что меньше `sizeof(struct tail_pad)` (16); обнуление или присваивание `*p` через `sizeof *p` приведёт к переполнению. Выделяйте `sizeof *p + n * sizeof p->fam[0]` или `max(sizeof *p, offsetof(...) + n * sizeof p->fam[0])`.

## Выделение памяти и проверки на переполнение

Наивное выражение `malloc(sizeof *b + n * sizeof b->data[0])` может переполнить `size_t`. Поскольку беззнаковая арифметика выполняется по модулю `2^64`, слишком большое значение `n` оборачивается (wraps) в небольшое количество байтов; `malloc` завершается успешно, и запись `n` элементов переполняет буфер в куче.

Проверьте `n` относительно `SIZE_MAX` перед умножением:

```c run
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

struct buf {
    size_t len;
    uint64_t data[];
};

static struct buf *buf_new(size_t n) {
    struct buf *b = NULL;
    if (n > (SIZE_MAX - sizeof *b) / sizeof b->data[0]) return NULL;
    b = malloc(sizeof *b + n * sizeof b->data[0]);
    if (b) b->len = n;
    return b;
}

int main(void) {
    struct buf *ok = buf_new(3);
    struct buf *bad = buf_new(SIZE_MAX / 4);
    printf("%d %d\n", ok != NULL, bad == NULL); //> 1 1
    free(ok);
}
```

> [c] Стандарт C23 добавляет `<stdckdint.h>` с `ckd_mul` и `ckd_add`, которые при переполнении возвращают `true` вместо оборачивания.

```c
// C23 checked allocation size
#include <stdckdint.h>
size_t payload = 0, total = 0;
if (ckd_mul(&payload, n, sizeof b->data[0]) ||
    ckd_add(&total, sizeof *b, payload)) {
    return NULL;
}
```

## Устаревшие приёмы: [1] и [0]

До того как в C99 появился `T data[];`, в коде на C использовались два приёма, существовавших до стандарта:

```c
struct old_one  { size_t len; int data[1]; }; // C89 "struct hack"
struct old_zero { size_t len; int data[0]; }; // GNU C extension
```

| Форма | Стандарт | `sizeof` включает | Выделение через `n = 0` | Границы / статус UB |
|---|---|---|---|---|
| `T data[1]` | C89 | 1 элемент + хвостовое заполнение | Требует `n ? n - 1 : 0` | Индексирование `i >= 1` — это UB |
| `T data[0]` | Расширение GNU | Только заголовок + хвостовое заполнение | Естественное (работает `n = 0`) | Нестандартно (`-pedantic` выдаёт предупреждение) |
| `T data[]` | C99 / C17 / C23 | Только заголовок + хвостовое заполнение | Естественное (работает `n = 0`) | Стандартно, дружелюбно к оптимизатору |

> [ub] При использовании `int data[1]` обращение к `p->data[i]` для `i >= 1` выходит за объявленную границу `1`. При включённом `-fstrict-flex-arrays=3` и санитайзерах границ (bounds sanitizers) `data[1]` является выходом за пределы массива и неопределённым поведением (UB). Используйте `[]` во всём новом коде на C.

## Копирование и инициализация

Присваивание структур `*b = *a` копирует только `sizeof *a` байтов — фиксированный заголовок — и оставляет хвостовые элементы нетронутыми. В стандартных C17 и C23 элементы FAM также не могут появляться в фигурном инициализаторе (brace initializer), таком как `{ 2, {10, 20} }` (GCC допускает это только как расширение).

Чтобы скопировать объект с FAM, убедитесь, что у `b` достаточно ёмкости (capacity), и вызовите `memcpy` для заголовка и всех элементов.

```c run
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

struct msg {
    size_t len;
    int items[];
};

static size_t msg_bytes(size_t n) {
    return sizeof(struct msg) + n * sizeof(int);
}

int main(void) {
    struct msg *a = malloc(msg_bytes(2));
    struct msg *b = malloc(msg_bytes(2));
    if (!a || !b) return 1;
    a->len = 2; a->items[0] = 10; a->items[1] = 20;
    b->len = 0; b->items[0] = 99; b->items[1] = 99;

    *b = *a;                                      // copies header only
    printf("%zu %d\n", b->len, b->items[0]);      //> 2 99

    memcpy(b, a, msg_bytes(a->len));              // copies header and elements
    printf("%zu %d %d\n", b->len, b->items[0], b->items[1]); //> 2 10 20
    free(a);
    free(b);
}
```

## Атрибут counted_by

За пределами функции, вызвавшей `malloc`, компилятор не знает, сколько элементов содержит `p->payload`. GCC 15+ и Clang 18+ поддерживают `__attribute__((counted_by(member)))`, чтобы `_FORTIFY_SOURCE`, `__builtin_dynamic_object_size` и `-fsanitize=bounds` могли проверять границы FAM:

```c
// GCC 15+ / Clang 18+
struct packet {
    size_t len;
    uint8_t payload[] __attribute__((counted_by(len)));
};
```

Правила для `counted_by`:

- Присваивайте `p->len` **до** индексирования `p->payload[i]`.
- Никогда не допускайте, чтобы `p->len` превышало количество выделенных элементов, и сохраняйте его неотрицательным, если тип знаковый.

## Записи переменного размера в буфере

Записи переменного размера не могут образовать массив C `struct rec arr[]`, поскольку каждый элемент массива имеет одинаковый размер. Вместо этого храните **записи с префиксом длины** (length-prefixed records) в байтовом буфере:

- **Упакованные (сетевые/дисковые) записи** (packed wire/disk records): поля и полезные данные располагаются вплотную друг к другу без заполнения. Записи после первой могут быть не выровнены.
- **Выровненные записи в памяти**: каждая запись начинается со смещения, кратного `alignof(struct rec)`. Округление `offsetof(struct rec, data) + payload_bytes` вверх до `alignof(struct rec)` выравнивает следующий заголовок и гарантирует шаг (stride) не менее `sizeof(struct rec)`.

> [ub] Разыменование невыровненного `struct rec *` внутри упакованного буфера является UB как в C, так и в C++ и вызывает ловушку (trap) под UBSan. Для упакованных сетевых форматов копируйте заголовки наружу с помощью `memcpy`.

Для выравнивания `a`, являющегося степенью двойки, `align_up(n, a)` равно `(n + a - 1) & ~(a - 1)`. При `struct rec { uint32_t tag; uint16_t len; uint8_t data[]; };` значение `offsetof(data)` равно 6, а `alignof(struct rec)` равно 4:

```mem
0x00..0x05 | rec 0 hdr  | tag=1, len=3  | offset 0 (aligned to 4)
0x06..0x08 | rec 0 data | 'A', 'A', 'A' | 3 bytes
0x09..0x0b | pad        | ...           | align_up(6 + 3, 4) == 12
0x0c..0x11 | rec 1 hdr  | tag=2, len=2  | offset 12 (aligned to 4)
0x12..0x13 | rec 1 data | 'B', 'B'      | align_up(6 + 2, 4) == 20 total
```

Никогда не переходите к следующей записи через `r++`, так как это прибавляет константу `sizeof(struct rec)`. Перемещайтесь по буферу с байтовым шагом (byte stride):

```c run
#include <stdalign.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

struct rec {
    uint32_t tag;
    uint16_t len;
    uint8_t data[];
};

static size_t align_up(size_t n, size_t a) {
    return (n + a - 1) & ~(a - 1);
}

static size_t rec_stride(size_t len) {
    return align_up(offsetof(struct rec, data) + len, alignof(struct rec));
}

int main(void) {
    uint8_t *buf = calloc(1, 64);
    if (!buf) return 1;

    size_t off = 0;
    uint16_t lens[2] = {3, 2};
    for (int i = 0; i < 2; i++) {
        struct rec *r = (struct rec *)(void *)(buf + off);
        r->tag = (uint32_t)(i + 1);
        r->len = lens[i];
        memset(r->data, 'A' + i, lens[i]);
        off += rec_stride(lens[i]);
    }

    for (size_t pos = 0; pos < off; ) {
        const struct rec *r = (const struct rec *)(const void *)(buf + pos);
        printf("%s[%zu:%u:%c]", pos ? " " : "", pos, r->tag, r->data[0]);
        pos += rec_stride(r->len);
    }
    printf("\n"); //> [0:1:A] [12:2:B]
    free(buf);
}
```

## Строки с заголовками

Строки в C имеют `O(n)` `strlen` и не хранят ёмкость. Размещение заголовка перед `char buf[]` и возврат `h->buf` (паттерн Redis SDS) даёт `O(1)` длину и ёмкость, сохраняя совместимость с `printf` и `strcmp`. Вспомогательные функции отступают назад на `offsetof(struct hstr, buf)`, чтобы добраться до заголовка.

```c run
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

struct hstr {
    size_t len;
    size_t cap;
    char buf[];
};

static char *hstr_new(const char *s, size_t cap) {
    size_t len = strlen(s);
    if (cap < len) cap = len;
    struct hstr *h = malloc(sizeof *h + cap + 1);
    if (!h) return NULL;
    h->len = len;
    h->cap = cap;
    memcpy(h->buf, s, len + 1);
    return h->buf;
}

static struct hstr *hstr_hdr(char *s) {
    return (struct hstr *)(void *)(s - offsetof(struct hstr, buf));
}

static void hstr_free(char *s) {
    if (s) free(hstr_hdr(s));
}

int main(void) {
    char *s = hstr_new("hello", 16);
    if (!s) return 1;
    struct hstr *h = hstr_hdr(s);
    printf("%s %zu %zu\n", s, h->len, h->cap); //> hello 5 16
    hstr_free(s);
}
```

> [note] Всегда освобождайте такие строки с помощью `hstr_free(s)`. Вызов `free(s)` передаёт внутренний указатель (interior pointer) и повреждает кучу.

## Альтернативы в C++

> [cpp] Здесь C++20 отличается от C: FAM не являются частью стандарта, а объекты с конструкторами или деструкторами требуют управления временем жизни объекта (object lifetime management), а не сырого `malloc`.

Обычно встраивают `std::vector<T>` или `std::string` и следуют Правилу нуля (Rule of Zero). Когда требуется единое непрерывное выделение памяти, выделяйте выровненное сырое хранилище (raw storage) с помощью `::operator new` и конструируйте заголовок и хвостовые элементы явно:

1. Вычислите выровненное смещение хвостовой части: `align_up(sizeof(Header), alignof(T))`.
2. Выделите `offset + n * sizeof(T)` байтов с помощью `::operator new(bytes, std::align_val_t{max_align})` после проверки на переполнение.
3. Сконструируйте заголовок с помощью размещающего (placement) `new (mem) Header{...}`, а элементы — с помощью `std::uninitialized_fill_n` или `std::construct_at`. Избегайте размещающего оператора для массивов `new (ptr) T[n]`, который может потребовать дополнительный ABI-маркер массива (array cookie).
4. Предоставьте доступ к элементам через `std::span<T>` и выполняйте очистку с помощью `std::destroy_n`, `p->~Header()` и `::operator delete(raw, std::align_val_t{max_align})`.

```cpp run
#include <algorithm>
#include <cstddef>
#include <iostream>
#include <memory>
#include <new>
#include <span>

struct Packet {
    std::size_t n;
    static std::size_t align_up(std::size_t v, std::size_t a) {
        return (v + a - 1) & ~(a - 1);
    }
    static std::size_t data_offset() {
        return align_up(sizeof(Packet), alignof(double));
    }
    std::span<double> data() {
        auto *raw = reinterpret_cast<std::byte *>(this) + data_offset();
        return {std::launder(reinterpret_cast<double *>(raw)), n};
    }
};

struct PacketDeleter {
    void operator()(Packet *p) const noexcept {
        if (!p) return;
        std::destroy_n(p->data().data(), p->n);
        void *raw = p;
        p->~Packet();
        constexpr auto al = std::align_val_t{std::max(alignof(Packet), alignof(double))};
        ::operator delete(raw, al);
    }
};

std::unique_ptr<Packet, PacketDeleter> make_packet(std::size_t n, double fill) {
    constexpr std::size_t al = std::max(alignof(Packet), alignof(double));
    std::size_t off = Packet::data_offset();
    if (n > (std::size_t(-1) - off) / sizeof(double)) throw std::bad_alloc();
    void *mem = ::operator new(off + n * sizeof(double), std::align_val_t{al});
    Packet *p = new (mem) Packet{n};
    auto *arr = reinterpret_cast<double *>(static_cast<std::byte *>(mem) + off);
    std::uninitialized_fill_n(arr, n, fill);
    return std::unique_ptr<Packet, PacketDeleter>(p);
}

int main() {
    auto p = make_packet(3, 2.5);
    p->data()[1] = 7.0;
    std::cout << p->n << ' ' << p->data()[0] << ' ' << p->data()[1] << '\n'; //> 3 2.5 7
}
```

## Что записать в конспект

- Четыре правила для гибких членов-массивов в C (`T data[]`), а также почему `[1]` является UB, а `[0]` нестандартно.
- Почему `offsetof(struct s, fam)` может быть меньше `sizeof(struct s)` (хвостовое заполнение) и почему выделения памяти должны быть не менее `sizeof(struct s)` байтов.
- Проверка на переполнение `n > (SIZE_MAX - sizeof *b) / sizeof b->data[0]` (и средства C23 `ckd_mul` / `ckd_add`).
- Почему `*b = *a` копирует только заголовок и почему `counted_by(len)` требует установки `len` до обращения к FAM.
- Формула байтового шага `align_up(offsetof(struct rec, data) + len, alignof(struct rec))` для выровненных записей переменного размера.
- Как строки с префиксом-заголовком возвращают `h->buf` в виде `char *` и освобождаются через `s - offsetof(struct hstr, buf)`.
- Альтернативы в C++20: `std::vector` или `::operator new` + размещающий `new` + `std::destroy_n` + `std::span` для хвостовых массивов с единым выделением памяти.
