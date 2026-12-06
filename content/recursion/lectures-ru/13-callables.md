# Указатели на функции, лямбды и рекурсивные лямбды

## Указатели на функции

У функции есть адрес, и его можно хранить в указателе. Тип полностью описывает сигнатуру: `int (*)(int, int)` — это «указатель на функцию, принимающую два `int` и возвращающую `int`». Псевдоним типа делает запись читаемой.

```cpp run
#include <iostream>

int add(int a, int b) { return a + b; }
int mul(int a, int b) { return a * b; }

using BinOp = int (*)(int, int);

int fold(const int* a, int n, int init, BinOp op) {
    int acc = init;
    for (int i = 0; i < n; i++) acc = op(acc, a[i]);
    return acc;
}

int main() {
    int a[] = {1, 2, 3, 4, 5};
    std::cout << fold(a, 5, 0, add) << ' ' << fold(a, 5, 1, mul) << '\n'; //> 15 120
    BinOp table[] = {add, mul};
    std::cout << table[1](6, 7) << '\n'; //> 42
}
```

Имя функции автоматически превращается в указатель, поэтому `add` и `&add` здесь одно и то же. Указатели на функции не могут нести состояние: `fold` нельзя передать «сложение, но только чисел выше порога» без глобальной переменной.

## Передача компаратора

Стандартные алгоритмы принимают любой вызываемый объект: указатель на функцию, лямбду или объект с `operator()`. Самый частый случай — `std::sort` со своим порядком.

```cpp run
#include <algorithm>
#include <iostream>
#include <string>
#include <vector>

bool by_length(const std::string& a, const std::string& b) {
    return a.size() != b.size() ? a.size() < b.size() : a < b;
}

int main() {
    std::vector<std::string> w{"pear", "fig", "apple", "kiwi", "date"};
    std::sort(w.begin(), w.end(), by_length);
    for (auto& s : w) std::cout << s << ' ';
    std::cout << '\n'; //> fig date kiwi pear apple
}
```

Компаратор должен задавать **строгий слабый порядок** (strict weak ordering): `cmp(x, x)` ложно, и порядок транзитивен. Если использовать `<=` вместо `<`, это нарушается, и поведение `std::sort` становится неопределённым — на практике она может читать за границами.

## Лямбды и захват

Лямбда — безымянный функциональный объект, записанный прямо на месте. Список захвата `[...]` решает, какие локальные переменные она может использовать и как.

```cpp run
#include <algorithm>
#include <iostream>
#include <vector>

int main() {
    std::vector<int> v{7, 2, 9, 4, 1, 8};
    int limit = 5, seen = 0;
    auto big = [limit](int x) { return x > limit; };              // copy of limit
    auto count = [&seen](int) { seen++; };                         // reference to seen
    std::cout << std::count_if(v.begin(), v.end(), big) << '\n';  //> 3
    std::for_each(v.begin(), v.end(), count);
    std::cout << seen << '\n';                                     //> 6
    limit = 0;
    std::cout << std::count_if(v.begin(), v.end(), big) << '\n';  //> 3
}
```

Последняя строка всё равно печатает 3: `big` захватила `limit` по значению в момент создания, поэтому последующее изменение `limit` на неё не влияет. `[=]` захватывает всё используемое по значению, `[&]` — по ссылке. В длинном коде явные списки понятнее.

## Висячие захваты

Лямбда, захватившая по ссылке, не должна переживать переменные, на которые ссылается. Классическая ошибка — вернуть такую лямбду из функции:

```cpp run ub
#include <functional>
#include <iostream>

std::function<int()> make_counter() {
    int count = 0;
    return [&count] { return ++count; };   // count dies when make_counter returns
}

int main() {
    auto f = make_counter();
    std::cout << f() << '\n';              // reads a dead stack variable
}
```

ASan сообщает `stack-use-after-return` (в свежих версиях GCC эта проверка включена по умолчанию с `-fsanitize=address`). Исправление — захватывать по значению и сделать лямбду `mutable`, чтобы она владела своей копией: `[count]() mutable { return ++count; }`.

## std::function и его цена

`std::function<R(Args...)>` может хранить любой вызываемый объект с этой сигнатурой: указатели на функции, лямбды с любыми захватами, функциональные объекты. Эта гибкость называется **стиранием типа** (type erasure), и у неё есть цена:

- вызов через `std::function` — косвенный вызов, который компилятор обычно не может встроить;
- вызываемый объект больше внутреннего буфера (обычно 16 байт в libstdc++) хранится в куче.

```cpp run
#include <functional>
#include <iostream>

int main() {
    std::function<int(int)> f = [](int x) { return x * 2; };
    std::cout << f(21) << ' ' << sizeof(f) << '\n'; //> 42 32
    f = [](int x) { return x + 1; };
    std::cout << f(41) << '\n'; //> 42
    std::function<void()> empty;
    std::cout << static_cast<bool>(empty) << '\n'; //> 0
}
```

