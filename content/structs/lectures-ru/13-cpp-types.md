# Структуры в C++: агрегаты, тривиальные типы и типы со стандартным размещением (standard-layout)

## struct и class

В C++ `struct` и `class` определяют один и тот же вид типа. Оба могут содержать методы, конструкторы, деструкторы, виртуальные функции, шаблоны и базовые классы. Единственное языковое отличие — доступ по умолчанию: `public` для `struct` (как для членов, так и для базовых классов) и `private` для `class`.

```cpp
struct S { int x; };          // x is public; struct D : S {} inherits publicly
class  C { int x; };          // x is private; class  D : C {} inherits privately
```

Пустой класс или структура в C++ имеет `sizeof == 1`, чтобы у двух разных объектов всегда были разные адреса.

> [c] В C нет ключевого слова `class`, функций-членов и наследования. В C `struct point` требует тег `struct`, если не использован `typedef`; в C++ `point` автоматически является именем типа. Стандарты C17 и C23 запрещают пустые структуры (GCC допускает их как расширение с `sizeof == 0`).

## Агрегаты и агрегатная инициализация

**Агрегат (aggregate)** в C++20 — это массив или тип класса, у которого:

- нет объявленных пользователем или унаследованных конструкторов (в C++20 даже `= default` или `= delete` лишают тип статуса агрегата),
- нет прямых нестатических членов-данных с доступом `private` или `protected`,
- нет виртуальных функций,
- нет виртуальных базовых классов, а также базовых классов с доступом `private` или `protected` (невиртуальные базовые классы с доступом `public` разрешены).

Агрегаты могут содержать `static`-члены, невиртуальные методы, инициализаторы членов по умолчанию (default member initializers) и невиртуальный деструктор. Их инициализируют почленно в фигурных скобках `{...}` или, начиная с C++20, в круглых скобках `(...)` (в которых не выполняется опускание скобок и проверка сужающих преобразований). **Опускание скобок (brace elision)** позволяет не писать внутренние фигурные скобки для вложенных подагрегатов и открытых (public) базовых классов.

В C++20 также добавлены **именованные инициализаторы (designated initializers)** (`.field = value`). Любой пропущенный член использует свой инициализатор по умолчанию, если он задан, или инициализируется значением по умолчанию (нулём для скалярных типов).

```cpp run
#include <iostream>
#include <type_traits>

struct Vec { int x = 1; int y = 2; };
struct Box { Vec min, max; };
struct NonAgg { int x = 1; NonAgg() = default; }; // user-declared ctor

int main() {
    Vec a{.y = 9};                 // x gets default member initializer 1
    Box b{10, 20, 30, 40};         // brace elision for nested aggregates
    std::cout << a.x << ' ' << a.y << '\n';        //> 1 9
    std::cout << b.max.x << ' ' << b.max.y << '\n'; //> 30 40
    std::cout << std::is_aggregate_v<Vec> << ' '
              << std::is_aggregate_v<NonAgg> << '\n'; //> 1 0
}
```

> [c] Именованные инициализаторы в C++20 строже, чем в C17/C23: поля должны идти в порядке объявления, нельзя смешивать именованные и позиционные аргументы, инициализаторы массивов (`{[0] = 1}`) запрещены, а вложенные инициализаторы (`.min.x = 1`) нужно записывать как `.min = {.x = 1}`. Стандарт C17 также запрещает пустые инициализаторы `{}`; в C23 добавлен `{}` для инициализации нулями.

Инициализаторы членов по умолчанию (`int x = 1;`) существуют только в C++. В C23 поддерживаются объекты `constexpr` и `{}`, однако значения по умолчанию по-прежнему задаются в месте инициализации, а не в определении структуры:

```c
// C23 (plain block: not compiled under -std=gnu17)
struct vec { int x, y; };
constexpr struct vec origin = {};
struct vec flipped = {.y = 5, .x = 2}; // out-of-order is valid in C17/C23
```

## Тривиальные, тривиально копируемые типы и типы со стандартным размещением

C++ разделяет C-подобное поведение на три независимых свойства (type traits) в `<type_traits>`:

