# Размеченные объединения и std::variant

## Типы-суммы и размеченные объединения

`struct` — это **тип-произведение** (product type): он хранит все свои поля одновременно, поэтому его размер не меньше суммы их размеров. **Тип-сумма** (sum type) хранит ровно одно значение, выбранное из фиксированного набора альтернатив, поэтому для полезных данных требуется лишь столько места, сколько занимает наибольшая альтернатива.

Обычный `union` хранит по одной альтернативе за раз, но не помнит, какая именно активна. Чтобы отслеживать это, объединяют **тег** (дискриминант, discriminant) `enum` и `union` внутри `struct`. Такой приём называется **размеченным объединением** (tagged union).

```mem
0x00 | kind      | VAL_DBL (1) | enum tag (4 bytes)
0x04 | [padding] | ?? ?? ?? ?? | 4 bytes to align union to 8
0x08 | as.d      | 3.5         | active 8-byte union member
```

На x86-64 Linux с GCC `enum` без фиксированного базового типа (underlying type) занимает 4 байта, а `union { int i; double d; }` имеет размер 8 и выравнивание 8, из-за чего весь `struct` занимает 16 байт.

> [c] Чтение неактивного члена `union` в C17/C23 переинтерпретирует его байты как другой тип; в размеченном объединении это всё равно логическая ошибка, если тег не соответствует этому члену.

> [cpp] Чтение неактивного члена `union` в C++20 является неопределённым поведением, а у `union` с нетривиальными членами (`std::string`, `std::vector`) специальные функции-члены удалены, если вы не напишете их сами.

## Поддержание инварианта

Размеченное объединение опирается на один **инвариант** (invariant): активный член объединения всегда соответствует тегу. Изменение одного без другого незаметно нарушает этот инвариант.

Обеспечивайте соблюдение инварианта, оборачивая создание и доступ в небольшие функции вместо того, чтобы менять поля напрямую по всей кодовой базе.

```c run
#include <stdio.h>
#include <stdlib.h>

enum val_kind { VAL_INT, VAL_DBL };
struct value {
    enum val_kind kind;
    union { int i; double d; } as;
};

struct value make_int(int x)    { return (struct value){VAL_INT, {.i = x}}; }
struct value make_dbl(double x) { return (struct value){VAL_DBL, {.d = x}}; }

int as_int(const struct value *v) {
    if (v->kind != VAL_INT) abort();
    return v->as.i;
}

int main(void) {
    struct value v = make_int(42);
    printf("%d %zu\n", as_int(&v), sizeof(v)); //> 42 16
}
```

Здесь `make_int` и `make_dbl` — единственные места, которые устанавливают `kind` и `as`, а `as_int` проверяет тег перед чтением `v->as.i`.

## Исчерпывающий switch и -Wswitch

Ветвление по тегу с помощью `switch` позволяет компилятору проверять, что обработана каждая альтернатива. В GCC и Clang предупреждение `-Wswitch` (включаемое флагом `-Wall`) срабатывает, когда в `switch` по `enum` пропущен перечислитель (enumerator) и отсутствует метка `default:`.

Добавление `default:` подавляет `-Wswitch`, поэтому добавленный позже новый перечислитель может остаться необработанным. Не добавляйте `default:`, а невозможный повреждённый тег обрабатывайте после `switch` с помощью `abort()` или `unreachable()`. Используйте `-Wswitch-enum`, если хотите получать предупреждения о пропущенных перечислителях даже при наличии `default:`.

В C17 размер `enum` определяется реализацией (4 байта на x86-64 GCC для обычных диапазонов). В C23 и C++ (начиная с C++11) можно зафиксировать меньший базовый тип (`uint8_t`), а также использовать стандартный `unreachable()` в C23 (`<stddef.h>`) и C++23 (`<utility>`).

```c
// C23: fixed underlying type and unreachable()
#include <stddef.h>
#include <stdint.h>

enum kind : uint8_t { K_INT, K_DBL };
struct compact { enum kind tag; union { int i; double d; }; };

int to_int(const struct compact *c) {
    switch (c->tag) {
    case K_INT: return c->i;
    case K_DBL: return (int)c->d;
    }
    unreachable();
}
```

## Деревья выражений и владение ресурсами

Размеченные объединения — стандартное представление для синтаксических деревьев, значений JSON и кадров протокола. Когда альтернатива владеет памятью в куче — например, `char *` или дочерними узлами — поверхностное копирование структуры создаёт двух владельцев, а перезапись структуры без очистки приводит к утечке памяти.

