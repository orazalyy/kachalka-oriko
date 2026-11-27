# Копирование, сравнение, хеширование

## Семантика присваивания и memcpy

Присваивание одной структуры другой (`b = a;`) копирует значение каждого члена. В отличие от обычных массивов, массивы фиксированного размера, обёрнутые в структуру, копируются поэлементно.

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

В C присваивание структур копирует значение объекта, но байты выравнивания (padding bytes) принимают неуточнённые значения: компилятор может пропустить их или перезаписать. В отличие от этого, `memcpy(&b, &a, sizeof a)` копирует каждый байт буквально, включая выравнивание. Для любой структуры в C без полей `volatile` вызов `memcpy` даёт те же значения членов, что и `b = a`.

> [cpp] В C++ операция `b = a` вызывает `operator=`, что по умолчанию означает почленное присваивание, а не сырое побайтовое копирование. `memcpy` даёт тот же результат по значению только для **тривиально копируемых** (trivially copyable) типов (`std::is_trivially_copyable_v<T>`). Вызов `memcpy` для структуры с `std::string`, `std::vector` или пользовательским деструктором — это неопределённое поведение.

## Поверхностное копирование, глубокое копирование и владение

Присваивание структур всегда выполняет поверхностное копирование (shallow copy) полей-указателей: копируется адрес, а не целевой буфер. В C по одному лишь определению структуры не видно, владеет ли поле-указатель своей памятью или просто заимствует представление чужого хранилища.

- **Владеющее поле**: структура отвечает за освобождение ресурса (`free` в C). Для копирования нужна специальная функция клонирования, а для очистки — функция уничтожения.
- **Заимствующее поле**: структура хранит невладеющий указатель (например, `const char *ptr; size_t len;`). Поверхностное присваивание безопасно до тех пор, пока объект, на который указывает указатель, живёт дольше всех копий.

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

> [cpp] Выражайте владение напрямую через типы членов, чтобы его проверял компилятор: `std::string` и `std::vector` выполняют глубокое копирование (deep copy) при присваивании, `std::unique_ptr` запрещает копирование и допускает только перемещение, а `std::string_view` или `std::span` обозначают невладеющее заимствование.

## Проверка равенства и почему memcmp не работает

В C нет встроенного `==` для структур; `a == b` вызывает ошибку компиляции. Использование `memcmp(&a, &b, sizeof a) == 0` — частая ошибка, которая не работает по четырём причинам:

1. **Байты выравнивания**: две структуры с равными полями могут содержать разные байты в области выравнивания.
2. **Отрицательный ноль**: стандарт IEEE 754 определяет `-0.0 == +0.0` как истину, но у `-0.0` установлен знаковый бит (`0x80` в старшем байте на x86-64), поэтому `memcmp` возвращает ненулевое значение.
3. **`NaN`**: стандарт IEEE 754 определяет `NaN == NaN` как ложь, однако два одинаковых битовых представления `NaN` приводят к тому, что `memcmp` возвращает `0`.
4. **Поля-указатели и поля-ресурсы**: две строки `"abc"` по разным адресам не пройдут проверку `memcmp`, хотя их текст одинаков.

```mem
0x00 | tag   | 'A'      | 1 byte
0x01 | (pad) | ?? ?? ?? | 3 unspecified bytes
0x04 | id    | 42       | 4 bytes
```

Вместо этого напишите явную функцию равенства, которая по очереди сравнивает каждое логическое поле (используя `strcmp` для C-строк или глубокое сравнение для собственных буферов).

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

## Утечки информации через байты выравнивания

Байты выравнивания не только ломают `memcmp`; через них также утекают данные за границы доверия (trust boundaries). Когда структура со стека записывается в сыром виде в файл, канал (pipe), сокет или пространство пользователя (`fwrite(&msg, sizeof msg, 1, fp)`), вместе с ней уходят неинициализированные байты выравнивания, что может раскрыть прежнее содержимое стека, например ключи или указатели.

В C17 инициализация лишь части полей (`struct msg m = {1};`) или присваивание членов по одному не гарантируют обнуления байтов выравнивания. Даже после `memset` последующее присваивание структуры `m = other;` может снова оставить выравнивание с неуточнённым содержимым.

```c
// Common practice: clear first, then fill the members one by one:
struct msg m;
memset(&m, 0, sizeof m);
m.type = 1;
m.len = 16;

// C23 empty initializer also zero-initializes padding:
struct msg zeroed = {};
```

> [note] Но и это не даёт полной гарантии: стандарт гласит, что запись в любой член может оставить байты выравнивания с неуточнёнными значениями. На практике компиляторы их не трогают, но присваивание структуры целиком часто их затрагивает. Для сетевых протоколов и бинарных файлов поочерёдная сериализация полей в буфер `uint8_t` позволяет вообще избежать выравнивания.

## Компараторы линейного порядка для нескольких ключей

Стандартные `qsort` и `bsearch` в C требуют трёхсторонний компаратор (three-way comparator), возвращающий отрицательное число (`a < b`), ноль (`a == b`) или положительное число (`a > b`). Компаратор должен задавать **строгий слабый порядок** (strict weak ordering): `cmp(x, x) == 0`, `cmp(a, b)` имеет противоположный знак по сравнению с `cmp(b, a)`, а оба отношения `<` и `==` транзитивны.

