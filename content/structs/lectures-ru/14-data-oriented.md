# Проектирование, ориентированное на данные (data-oriented design)

Объектно-ориентированный код группирует данные вокруг отдельной сущности. Проектирование, ориентированное на данные, группирует их вокруг **преобразований**, которые процессор выполняет массово. На архитектуре x86-64 арифметика дешёвая, а главная проблема — простои в ожидании памяти (memory stalls): попадание в кэш L1 занимает ~4 такта, L2 — ~12, L3 — ~40, а обращение к DRAM — ~200+ тактов.

## Кэш-линии и размещение в памяти

Процессор никогда не считывает из оперативной памяти один байт. В x86-64 Linux каждая пересылка передаёт выровненную **64-байтную кэш-линию (cache line)**, охватывающую `[addr & ~63, (addr & ~63) + 64)`.

Чтение 4 байт из 64-байтной структуры тратит впустую 60 байт загруженной линии. Эффективная пропускная способность падает в 16 раз, а кэш L1 заполняется неиспользуемыми полями.

## AoS, SoA и AoSoA

Три схемы размещения данных балансируют между локальностью полей одной сущности и непрерывностью одноимённых полей разных сущностей:

| Размещение | Порядок в памяти | Лучше всего подходит для | Недостаток |
|---|---|---|---|
| **AoS** (массив структур, Array of Structures) | `x0 y0 z0 ... x1 y1 z1 ...` | обращение к большинству полей одного элемента | тратит кэш-линии впустую в циклах по одному полю |
| **SoA** (структура массивов, Structure of Arrays) | `x0 x1 x2 ... y0 y1 y2 ...` | массовые циклы по 1–3 полям, SIMD | лишние потоки памяти при произвольном доступе к одному элементу |
| **AoSoA** (блочный AoS из SoA) | блоки по `W` элементов в формате SoA | SIMD-циклы, которым нужна ограниченная локальность | чуть более сложная индексация (`i / W`, `i % W`) |

```mem
0x0000 | AoS item 0 | p[0].x p[0].y ... p[0].name | 48 B, only 4 B of it is x
0x0030 | AoS item 1 | p[1].x p[1].y ... p[1].name | the next x is 48 B further
0x1000 | SoA line 0 | x[0] x[1] x[2] ... x[15]    | 16 floats per line, 100% used
```

В AoSoA выбирайте ширину блока `W` равной размеру кэш-линии (`16` значений float = 64 байта) или регистра AVX2 (`8` значений float = 32 байта). Если `W` — степень двойки, `i / W` и `i % W` компилируются в сдвиг и маску.

```c run
#include <stddef.h>
#include <stdio.h>
struct particle_aos { float x, y, z, vx, vy, vz; int id; char name[20]; };
struct particle_soa { float x[1024], y[1024], z[1024]; };
struct particle_tile8 { float x[8], y[8], z[8], vx[8], vy[8], vz[8]; };
int main(void) {
    size_t n = 1024;
    size_t aos_bytes = n * sizeof(struct particle_aos);
    size_t soa_x_bytes = n * sizeof(float);
    printf("%zu %zu\n", sizeof(struct particle_aos), sizeof(struct particle_tile8)); //> 48 192
    printf("%zu %zu\n", (aos_bytes + 63) / 64, (soa_x_bytes + 63) / 64); //> 768 64
    size_t i = 19;
    printf("%zu %zu\n", i / 8, i % 8); //> 2 3
}
```

Обновление только `x` у 1024 частиц затрагивает 768 кэш-линий в AoS против 64 в SoA, при этом GCC автоматически векторизует непрерывный цикл по `float` без операций выборки по индексам (gather).

## Разделение на горячие/холодные данные и упаковка структур

Отделяйте **горячие (hot)** поля, читаемые в плотных циклах, от **холодных (cold)** полей, нужных только при создании, ошибках или отображении. Храните холодные поля в параллельном массиве `cold[]` с тем же индексом, вместо того чтобы тянуть текстовые метки или временные метки в каждую горячую кэш-линию.

Упаковывайте горячие структуры для уменьшения размера:

1. Упорядочите поля от наибольшего выравнивания к наименьшему, чтобы убрать внутреннее выравнивание (padding).
2. Сузьте типы там, где позволяет диапазон значений (`uint32_t` или `uint16_t` вместо `size_t` или `double`).
3. Объедините логические флаги и небольшие теги в одно целое число с битовыми флагами в оставшемся пространстве.