Вызов пустого `std::function` бросает `std::bad_function_call`. Используйте `std::function`, когда нужно **хранить** вызываемые объекты разных типов (таблица обработчиков, член-обратный вызов). Чтобы **передать** вызываемый объект в функцию, параметр шаблона быстрее:

```cpp
template <class F> void repeat(int n, F f) { for (int i = 0; i < n; i++) f(i); }
```

Здесь каждый тип лямбды порождает свою инстанциацию, и вызов `f(i)` встраивается.

## Рекурсивные лямбды

Внутри своего тела у лямбды нет имени, поэтому она не может вызвать себя напрямую. Есть два распространённых обхода.

**Сохранить её в `std::function` и захватить его по ссылке.** Это работает, но платит цену `std::function` на каждом рекурсивном вызове.

```cpp run
#include <functional>
#include <iostream>

int main() {
    std::function<long long(int)> fact = [&fact](int n) -> long long {
        return n <= 1 ? 1 : n * fact(n - 1);
    };
    std::cout << fact(20) << '\n'; //> 2432902008176640000
}
```

**Передать лямбду самой себе** как обобщённый параметр (C++14 и новее). Стирания типа нет, и компилятор может встраивать и оптимизировать как обычную функцию.

```cpp run
#include <iostream>
#include <vector>

int main() {
    std::vector<std::vector<int>> children{{1, 2}, {3}, {4, 5}, {}, {}, {6}, {}};
    int deepest = 0;
    auto dfs = [&](auto&& self, int v, int depth) -> void {
        deepest = std::max(deepest, depth);
        for (int u : children[v]) self(self, u, depth + 1);
    };
    dfs(dfs, 0, 0);
    std::cout << deepest << '\n'; //> 3
}
```

Явный тип результата `-> void` необходим: компилятор должен знать тип результата `self(...)`, пока он ещё его выводит. В C++23 появилось «выведение this» (deducing this, `[](this auto&& self, int v)`), которое избавляет от явной передачи `self`; при `-std=gnu++20` компилируется именно форма `self, self`.

## Функции высшего порядка

Функции, которые принимают или возвращают функции, позволяют записать шаблон один раз. Обёртка с мемоизацией превращает любую рекурсивную функцию одного целого аргумента в мемоизированную:

```cpp run
#include <iostream>
#include <unordered_map>

template <class F>
auto memoize(F f) {
    return [f, cache = std::unordered_map<long long, long long>{}](auto&& self, long long n) mutable -> long long {
        auto it = cache.find(n);
        if (it != cache.end()) return it->second;
        long long r = f(self, n);
        cache[n] = r;
        return r;
    };
}

int main() {
    auto fib = memoize([](auto&& self, long long n) -> long long {
        return n < 2 ? n : self(self, n - 1) + self(self, n - 2);
    });
    std::cout << fib(fib, 80) << '\n'; //> 23416728348467685
}
```

Внутренняя функция вызывает `self`, а это и есть обёртка, поэтому каждый рекурсивный вызов проходит через кэш. Ключевое слово `mutable` позволяет лямбде менять свой захваченный `cache`.

## Почему лямбды обычно быстрее указателей

| Вызываемый объект, переданный в шаблон | Встраивается? | Обычная цена вызова |
|---|---|---|
| Лямбда или функциональный объект | да, её тип известен | нулевая |
| Указатель на функцию | иногда, если значение — известная константа | косвенный вызов |
| `std::function` | редко | косвенный вызов, возможно объект в куче |

Поэтому `std::sort(v.begin(), v.end(), [](int a, int b) { return a > b; })` часто быстрее, чем `qsort` из C с функцией-компаратором: сравнение встраивается прямо в цикл сортировки.

## Что записать в конспект

- Тип указателя на функцию `R (*)(Args...)`, псевдоним через `using`; состояния нет.
- Компаратор должен быть строгим слабым порядком: `<`, никогда `<=`.
- Захват: `[x]` копирует при создании, `[&x]` ссылается; `[=]`, `[&]`; `mutable` — чтобы менять копии.
- Захват по ссылке не должен переживать переменную: возвращаемые лямбды захватывают по значению.
- `std::function`: стирание типа, косвенный вызов, возможное выделение в куче, бросает исключение, если пуст; применять для хранения, а для передачи — шаблоны.
- Рекурсивные лямбды: самозахват через `std::function` (медленно) или явно передаваемый `auto&& self` с явным типом результата.
- Обёртка с мемоизацией: вызываемый объект получает `self`, так что рекурсия идёт через кэш.