| Свойство | Требования | Гарантии |
|---|---|---|
| `std::is_trivially_copyable_v<T>` | Нет нетривиальных операций копирования/перемещения; тривиальный неудалённый деструктор | Безопасно копировать байты с помощью `std::memcpy` или `std::bit_cast` |
| `std::is_trivial_v<T>` | Тривиальная копируемость плюс тривиальный конструктор по умолчанию | Конструирование по умолчанию ничего не делает (члены остаются с неопределённым значением, если объект не статический) |
| `std::is_standard_layout_v<T>` | Единый модификатор доступа у всех нестатических членов; нет виртуальных функций/баз; не более чем у одного класса в иерархии есть члены-данные; нет базы того же типа, что и первый член | C-совместимый порядок полей; работает `offsetof`; указатель взаимопреобразуем (pointer-interconvertible) с первым членом; общая начальная последовательность в объединениях (union) |

Свойство `std::is_pod` (тривиальный и со стандартным размещением) было объявлено устаревшим в C++20, поскольку обычно требуется только одна из трёх гарантий. Обратите внимание, что добавление инициализатора члена по умолчанию делает конструктор по умолчанию нетривиальным (`is_trivial_v` становится `false`), тогда как `is_trivially_copyable_v` и `is_standard_layout_v` остаются `true`.

```cpp run
#include <iostream>
#include <type_traits>

struct Plain { int a; double b; };
struct WithDmi { int a = 5; double b; };
struct SplitAccess { public: int a; private: int b = 0; };
struct Poly { virtual void f() {} };

template <class T>
void show(const char *name) {
    std::cout << name << ": "
              << std::is_trivial_v<T> << ' '
              << std::is_trivially_copyable_v<T> << ' '
              << std::is_standard_layout_v<T> << '\n';
}

int main() {
    show<Plain>("Plain");             //> Plain: 1 1 1
    show<WithDmi>("WithDmi");         //> WithDmi: 0 1 1
    show<SplitAccess>("SplitAccess"); //> SplitAccess: 0 1 0
    show<Poly>("Poly");               //> Poly: 0 0 0
}
```

## Оптимизация пустого базового класса (EBO) и `[[no_unique_address]]`

Поскольку пустой тип имеет `sizeof == 1`, его хранение в виде обычного члена тратит 1 байт плюс байты выравнивания (padding). **Оптимизация пустого базового класса (Empty base optimization, EBO)** позволяет компилятору отводить ноль байт под пустой базовый класс, если только по смещению 0 уже не находится другой подобъект того же пустого типа.

В C++20 для нестатических членов-данных добавлен атрибут `[[no_unique_address]]`. Он переносит EBO на композицию без наследования, работает даже тогда, когда пустой тип объявлен как `final`, а в GCC на x86-64 может также размещать последующие члены в хвостовом выравнивании (tail padding) непустого члена. Двум членам `[[no_unique_address]]` одного и того же пустого типа по-прежнему нужны разные адреса, поэтому вместе они занимают 2 байта.

```mem
0x00 | Tag t | 1 byte  | Member: 1 byte + 3 pad
0x04 | int x | 4 bytes | Member total: 8 bytes
0x00 | t / x | 4 bytes | NoUnique: t overlaps x, total 4 bytes
```

```cpp run
#include <iostream>
#include <type_traits>

struct Tag {};
struct Member { Tag t; int x; };
struct Ebo : Tag { int x; };
struct NoUnique { [[no_unique_address]] Tag t; int x; };
struct TwoTags { [[no_unique_address]] Tag a, b; };

int main() {
    std::cout << sizeof(Tag) << ' ' << std::is_empty_v<Tag> << '\n';  //> 1 1
    std::cout << sizeof(Member) << ' ' << sizeof(Ebo) << '\n';       //> 8 4
    std::cout << sizeof(NoUnique) << ' ' << sizeof(TwoTags) << '\n'; //> 4 2
}
```

## Размещение в памяти при наследовании и vptr

При одиночном невиртуальном наследовании в x86-64 Linux (Itanium C++ ABI) сначала располагается базовый подобъект, а за ним — члены производного класса. Если базовый класс не является POD (например, имеет закрытые поля или объявленный пользователем конструктор), ABI может упаковать члены производного класса в хвостовое выравнивание базового класса; если же базовый класс C-подобный, хвостовое выравнивание сохраняется, чтобы `memcpy` в `Base *` не перезаписал поля производного класса.

Когда у класса есть хотя бы одна функция `virtual`, GCC размещает 8-байтовый `vptr` (указывающий на таблицу виртуальных функций — vtable) по смещению 0. Если у `Base` нет виртуальных функций, а `Derived` вводит такую функцию, `Derived` помещает `vptr` по смещению 0 и сдвигает подобъект `Base` на смещение 8. При преобразовании `Derived *` к `Base *` указатель сдвигается на `+8`.