Каждое владеющее ресурсами размеченное объединение сопровождайте функцией `destroy`, которая делает ветвление по тегу и освобождает ресурсы только активной альтернативы.

```c run
#include <stdio.h>
#include <stdlib.h>

enum expr_kind { EXPR_NUM, EXPR_ADD };
struct expr {
    enum expr_kind kind;
    union {
        int num;
        struct { struct expr *lhs, *rhs; } add;
    } u;
};

struct expr *num(int x) {
    struct expr *e = malloc(sizeof(*e));
    *e = (struct expr){EXPR_NUM, {.num = x}};
    return e;
}
struct expr *add(struct expr *l, struct expr *r) {
    struct expr *e = malloc(sizeof(*e));
    *e = (struct expr){EXPR_ADD, {.add = {l, r}}};
    return e;
}
int eval(const struct expr *e) {
    switch (e->kind) {
    case EXPR_NUM: return e->u.num;
    case EXPR_ADD: return eval(e->u.add.lhs) + eval(e->u.add.rhs);
    }
    abort();
}
void expr_free(struct expr *e) {
    if (!e) return;
    switch (e->kind) {
    case EXPR_NUM: break;
    case EXPR_ADD: expr_free(e->u.add.lhs); expr_free(e->u.add.rhs); break;
    }
    free(e);
}
int main(void) {
    struct expr *t = add(num(2), add(num(3), num(4)));
    printf("%d\n", eval(t)); //> 9
    expr_free(t);
}
```

Обратите внимание, что у `eval` и `expr_free` нет ветки `default:`. Добавление `EXPR_MUL` позже вызовет немедленное предупреждение компилятора в каждом месте, которое проверяет `expr_kind`.

## std::variant в C++

В C++ управление нетривиальными типами внутри сырого `union` требует размещающего `new` (placement new), явных вызовов деструкторов и аккуратной обработки исключений. Начиная с C++17, `<variant>` предоставляет `std::variant<Ts...>`: размещённое на стеке типобезопасное размеченное объединение, которое отслеживает активный индекс и автоматически вызывает конструкторы и деструкторы.

- Конструирование по умолчанию инициализирует **первую** альтернативу в `Ts...`.
- `v.index()` возвращает индекс активного типа с отсчётом от 0 типа `std::size_t`.
- `std::holds_alternative<T>(v)` проверяет, активен ли сейчас тип `T`.
- `std::get<T>(v)` (или `std::get<I>(v)`) возвращает ссылку или выбрасывает `std::bad_variant_access`.
- `std::get_if<T>(&v)` принимает указатель и возвращает `T *` или `nullptr` без выбрасывания исключений.

```cpp run
#include <iostream>
#include <string>
#include <variant>

int main() {
    std::variant<int, std::string> v = "hi";
    std::cout << v.index() << ' ' << std::holds_alternative<std::string>(v) << '\n'; //> 1 1
    if (auto *p = std::get_if<std::string>(&v)) {
        std::cout << *p << '\n'; //> hi
    }
    try {
        std::cout << std::get<int>(v) << '\n';
    } catch (const std::bad_variant_access &) {
        std::cout << "wrong type\n"; //> wrong type
    }
}
```

> [note] Доступ по типу (`get<T>`, `holds_alternative<T>`) не скомпилируется, если `T` встречается в списке шаблонных аргументов более одного раза. Когда нужны повторяющиеся типы, используйте доступ по индексу (`std::in_place_index<I>`, `std::get<I>`).

> [cpp] В реализациях до C++20 (до того как сужающие преобразования указателя в `bool` были исключены при инициализации `std::variant`) выражение `std::variant<bool, std::string> v = "hi";` преобразовывало `"hi"` в `bool`, а не в `std::string`. Современные библиотеки C++20 выбирают `std::string`, хотя явное конструирование через `std::in_place_type<std::string>` или `"hi"s` остаётся понятнее, когда подойти могут несколько альтернатив.

## std::visit и перегруженные лямбда-выражения

Цепочка проверок `if (std::holds_alternative<...>...)` не даёт проверки полноты на этапе компиляции. `std::visit(visitor, v)` вызывает `visitor` с активной альтернативой и требует, чтобы `visitor` можно было вызвать для **каждой** альтернативы в `v`. Если вы добавите тип в `std::variant` и забудете его обработать, код не скомпилируется.

Объедините несколько лямбда-выражений в одного посетителя (visitor) с помощью паттерна `overloaded`: унаследуйте `operator()` от каждой лямбды и внесите их в область видимости через `using Ts::operator()...;`.