```c run
#include <stdint.h>
#include <stdio.h>
struct item_raw { uint8_t kind; double weight; uint16_t flags; uint64_t id; char label[32]; };
struct item_hot { uint32_t id; float weight; uint16_t flags; uint8_t kind; };
struct item_cold { char label[32]; };
int main(void) {
    printf("%zu %zu %zu\n", sizeof(struct item_raw), sizeof(struct item_hot), sizeof(struct item_cold)); //> 64 12 32
    printf("%zu %zu\n", 64 / sizeof(struct item_raw), 64 / sizeof(struct item_hot)); //> 1 5
}
```

Разделение и упаковка повышают плотность с 1 элемента на кэш-линию до 5.

> [ub] Избегайте `__attribute__((packed))` для горячих массивов. Невыровненное чтение может пересечь границу двух кэш-линий, а передача адреса невыровненного поля в параметр `T *` является неопределённым поведением.

## Ложное разделение (false sharing) и alignas(64)

Два потока, записывающие независимые поля внутри одной и той же 64-байтной кэш-линии, сталкиваются с **ложным разделением (false sharing)**. Протокол когерентности кэшей при каждой записи перебрасывает эксклюзивное владение линией между ядрами, что убивает параллельное масштабирование.

Выравнивайте слоты для отдельных потоков по границе 64 байт с помощью `alignas(64)`. Поскольку `sizeof` всегда кратен выравниванию, каждый слот получает собственную кэш-линию.

```cpp run
#include <cstdint>
#include <iostream>
struct Packed { std::uint64_t count; };
struct alignas(64) Padded { std::uint64_t count; };
int main() {
    Packed a[2]{};
    Padded b[2]{};
    auto diff_a = reinterpret_cast<std::uintptr_t>(&a[1]) - reinterpret_cast<std::uintptr_t>(&a[0]);
    auto diff_b = reinterpret_cast<std::uintptr_t>(&b[1]) - reinterpret_cast<std::uintptr_t>(&b[0]);
    std::cout << sizeof(Packed) << ' ' << diff_a << '\n'; //> 8 8
    std::cout << sizeof(Padded) << ' ' << diff_b << '\n'; //> 64 64
    std::cout << (reinterpret_cast<std::uintptr_t>(&b[0]) % 64) << '\n'; //> 0
}
```

> [c] В C17 встроенным ключевым словом является `_Alignas(64)`; для `alignas(64)` требуется `#include <stdalign.h>`. Поскольку `malloc` гарантирует только `alignof(max_align_t)` (16 байт в x86-64 Linux), массивы в куче, которым нужно выравнивание на 64 байта, должны использовать `aligned_alloc(64, bytes)` (`bytes` в C17 должен быть кратен 64).

> [cpp] В C++20 `alignas(64)` — это ключевое слово, а `new T[n]` и `std::vector<T>` автоматически учитывают расширенное выравнивание (over-aligned) для `T`. В C++17 в `<new>` добавили `std::hardware_destructive_interference_size`, хотя GCC выдаёт предупреждение при `-Winterference-size` в заголовочных файлах; на x86-64 `alignas(64)` задаётся явно.

## Индексы, дескрипторы (handles) и карты слотов (slot maps)

На x86-64 указатели занимают 8 байт, становятся недействительными при росте `realloc` или `std::vector` и не могут быть напрямую сохранены на диск. Замена указателей на 32-битные индексы `uint32_t` вдвое уменьшает размер ссылок, переживает перемещение массива и чисто сериализуется.

Сырые индексы всё ещё допускают **ошибку ABA (ABA bug)**: освобождение слота `0` и выделение нового элемента в `0` позволяет устаревшим индексам прочитать чужой объект. **Карта слотов (slot map)** объединяет каждый индекс со счётчиком **поколения (generation)** в дескрипторе `{idx, gen}`.

Каждый слот хранит `gen`, `alive` и `union`, где находится либо активная полезная нагрузка, либо `next_free` при неактивном слоте — встроенный **список свободных слотов (free list) внутри слотов** без затрат дополнительной памяти.

```mem
slot[0] | gen=2, alive=1 | val=30         | active (stale {0,1} rejected)
slot[1] | gen=1, alive=1 | val=20         | active
slot[2] | gen=1, alive=0 | next_free=3    | free_head -> 2 -> 3 -> NONE
slot[3] | gen=1, alive=0 | next_free=NONE | tail of embedded free list
```