```mem
0x00 | vptr  | -> PolyNew vtable | 8 bytes added at offset 0
0x08 | int a | Base subobject    | shifted from 0x00 to 0x08
0x0c | int b | Derived member    | total 16 bytes
```

```cpp run
#include <iostream>

struct Base { int a; };
struct Derived : Base { int b; };
struct PolyBase { virtual void f() {} int a; };
struct PolyNew : Base { virtual void f() {} int b; };

int main() {
    Derived d{1, 2};
    auto off_b = reinterpret_cast<char *>(&d.b) - reinterpret_cast<char *>(&d);
    std::cout << sizeof(Derived) << ' ' << off_b << '\n';            //> 8 4
    std::cout << sizeof(PolyBase) << ' ' << sizeof(PolyNew) << '\n'; //> 16 16
    PolyNew p{};
    Base *bp = &p;
    std::cout << (reinterpret_cast<char *>(bp) - reinterpret_cast<char *>(&p)) << '\n'; //> 8
}
```

> [ub] Полиморфный класс не является ни типом со стандартным размещением, ни тривиально копируемым. Никогда не используйте `memcpy`, `memset` или `std::bit_cast` для объекта с `vptr`.

## Структурированные привязки (structured bindings)

`auto [a, b] = expr;` распаковывает три вида объектов: массивы, типы классов, все нестатические члены-данные которых открыты и находятся в одном классе (или в одном однозначном открытом базовом классе), а также пользовательские кортежеподобные (tuple-like) типы.

По умолчанию `auto [a, b] = s;` копирует `s` в скрытую переменную `e` и привязывает `a` и `b` к полям `e`. Добавление `&` или `const &` (`auto &[a, b] = s;`) привязывает `e` как ссылку на `s`, поэтому запись через `a` изменяет `s`. Для поддержки закрытых полей или вычисляемых значений нужно специализировать `std::tuple_size` и `std::tuple_element`, а также предоставить метод `get<I>` или свободную функцию, находимую через ADL (поиск, зависящий от аргументов).

```cpp run
#include <cstddef>
#include <iostream>
#include <tuple>
#include <type_traits>

struct Pair { int x, y; };

class Secret {
    int id_ = 7;
    double score_ = 9.5;
public:
    template <std::size_t I> auto get() const {
        if constexpr (I == 0) return id_;
        else return score_;
    }
};

namespace std {
template <> struct tuple_size<Secret> : integral_constant<size_t, 2> {};
template <> struct tuple_element<0, Secret> { using type = int; };
template <> struct tuple_element<1, Secret> { using type = double; };
}

int main() {
    Pair p{1, 2};
    auto [cx, cy] = p;   // copies p into a hidden object
    cx = 99;
    std::cout << p.x << ' ' << cx << '\n'; //> 1 99
    auto &[rx, ry] = p;  // binds to p itself
    rx = 42;
    std::cout << p.x << ' ' << rx << '\n'; //> 42 42
    Secret s;
    auto [id, sc] = s;
    std::cout << id << ' ' << sc << '\n';  //> 7 9.5
}
```

## `std::bit_cast` и структуры `constexpr`

В C++20 функция `std::bit_cast<To>(from)` из заголовка `<bit>` реинтерпретирует байты `from` как значение типа `To`. Оба типа должны быть тривиально копируемыми и иметь точно такой же `sizeof`. В отличие от `std::memcpy`, `std::bit_cast` возвращает значение и работает в контексте `constexpr`, пока не читаются неопределённые биты выравнивания или указатели.

Структура может вычисляться на этапе компиляции как литеральный тип (literal type) `constexpr`, если все её члены-данные являются литеральными типами, её деструктор тривиален или объявлен как `constexpr`, и она либо является агрегатом, либо имеет конструктор `constexpr`. Начиная с C++20, даже структуры `constexpr` с виртуальными функциями могут выполняться во время вычисления константных выражений.

> [ub] Чтение неактивного члена `union` для реинтерпретации битов разрешено в C17/C23, но в C++ это неопределённое поведение. В C++ всегда используйте `std::bit_cast` или `std::memcpy`.

```cpp run
#include <bit>
#include <cstdint>
#include <iostream>

struct Header { std::uint16_t tag, len; };

constexpr std::uint32_t pack_header(Header h) {
    return std::bit_cast<std::uint32_t>(h);
}

int main() {
    constexpr Header h{0x1234, 0xABCD};
    constexpr std::uint32_t raw = pack_header(h);
    // little-endian x86-64: tag in low 16 bits, len in high 16 bits
    std::cout << std::hex << raw << '\n'; //> abcd1234
}
```