Никогда не сравнивайте целые числа вычитанием (`return a->x - b->x;`): если `a->x` равно `INT_MIN`, а `b->x` равно `1`, знаковое вычитание переполняется, вызывая неопределённое поведение и возвращая неверный знак. Используйте `(a > b) - (a < b)`. Для нескольких ключей проверяйте их от высшего приоритета к низшему и возвращайте первый ненулевой результат.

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

> [ub] Если ключ имеет тип `float` или `double` и может содержать `NaN`, то `(a > b) - (a < b)` возвращает `0` при сравнении `NaN` с любым числом, что нарушает транзитивность эквивалентности и портит `qsort` или `std::sort`. Обрабатывайте `isnan` явно, если значения `NaN` могут встречаться.

## Хеширование полей и объединение хешей

Хеш-функция должна соблюдать один инвариант: если две структуры равны при сравнении, их хеши должны быть равны. Хеширование сырых байтов структуры (`hash_bytes(&k, sizeof k)`) нарушает этот инвариант по тем же причинам, по которым не работает `memcmp`: неинициализированное выравнивание, `-0.0` против `+0.0` и адреса указателей.

Хешируйте каждое логическое поле независимо, нормализуйте особые представления (`-0.0` к `+0.0`) и объединяйте хеши полей асимметричной функцией смешивания. Никогда не объединяйте хеши простым `h1 ^ h2`: XOR коммутативен (`hash(a, b) == hash(b, a)`) и взаимно уничтожает равные поля (`hash(x, x) == 0`).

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

## Сравнения по умолчанию в C++20

C++20 позволяет структуре подключить почленные сравнения без написания шаблонного кода. Объявление `operator==` по умолчанию синтезирует и `==`, и `!=`. Объявление `operator<=>` по умолчанию («космический корабль», spaceship operator) синтезирует `<=>`, `==`, `!=`, `<`, `<=`, `>` и `>=`.

Сравнения по умолчанию проверяют базовые классы и нестатические поля-данные в порядке объявления, полностью пропускают байты выравнивания и останавливаются на первом несовпадении. Когда `operator<=>` использует `auto`, компилятор выводит самую слабую категорию порядка среди всех членов:

| Категория (`<compare>`) | Значения | Смысл | Пример |
|---|---|---|---|
| `std::strong_ordering` | `less`, `equal`, `greater` | Равные значения неразличимы | `int`, `std::string` |
| `std::weak_ordering` | `less`, `equivalent`, `greater` | Эквивалентные значения могут отличаться внутренне | Строка без учёта регистра |
| `std::partial_ordering` | `less`, `equivalent`, `greater`, `unordered` | Некоторые пары нельзя упорядочить | `double` (из-за `NaN`) |

Категории преобразуются строго в одном направлении: `strong_ordering` -> `weak_ordering` -> `partial_ordering`. Если нужно пропустить кешированное поле или изменить порядок членов, напишите собственные `operator==` и `operator<=>` с помощью `std::tie`, который создаёт кортеж ссылок без копирования.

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

## Уникальные представления объектов и std::hash

В C++ признак типа `std::has_unique_object_representations_v<T>` (из `<type_traits>`) на этапе компиляции сообщает, является ли `T` тривиально копируемым и имеет ли каждое равное значение единственное побайтовое представление. Он равен `false`, если `T` имеет байты выравнивания, содержит `float` или `double` либо владеет ресурсами в куче; он равен `true` для плотно упакованных целых чисел. Только когда этот признак равен `true`, операции `memcmp` и хеширование сырых байтов корректны для `T`.

Стандартная библиотека C++ не генерирует `std::hash<T>` для пользовательских структур. Чтобы использовать структуру в качестве ключа в `std::unordered_set` или `std::unordered_map`, определите `operator==` и специализируйте `std::hash<T>` (или передайте пользовательский хешер), хешируя и объединяя поля.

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

| Операция | C17 / C23 | C++20 |
|---|---|---|
| Копирующее присваивание | Значения членов копируются; выравнивание не уточнено | Вызывает `operator=`; `memcpy` допустим только для тривиально копируемых типов |
| Проверка равенства `==` | Написать пополевую функцию | `bool operator==(const T &) const = default;` |
| Упорядочение | Написать трёхстороннюю функцию `cmp` для `qsort` | `auto operator<=>(const T &) const = default;` |
| Хеширование | Хешировать поля + асимметричный `hash_combine` | Специализировать `std::hash<T>` или передать пользовательский хешер |

## Что записать в конспект

- Почему `b = a` копирует члены-массивы фиксированного размера, оставляет байты выравнивания неуточнёнными и расходится с `memcpy` для не тривиально копируемых типов C++.
- Владеющие и заимствующие поля-указатели в C и их аналоги в C++ (`unique_ptr`, `string`/`vector` против `string_view`, `span`).
- Четыре причины, по которым `memcmp` не работает для проверки равенства структур (выравнивание, `-0.0`, `NaN`, указатели), и как через выравнивание утекают данные со стека через границы ввода-вывода.
- Безопасные многоключевые компараторы с использованием `(a > b) - (a < b)` вместо вычитания.
- Инвариант хеша (`eq => same hash`), почему XOR не подходит для объединения хешей, и шаблон `hash_combine`.
- Возможности C++20: `operator==`, `operator<=>`, три категории `<compare>`, `std::tie` и `std::has_unique_object_representations_v`.