```cpp run
#include <iostream>
#include <string>
#include <variant>

template<class... Ts> struct overloaded : Ts... { using Ts::operator()...; };
template<class... Ts> overloaded(Ts...) -> overloaded<Ts...>;

int main() {
    auto show = overloaded{
        [](int x)                { std::cout << "int:" << x << '\n'; },
        [](double x)             { std::cout << "dbl:" << x << '\n'; },
        [](const std::string &s) { std::cout << "str:" << s << '\n'; }
    };
    std::variant<int, double, std::string> v = 2.5;
    std::visit(show, v); //> dbl:2.5
    v = "ok";
    std::visit(show, v); //> str:ok
}
```

`std::visit` также принимает несколько вариантов (`std::visit(fn, v1, v2)`), выполняя диспетчеризацию по паре активных типов. Это полезно для бинарных операций или таблиц состояний и событий, хотя число сгенерированных инстанцирований равно произведению количеств их альтернатив.

## std::monostate и valueless_by_exception

Если первую альтернативу `std::variant` нельзя сконструировать по умолчанию, сам вариант нельзя сконструировать по умолчанию. Поставьте на первое место `std::monostate` (пустой единичный тип из `<variant>`), чтобы представить «пустое» начальное состояние.

В отличие от контейнера на куче, у `std::variant` нет резервного буфера. Реализации стандартной библиотеки могут избежать предварительного уничтожения старого значения, если новый тип имеет конструктор перемещения без исключений (nothrow-move-constructible) — сначала конструируется временный объект, а затем перемещается на место. Однако когда `emplace` или присваивание со сменой типа конструирует тип, который нельзя переместить на место без исключений — например, неперемещаемый тип или тип, чей конструктор перемещения может бросить исключение — старое значение приходится уничтожить заранее. Если затем конструирование нового значения выбрасывает исключение, старое значение уже потеряно, а новое так и не создано. Вариант остаётся **без значения** (valueless): `v.valueless_by_exception()` возвращает `true`, а `v.index()` равен `std::variant_npos`.

```cpp run
#include <iostream>
#include <stdexcept>
#include <variant>

struct Boom {
    explicit Boom(int) { throw std::runtime_error("fail"); }
    Boom(Boom &&) = delete;
};

int main() {
    std::variant<std::monostate, Boom> v;
    std::cout << std::holds_alternative<std::monostate>(v) << '\n'; //> 1
    try {
        v.emplace<Boom>(1);
    } catch (const std::runtime_error &) {}
    std::cout << v.valueless_by_exception() << ' '
              << (v.index() == std::variant_npos) << '\n'; //> 1 1
}
```

> [note] Вызов `std::get` или `std::visit` для варианта без значения выбрасывает `std::bad_variant_access`. При восстановлении после конструктора, выбросившего исключение, всегда присваивайте или создавайте через `emplace` допустимую альтернативу.

## std::optional и std::expected

Два стандартных словарных типа специализируют идею размеченного объединения для частых случаев:

- `std::optional<T>` (`<optional>`, C++17): хранит либо `T`, либо `std::nullopt`. В отличие от `std::variant<std::monostate, T>`, он никогда не переходит в состояние без значения из-за исключения и предоставляет `has_value()`, `value()` (выбрасывает `std::bad_optional_access`) и `value_or(fallback)`.
- `std::expected<T, E>` (`<expected>`, C++23): хранит либо значение `T`, либо ошибку `E` (конструируемую через `std::unexpected(e)`). Он работает даже тогда, когда `T` и `E` — один и тот же тип, и поддерживает монадическую цепочку вызовов (monadic chaining: `and_then`, `transform`, `or_else`).

```cpp run
#include <iostream>
#include <optional>
#include <string>

std::optional<int> parse_pos(const std::string &s) {
    if (s.empty() || s[0] < '0' || s[0] > '9') return std::nullopt;
    return std::stoi(s);
}

int main() {
    auto a = parse_pos("42");
    auto b = parse_pos("abc");
    std::cout << a.value_or(-1) << ' ' << b.value_or(-1) << '\n'; //> 42 -1
    if (a) std::cout << *a << '\n'; //> 42
}
```

> [ub] Разыменование пустого `std::optional` с помощью `*opt` или `opt->` является неопределённым поведением; проверяйте `if (opt)` или используйте `value()` / `value_or()`.

Вместе с `-std=gnu++23` тип `std::expected` аккуратно заменяет сигнальные коды ошибок и выходные параметры:

```cpp
// C++23 (<expected>)
#include <expected>
#include <string>

enum class parse_err { empty, non_digit };

std::expected<int, parse_err> parse_id(const std::string &s) {
    if (s.empty()) return std::unexpected(parse_err::empty);
    if (s[0] < '0' || s[0] > '9') return std::unexpected(parse_err::non_digit);
    return std::stoi(s);
}
```