## Типы с неявным временем жизни (implicit-lifetime types)

В C выделение сырой памяти через `malloc` и заполнение её с помощью `memcpy` сразу задаёт эффективный тип (effective type) структуры. В C++17 у сырых байтов не было объекта C++ до вызова размещающего (placement) `new`. В C++20 эта проблема решена для **типов с неявным временем жизни (implicit-lifetime types)**: скалярных типов, массивов, агрегатов без предоставленного пользователем деструктора и классов, у которых есть хотя бы один тривиальный подходящий (eligible) конструктор и тривиальный, неудалённый деструктор.

Такие операции, как `std::malloc`, `operator new`, `std::memcpy` и `std::memmove`, неявно создают объекты с неявным временем жизни в сырой памяти и начинают их время жизни. (`std::bit_cast` создаёт новое значение, а не объекты в существующей области памяти.) Для типов с предоставленным пользователем конструктором или виртуальными функциями размещающий `new` по-прежнему обязателен.

```cpp run
#include <cstdlib>
#include <cstring>
#include <iostream>

struct Packet { int id; double val; };

int main() {
    void *raw = std::malloc(sizeof(Packet));
    if (!raw) return 1;
    Packet src{7, 3.5};
    auto *p = static_cast<Packet *>(std::memcpy(raw, &src, sizeof(Packet)));
    std::cout << p->id << ' ' << p->val << '\n'; //> 7 3.5
    std::free(raw);
}
```

## CTAD для агрегатов и размещение `std::pair` / `std::tuple`

В C++20 **выведение аргументов шаблона класса (class template argument deduction, CTAD)** расширено на агрегаты. Вы можете сконструировать шаблонный агрегат из `{...}` без написания руководства по выведению (deduction guide), включая опускание скобок для вложенных массивов или подагрегатов.

Для библиотечных пар и кортежей:

- `std::pair<T1, T2>` хранит `first`, а затем `second` как прямые открытые члены. Применяются обычное выравнивание и заполнение, а EBO для членов не используется, поэтому на x86-64 `sizeof(std::pair<Empty, int>) == 8`.
- `std::tuple<Ts...>` имеет **неспецифицированное** размещение в памяти по стандарту. Не полагайтесь на порядок членов или `memcpy` при работе с разными компиляторами. В libstdc++ из GCC `std::tuple` хранит элементы через рекурсивное наследование в обратном порядке и использует EBO для пустых типов, поэтому `sizeof(std::tuple<Empty, int>) == 4`.

```cpp run
#include <iostream>
#include <tuple>
#include <utility>

template <class A, class B>
struct Box { A first; B second; };

struct Empty {};

int main() {
    Box b{42, 3.25}; // C++20 CTAD deduces Box<int, double>
    std::cout << b.first << ' ' << b.second << '\n'; //> 42 3.25
    std::cout << sizeof(std::pair<Empty, int>) << ' '
              << sizeof(std::tuple<Empty, int>) << '\n'; //> 8 4
}
```

## Что записать в конспект

- `struct` и `class`: отличается только доступ по умолчанию; пустые структуры в C++ имеют `sizeof == 1`, а в стандартах C17/C23 запрещены.
- Агрегаты C++20: нет объявленных пользователем конструкторов (даже `= default`), нет полей private/protected, нет виртуальных функций/баз; именованные инициализаторы должны идти в порядке объявления.
- Три свойства (`is_trivially_copyable`, `is_trivial`, `is_standard_layout`), что гарантирует каждое из них и почему инициализатор члена по умолчанию нарушает `is_trivial`, но не `is_trivially_copyable` и не `is_standard_layout`.
- EBO и `[[no_unique_address]]`, а также почему два члена `[[no_unique_address]]` одного и того же пустого типа занимают 2 байта.
- Где по смещению 0 располагается 8-байтовый `vptr` и как он сдвигает неполиморфный базовый класс.
- Структурированные привязки по значению и по ссылке, а также `tuple_size`, `tuple_element` и `get<I>`.
- `std::bit_cast`, структуры `constexpr` и типы с неявным временем жизни с `malloc` + `memcpy`.
- `std::pair` (прямые члены, без EBO) и `std::tuple` (неспецифицированное размещение, EBO в libstdc++).
