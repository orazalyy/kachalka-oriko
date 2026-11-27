# Указатели на функции и на члены класса

## У функции тоже есть адрес

Машинный код функции находится в `.text`. Указатель на функцию хранит адрес точки входа и знает сигнатуру.

```c run
#include <stdio.h>
int add(int a, int b) { return a + b; }
int mul(int a, int b) { return a * b; }
int main(void) {
    int (*op)(int, int) = add;       // & is optional
    printf("%d\n", op(3, 4));        //> 7
    op = &mul;
    printf("%d\n", (*op)(3, 4));     //> 12
    printf("%d\n", (***op)(3, 4));   //> 12
}
```

Имя функции в выражении превращается в указатель точно так же, как массив превращается в указатель на свой элемент. Поэтому работают `add`, `&add` и даже `***add`: разыменование даёт функцию, которая снова превращается в указатель.

Скобки обязательны: `int *op(int, int)` объявляет функцию, возвращающую `int *`.

Чего делать нельзя: арифметику, `sizeof` от функции, преобразование к `void *` в стандартном C (POSIX это разрешает, иначе `dlsym` не работал бы; в C++ это поддерживается условно — conditionally supported).

> [ub] Вызов функции через указатель с несовместимой сигнатурой — это неопределённое поведение (UB). Приводить тип указателя туда и обратно можно, но вызывать функцию разрешается только через исходный тип.

## typedef и using

```c
typedef int (*binop)(int, int);     // pointer to a function
typedef int binop_f(int, int);      // function type; a pointer to it: binop_f *
```

```cpp
using binop = int (*)(int, int);
```

Без псевдонима (alias) объявление функции, возвращающей указатель на функцию, выглядит так: `int (*choose(char c))(int, int)`. С псевдонимом: `binop choose(char c)`.

## Таблицы переходов (jump tables)

```c run
#include <stdio.h>
typedef double (*fn)(double, double);
static double add(double a, double b) { return a + b; }
static double sub(double a, double b) { return a - b; }
static double mul(double a, double b) { return a * b; }
static const struct { char sym; fn f; } ops[] = {{'+', add}, {'-', sub}, {'*', mul}};
static fn lookup(char c) {
    for (size_t i = 0; i < sizeof ops / sizeof ops[0]; i++)
        if (ops[i].sym == c) return ops[i].f;
    return NULL;
}
int main(void) {
    const char *line = "+-*";
    for (const char *p = line; *p; ++p) printf("%.0f ", lookup(*p)(6, 2));
    printf("\n"); //> 8 4 12
}
```

Вместо `switch` получается таблица данных: новую операцию можно добавить, не меняя код. Так устроены интерпретаторы, конечные автоматы (state machines) и обработчики прерываний.

## Обратные вызовы (callbacks) и контекст

`qsort` принимает компаратор (функцию сравнения):

```c run
#include <stdio.h>
#include <stdlib.h>
int by_int(const void *a, const void *b) {
    int x = *(const int *)a, y = *(const int *)b;
    return (x > y) - (x < y);       // no overflow
}
int main(void) {
    int v[] = {5, -1, 3};
    qsort(v, 3, sizeof *v, by_int);
    printf("%d %d %d\n", v[0], v[1], v[2]); //> -1 3 5
}
```

`return x - y` переполняется на больших значениях, например для `INT_MIN` и 1.

Указатель на функцию не хранит никаких данных. Поэтому хороший API принимает пару: функцию и контекст типа `void *`.

```c run
#include <stdio.h>
void each(const int *a, size_t n, void (*f)(int, void *), void *ctx) {
    for (size_t i = 0; i < n; i++) f(a[i], ctx);
}
static void add_to(int x, void *ctx) { *(long *)ctx += x; }
int main(void) {
    int a[] = {1, 2, 3};
    long sum = 0;
    each(a, 3, add_to, &sum);
    printf("%ld\n", sum); //> 6
}
```

## Объекты в C: таблица методов