## Рекурсивные варианты в C++

Точно так же, как `struct` в C не может содержать сам себя по значению, `std::variant` не может напрямую хранить неполный тип (incomplete type).

```cpp bad
#include <variant>
struct Expr {
    std::variant<int, Expr> node; // error: Expr is incomplete here
};
```

Разорвите цикл размеров с помощью косвенности: предварительно объявите `Expr`, храните `std::unique_ptr<Expr>` (чей размер всегда равен одному указателю) внутри структуры ветви, а затем определите `Expr`.

```cpp run
#include <iostream>
#include <memory>
#include <variant>

struct Expr;
struct Add { std::unique_ptr<Expr> lhs, rhs; };
struct Expr { std::variant<int, Add> node; };

template<class... Ts> struct overloaded : Ts... { using Ts::operator()...; };
template<class... Ts> overloaded(Ts...) -> overloaded<Ts...>;

int eval(const Expr &e) {
    return std::visit(overloaded{
        [](int x)        { return x; },
        [](const Add &a) { return eval(*a.lhs) + eval(*a.rhs); }
    }, e.node);
}

int main() {
    auto num = [](int x) { return std::make_unique<Expr>(Expr{x}); };
    Expr tree{Add{num(2), std::make_unique<Expr>(Expr{Add{num(3), num(4)}})}};
    std::cout << eval(tree) << '\n'; //> 9
}
```

Поскольку `Add` владеет `std::unique_ptr<Expr>`, тип `Expr` является только перемещаемым (move-only), если вы не напишете конструктор глубокого копирования или не перейдёте на `std::shared_ptr`.

## Затраты, размещение в памяти и компромиссы проектирования

На x86-64 Linux с GCC (libstdc++) `std::variant` размещает свой индекс **после** хранилища объединения и использует наименьшее беззнаковое целое, вмещающее число альтернатив (`uint8_t` до 254 альтернатив). `std::optional<int>` хранит 4-байтовый `int`, 1-байтовый флаг и 3 байта хвостового заполнения (tail padding) — итого 8 байт.

```mem
0x00 | storage   | 8 bytes     | std::variant<int, double> payload
0x08 | _M_index  | 0 or 1      | 1-byte active index (libstdc++)
0x09 | [padding] | 7 bytes     | tail padding to align to 8 -> 16 bytes
```

| Механизм | Размер (x86-64 GCC) | Стоимость диспетчеризации | Расширяемость |
|---|---|---|---|
| `enum` + `union` в C | `sizeof(tag) + pad + max(alts)` | Таблица переходов (jump table) `switch`, легко встраивается | Закрытый набор типов; легко добавлять операции |
| `std::variant` | Индекс `max(alts) + 1` байт + заполнение | Статическая таблица указателей на функции в `std::visit` | Закрытый набор типов; типобезопасно |
| `std::optional<T>` | `sizeof(T) + 1` байт + заполнение | Прямое ветвление по флагу `bool` | Один `T` или пусто |
| Базовый класс с виртуальными функциями + `unique_ptr` | Указатель 8 байт + выделение в куче + vptr | Косвенный вызов через таблицу виртуальных методов (vtable) + промах кэша (cache miss) | Открытый набор типов; сложно добавлять операции |

Размеченные объединения и `std::variant` подходят для **закрытого** набора типов с частым добавлением новых операций (компиляторы, проходы по AST, сообщения). Базовый класс с виртуальными функциями подходит для **открытого** набора типов, когда вызывающий код не знает все подклассы заранее.

## Что записать в конспект

- Зачем обычному `union` нужен тег `enum` и как функции создания и доступа защищают инвариант.
- Почему C и C++ по-разному относятся к чтению неактивного члена `union`.
- Как `-Wswitch` отлавливает пропущенные ветки перечисления только при отсутствии `default:`, в отличие от `-Wswitch-enum`.
- Почему размеченному объединению, владеющему ресурсами в куче, нужна функция `destroy` с ветвлением по тегу.
- Основы `std::variant`: конструирование по умолчанию альтернативы 0, `holds_alternative`, `get` против `get_if`, а также `std::visit` с `overloaded`.
- Какую задачу решает `std::monostate` и как возникает `valueless_by_exception`.
- Когда выбирать `std::optional`, `std::expected` (C++23), `std::variant` или базовый класс с виртуальными функциями и почему рекурсивным вариантам требуется `std::unique_ptr`.