```c run
#include <stdint.h>
#include <stdio.h>
enum { CAP = 4 };
#define NONE UINT32_MAX
typedef struct { uint32_t idx, gen; } handle_t;
struct slot {
    uint32_t gen;
    uint8_t alive;
    union { int val; uint32_t next_free; } u;
};
struct slot_map { struct slot s[CAP]; uint32_t free_head; };
void sm_init(struct slot_map *m) {
    for (uint32_t i = 0; i < CAP; i++) {
        m->s[i].gen = 1;
        m->s[i].alive = 0;
        m->s[i].u.next_free = (i + 1 < CAP) ? i + 1 : NONE;
    }
    m->free_head = 0;
}
handle_t sm_alloc(struct slot_map *m, int val) {
    uint32_t i = m->free_head;
    if (i == NONE) return (handle_t){NONE, 0};
    m->free_head = m->s[i].u.next_free;
    m->s[i].alive = 1;
    m->s[i].u.val = val;
    return (handle_t){i, m->s[i].gen};
}
void sm_free(struct slot_map *m, handle_t h) {
    if (h.idx >= CAP || !m->s[h.idx].alive || m->s[h.idx].gen != h.gen) return;
    m->s[h.idx].alive = 0;
    m->s[h.idx].gen++;
    m->s[h.idx].u.next_free = m->free_head;
    m->free_head = h.idx;
}
int *sm_get(struct slot_map *m, handle_t h) {
    if (h.idx >= CAP || !m->s[h.idx].alive || m->s[h.idx].gen != h.gen) return NULL;
    return &m->s[h.idx].u.val;
}
int main(void) {
    struct slot_map m; sm_init(&m);
    handle_t a = sm_alloc(&m, 10), b = sm_alloc(&m, 20);
    sm_free(&m, a);
    handle_t c = sm_alloc(&m, 30);
    printf("%u:%u %u:%u\n", a.idx, a.gen, c.idx, c.gen); //> 0:1 0:2
    printf("%d %d\n", sm_get(&m, a) == NULL, *sm_get(&m, c)); //> 1 30
    printf("%d\n", *sm_get(&m, b)); //> 20
}
```

> [cpp] В C++20 переключение `union` с нетривиальной полезной нагрузкой требует `std::construct_at` и `std::destroy_at`. Хранение тривиального индекса `uint32_t` в отдельный плотный массив данных избавляет от ручных вызовов управления временем жизни.

## Обработка на основе существования (existence-based processing) и сортировка массива ключей

Проверка `if (!e.alive) continue;` внутри горячего цикла тратит кэш-линии впустую и вызывает ошибки предсказания переходов (branch mispredictions). **Обработка на основе существования (existence-based processing)** хранит в плотном массиве только живые элементы. Когда порядок не важен, удаляйте неактивные элементы за O(1) методом **swap-and-pop**: перезапишите слот `i` элементом `back()` и удалите последний элемент.

```cpp run
#include <cstddef>
#include <iostream>
#include <vector>
struct Enemy { int id, hp; };
void kill_at(std::vector<Enemy> &alive, std::size_t i) {
    alive[i] = alive.back();
    alive.pop_back();
}
int main() {
    std::vector<Enemy> alive{{10, 5}, {20, 0}, {30, 8}, {40, 0}};
    for (std::size_t i = 0; i < alive.size(); ) {
        if (alive[i].hp <= 0) kill_at(alive, i);
        else ++i;
    }
    std::cout << alive.size() << ": " << alive[0].id << ' ' << alive[1].id << '\n'; //> 2: 10 30
}
```

Аналогично избегайте прямой сортировки широких записей. Сортировка 128-байтных структур копирует по 128 байт при каждом обмене и забивает кэши неиспользуемыми данными. Вместо этого отсортируйте массив 8-байтных `{key, idx}`, а затем читайте или переставляйте элементы через `idx`.

```cpp run
#include <algorithm>
#include <cstdint>
#include <iostream>
#include <vector>
struct Record { int score; char payload[124]; };
struct KeyIdx { int score; std::uint32_t idx; };
int main() {
    std::vector<Record> recs{{30, "c"}, {10, "a"}, {20, "b"}};
    std::vector<KeyIdx> keys(recs.size());
    for (std::uint32_t i = 0; i < recs.size(); ++i) keys[i] = {recs[i].score, i};
    std::sort(keys.begin(), keys.end(),
              [](KeyIdx a, KeyIdx b) { return a.score < b.score; });
    std::cout << sizeof(Record) << ' ' << sizeof(KeyIdx) << '\n'; //> 128 8
    std::cout << recs[keys[0].idx].payload << ' ' << recs[keys[1].idx].payload << ' ' << recs[keys[2].idx].payload << '\n'; //> a b c
}
```

## Табличный код, ветвления и предвыборка (prefetching)

Заменяйте глубокие цепочки `if / else if` и плотные конструкции `switch` на **таблицу поиска (lookup table)**, индексируемую перечислением или тегом. Таблицы с чистыми данными снижают нагрузку на кэш инструкций и избавляют от косвенных вызовов, мешающих встраиванию (inlining).