```c run
#include <stdio.h>
struct shape;
struct shape_ops { double (*area)(const struct shape *); const char *(*name)(void); };
struct shape { const struct shape_ops *ops; };
struct rect { struct shape base; double w, h; };
static double rect_area(const struct shape *s) {
    const struct rect *r = (const struct rect *)s;  // base is the first field
    return r->w * r->h;
}
static const char *rect_name(void) { return "rect"; }
static const struct shape_ops rect_ops = {rect_area, rect_name};
int main(void) {
    struct rect r = {{&rect_ops}, 3, 4};
    struct shape *s = &r.base;
    printf("%s %.0f\n", s->ops->name(), s->ops->area(s)); //> rect 12
}
```

Именно так компилятор C++ реализует виртуальные функции: объект хранит скрытый `vptr`, который указывает на `vtable` класса. Вызов `p->f()` — это два чтения из памяти и косвенный переход (indirect jump). `file_operations` в ядре Linux устроен так же.

## Лямбды и указатели на функции

Лямбда без захвата (capture) неявно преобразуется в указатель на функцию. Лямбда с захватом — нет: ей нужно где-то хранить данные.

```cpp run
#include <functional>
#include <iostream>
int apply(int (*f)(int), int x) { return f(x); }
int main() {
    std::cout << apply([](int x) { return x * x; }, 5) << '\n'; //> 25
    auto f = +[](int x) { return x + 1; };   // unary plus gives a pointer
    std::cout << f(1) << '\n';               //> 2
    int k = 10;
    std::function<int(int)> g = [k](int x) { return x + k; };
    std::cout << g(1) << '\n';               //> 11
}
```

| Способ | Данные | Встраивание (inlining) | Накладные расходы |
|---|---|---|---|
| указатель на функцию | нет | обычно нет | косвенный вызов |
| параметр шаблона | да | да | размер кода |
| `std::function` | да | нет | косвенный вызов, возможно куча |
| `std::function_ref` (C++26) | ссылка | нет | косвенный вызов |

Поэтому `std::sort` с лямбдой обычно быстрее, чем `qsort`: компаратор встраивается.

## Перегрузка и noexcept

Имя перегруженной функции само по себе неоднозначно и требует целевого типа: `static_cast<double (*)(double)>(std::sin)`. Начиная с C++17 `noexcept` является частью типа: `void (*)() noexcept` неявно преобразуется в `void (*)()`, но не наоборот.

## Указатель на член класса

`int T::*` — это не адрес, а указание, «какое именно поле внутри `T`». Обычно он реализуется как смещение (offset). Чтобы его применить, нужен объект.

```cpp run
#include <iostream>
#include <functional>
struct P { int x, y; int sum() const { return x + y; } };
int main() {
    P a{3, 4}; P *pa = &a;
    int P::*field = &P::y;
    std::cout << a.*field << ' ' << pa->*field << '\n';      //> 4 4
    int (P::*method)() const = &P::sum;
    std::cout << (a.*method)() << ' ' << (pa->*method)() << '\n'; //> 7 7
    std::cout << std::invoke(&P::sum, a) << '\n';            //> 7
    std::cout << sizeof field << ' ' << sizeof method << '\n';    //> 8 16
}
```

Указатель на метод в Itanium ABI занимает 16 байт: адрес или индекс в таблице виртуальных методов (vtable) плюс поправка (adjustment) для `this`. Скобки в `(a.*method)()` обязательны. Нулевой указатель на поле хранится как -1, потому что смещение 0 допустимо.

`&P::sum` для статического метода — это обычный указатель на функцию. Указатель на член класса преобразуется от базового класса к производному — в направлении, противоположном обычным указателям.

## Что записать в конспект

- Синтаксис, таблица чтения объявлений, typedef и using.
- Почему `f`, `&f`, `*f` дают одно и то же.
- Таблица операций вместо switch.
- Компаратор без переполнения; паттерн «функция + контекст».
- Таблица виртуальных методов (vtable) вручную на C и её связь с виртуальными функциями.
- Какие лямбды преобразуются в указатель и почему.
- `.*` и `->*`, размер указателя на метод.