```c run
#include <stdio.h>
enum tok { TOK_NUM, TOK_ID, TOK_OP, TOK_COUNT };
struct tok_meta { const char *name; unsigned char prec; unsigned char right_assoc; };
static const struct tok_meta meta[TOK_COUNT] = {
    [TOK_OP]  = {"op",  2, 1},
    [TOK_NUM] = {"num", 0, 0},
    [TOK_ID]  = {"id",  0, 0},
};
int main(void) {
    enum tok t = TOK_OP;
    printf("%s %u %u\n", meta[t].name, meta[t].prec, meta[t].right_assoc); //> op 2 1
}
```

> [cpp] C++20 поддерживает назначенные инициализаторы (designated initializers) для полей структур (`.prec = 2`) только в порядке объявления; инициализаторы массивов в произвольном порядке (`[TOK_OP] = ...`) работают в C17/C23, но не в C++20.

В C23 для `alignas` не нужен заголовочный файл, а `constexpr` работает со статическими таблицами данных так же, как и в C++20:

```c
// C23-only syntax: built-in alignas and constexpr object tables
struct worker_slot { alignas(64) unsigned long long count; };
constexpr unsigned char popcount4[16] = {
    0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4
};
```

Непредсказуемые переходы, зависящие от данных (`if (x[i] > limit)`), стоят на x86-64 ~15–20 тактов при каждой ошибке предсказания. Либо разделите данные так, чтобы ветвь оставалась постоянной для каждой половины, либо используйте арифметику без ветвлений / условную пересылку (`cmov` через простые тернарные выражения).

Последовательные циклы и циклы по массиву с фиксированным шагом автоматически запускают **аппаратный предвыборщик (hardware prefetcher)** x86-64, тогда как обход по указателям (pointer chasing, `p = p->next`) простаивает на каждом зависимом чтении. Для предсказуемых произвольных обращений, таких как `data[idx[i]]`, встроенная функция GCC `__builtin_prefetch(addr, rw, locality)` позволяет подгрузить будущую линию заранее, если работы в цикле достаточно, чтобы скрыть задержку DRAM:

```c
for (size_t i = 0; i < n; i++) {
    if (i + 8 < n) __builtin_prefetch(&data[idx[i + 8]], 0, 1);
    acc += data[idx[i]].weight;
}
```

## Измерения и когда не стоит усложнять

Измеряйте перед тем, как переделывать размещение данных: компиляторы могут неожиданно разворачивать, векторизовать и сворачивать ветвления:

- `perf stat -e cycles,instructions,L1-dcache-load-misses,LLC-load-misses,branch-misses ./prog` показывает, действительно ли преобладают промахи кэша или ошибки предсказания переходов.
- `pahole` читает отладочную информацию DWARF, чтобы вывести смещения полей, пустоты выравнивания (padding holes) и пересечения границ кэш-линий.
- GCC `-Wpadded` отмечает выравнивание в структурах; `-fopt-info-vec` сообщает о векторизованных циклах.
- Делайте бенчмарки с помощью `-O2`/`-O3`, прогоняйте размеры рабочего набора (working set) через L1, L2 и DRAM и используйте результаты вычислений, чтобы удаление мёртвого кода (dead-code elimination) не могло вырезать цикл.

Откажитесь от AoSoA, битовой упаковки и карт слотов, когда `N` помещается в кэш L1, путь кода выполняется один раз при запуске, узким местом является ввод-вывод или блокировки, либо профилирование показывает, что промахи кэша незначительны. На холодных путях побеждает простой код.

## Что записать в конспект

- Арифметика кэш-линий на x86-64 (64 байта, `addr & ~63`): почему AoS тратит пропускную способность впустую в циклах по одному полю, а SoA и AoSoA уплотняют используемые поля.
- Разделение на горячие/холодные поля и упаковка по выравниванию и размеру; почему `__attribute__((packed))` вредит горячим массивам.
- Ложное разделение: `alignas(64)` (`_Alignas` / `<stdalign.h>` и `aligned_alloc` в C17; встроенный `alignas` и выровненный `new` в C++20).
- Карты слотов: дескрипторы `{idx, gen}`, проверка поколений и встроенный список свободных слотов `union` внутри неактивных слотов.
- Плотные массивы на основе существования (swap-and-pop) и сортировка `{key, idx}` для широких структур.
- Таблицы поиска (`[TAG] = ...` в C и в C++20), ошибки предсказания переходов и код без ветвлений, `__builtin_prefetch` и `perf stat` / `pahole`.
