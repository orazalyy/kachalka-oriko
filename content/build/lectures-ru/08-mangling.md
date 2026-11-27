# Искажение имён (name mangling) и взаимодействие C и C++

Компоновщик знает только плоские имена (flat names). В языке C функция `score` сопоставляется с символом `score`. В C++ так нельзя: `f(int)` и `f(long)` — это разные функции, как и `gym::score` и `game::score`. Поэтому компиляторы C++ **искажают** имена, кодируя в символе области видимости и типы параметров. Совмещение C и C++ в основном сводится к управлению этим механизмом.

## Схема Itanium

GCC и Clang в Linux и macOS используют схему искажения имён из **Itanium C++ ABI**. Каждое искажённое имя начинается с `_Z`:

```sh
$ nm mg.o | c++filt         # or nm -C
_Z1fi                     f(int)
_Z1fl                     f(long)
_Z1fj                     f(unsigned int)
_Z1sm                     s(unsigned long)
_Z1gPiRKiPPc              g(int*, int const&, char**)
_ZN3gym5scoreEid          gym::score(int, double)
_ZN3gym3Set3addEPKc       gym::Set::add(char const*)
_ZNK3gym3Set4sizeEv       gym::Set::size() const
_ZN3gym7counterE          gym::counter
_Z5twiceIiET_S0_          int twice<int>(int)
var                       var
plain                     plain
```

Составные части:

| Часть | Значение |
|---|---|
| `_Z` | искажённое имя |
| `1f`, `3gym` | исходное имя с длиной в начале |
| `N ... E` | вложенное имя: `N3gym5scoreE` — это `gym::score` |
| `K` после `N` | функция-член с квалификатором `const` |
| `v i l j m c d b` | `void`, `int`, `long`, `unsigned int`, `unsigned long`, `char`, `double`, `bool` |
| `P`, `R`, `K` перед типом | указатель, lvalue-ссылка, `const` |
| `I ... E` | аргументы шаблона |
| `S_`, `S0_`, ... | подстановки (substitutions): обратные ссылки на предыдущие компоненты |

Возвращаемый тип **не** входит в искажённое имя обычной функции, поэтому перегружать функции только по возвращаемому типу нельзя. Он кодируется при инстанцировании шаблонов функций (`T_` выше). Глобальные переменные вне пространств имён (`var`) не искажаются вообще.

`std::size_t` отображается как `m` (`unsigned long`): при искажении используется реальный тип, а не псевдоним (typedef). На платформе, где `size_t` — это `unsigned int`, тот же исходный код даёт другой символ; это одна из причин, по которой библиотеки C++ несовместимы на бинарном уровне (binary-compatible) между платформами.

> [note] MSVC использует совершенно другую схему (`?score@gym@@YAHHN@Z`). Объектные файлы от MSVC и GCC нельзя скомпоновать вместе, даже под один и тот же процессор.

## c++filt и деманглинг в коде

```sh
$ c++filt _ZN3gym5scoreEid
gym::score(int, double)
$ nm -C app.o
$ objdump -d -C app.o
```

Программы тоже умеют выполнять обратное преобразование (деманглинг, demangling) — именно так системы отчётов о сбоях выводят читаемые трассировки стека:

```cpp run
#include <cxxabi.h>
#include <cstdlib>
#include <iostream>
#include <typeinfo>
#include <vector>

int main() {
    int status = 0;
    char *name = abi::__cxa_demangle("_ZN3gym5scoreEid", nullptr, nullptr, &status);
    std::cout << name << '\n';                       //> gym::score(int, double)
    std::free(name);
    std::cout << typeid(std::vector<int>).name() << '\n';  //> St6vectorIiSaIiEE
}
```

`typeid(T).name()` в GCC возвращает искажённое имя типа (без `_Z`): `St` даёт `std::`, а `SaIiE` — `std::allocator<int>`.

## extern "C"

`extern "C"` указывает компилятору C++ задать функции **языковое связывание C (C language linkage)**: неискажённое имя и соглашение о вызовах (calling convention) языка C. Именно так код на C++ вызывает библиотеки на C и предоставляет функции для C, модуля `ctypes` в Python, Rust или `dlsym`.

```cpp
extern "C" int plain(int x);          // one declaration
extern "C" {                          // a block
    int  c_open(const char *path);
    void c_close(int fd);
}
```

Из «отсутствия искажения» вытекают следующие ограничения:

- Две функции `extern "C"` с одинаковым именем, но разными параметрами не могут сосуществовать: перегрузка невозможна.
- Пространства имён не влияют на имя символа: `namespace a { extern "C" void f(); }` и `namespace b { extern "C" void f(); }` объявляют одну и ту же функцию.
- Функции-члены не могут быть объявлены как `extern "C"`. Вместо них используйте свободную функцию, принимающую указатель на объект.

## Заголовочные файлы для обоих языков

Стандартный шаблон заголовочного файла библиотеки C, который можно подключать из кода на C++:

```c
// gymlib.h
#ifndef GYMLIB_H
#define GYMLIB_H

#ifdef __cplusplus
extern "C" {
#endif

struct gym_session;                                   // opaque type
struct gym_session *gym_open(const char *name);
int  gym_add(struct gym_session *s, int kg);
void gym_close(struct gym_session *s);

#ifdef __cplusplus
}
#endif

#endif
```

Компилятор C никогда не видит строки с `extern "C"`, так как макрос `__cplusplus` в нём не определён. Компилятор C++ их видит, поэтому поиск `gym_open` происходит по имени `gym_open`, а не `_Z8gym_openPKc`.

Если забыть это сделать, возникает классическая ошибка компоновки между языками:

```sh
$ g++ main.cpp gymlib.o
undefined reference to `gym_open(char const*)'
$ nm gymlib.o | grep gym_open
0000000000000000 T gym_open
$ nm -u main.o | grep gym
                 U _Z8gym_openPKc
```

Сторона C++ ожидает искажённое имя, а сторона C определяет обычное. Всякий раз, когда в сообщении об ошибке неразрешённой ссылки (undefined reference) указан список параметров, вызывающий код был скомпилирован как C++; если у определения в выводе `nm -C` нет списка параметров, оно было скомпилировано как C.

## Экспорт кода C++ в C

В C нельзя вызывать функции-члены, принимать ссылки или перехватывать исключения. Библиотека на C++ предоставляет C-интерфейс через обёртки:

```cpp
// counter.cpp, compiled with g++
#include <new>
#include <vector>

struct counter { std::vector<int> values; };   // the C side sees only a pointer

extern "C" {
counter *counter_new() noexcept {
    return new (std::nothrow) counter{};
}
int counter_push(counter *c, int v) noexcept {
    try { c->values.push_back(v); return 0; }
    catch (...) { return -1; }                  // never let an exception reach C
}
void counter_free(counter *c) noexcept { delete c; }
}
```

Правила:

- Через границу проходят только типы C: целые числа, указатели, простые структуры, непрозрачные указатели (opaque pointers) на неполные типы.
- **Исключения не должны попадать в код на C.** У кадров стека в C нет информации о раскрутке (unwind information), если код не собран с флагом `-fexceptions`; раскрутка исключения через них приводит к вызову `std::terminate` или к ещё более тяжёлым последствиям. Перехватывайте все исключения на границе и возвращайте код ошибки. Пометка функций спецификатором `noexcept` превращает пропущенный случай в предсказуемый вызов `terminate`.
- Память, выделенная средствами C++ (`new`), должна освобождаться средствами C++ (`counter_free`), и никогда — функцией `free` из C.
- При итоговой компоновке необходимо подключить среду выполнения (runtime) C++: используйте для компоновки `g++` или добавьте `-lstdc++`.

## Функции обратного вызова через границу языков

Библиотеке на C, принимающей указатель на функцию (`qsort`, `pthread_create`, `atexit`), формально требуется функция с языковым связыванием C. На практике GCC и Clang используют для обоих языков одинаковое соглашение о вызовах, поэтому передача обычной функции C++ или лямбды без захвата (captureless lambda) работает. Статические функции-члены тоже подходят. Лямбда **с захватом** вообще не является указателем на функцию; передавайте состояние через аргумент `void *`, который предусмотрен в хорошо спроектированных API на C:

```cpp run
#include <cstdio>
#include <cstdlib>

struct ctx { int calls; };

extern "C" int by_value(const void *a, const void *b) {
    int x = *static_cast<const int *>(a), y = *static_cast<const int *>(b);
    return (x > y) - (x < y);
}

int main() {
    int v[] = {5, 2, 9, 1};
    std::qsort(v, 4, sizeof v[0], by_value);
    std::printf("%d %d %d %d\n", v[0], v[1], v[2], v[3]); //> 1 2 5 9

    ctx c{0};
    auto visit = [](void *p, int x) { static_cast<ctx *>(p)->calls += x; };
    void (*fp)(void *, int) = visit;          // captureless lambda converts to a pointer
    fp(&c, 3); fp(&c, 4);
    std::printf("%d\n", c.calls);             //> 7
}
```

## Связывание переменных и функция main

- `extern "C" int counter;` также задаёт переменной связывание C, позволяя C и C++ совместно использовать глобальные переменные.
- `main` никогда не искажается, её нельзя объявлять с `extern "C"` или перегружать.
- Функции `inline` и шаблоны C++ вообще нельзя вызывать из C; предоставьте для C не-inline обёртку.

## Что записать в конспект

- Зачем C++ искажает имена и что компоновщик сравнивает только строки.
- Как читать `_ZN3gym5scoreEid`: `_Z`, `N ... E`, имена с префиксом длины, коды типов, `K` для константных функций-членов.
- Возвращаемые типы обычных функций не кодируются в имени; псевдонимы typedef заменяются реальными типами.
- `c++filt`, `nm -C`, `abi::__cxa_demangle`, `typeid(...).name()`.
- `extern "C"`: нет перегрузки, пространства имён игнорируются, нет функций-членов.
- Шаблон заголовочного файла `#ifdef __cplusplus extern "C" {` и ошибка, возникающая без него.
- Экспорт C++ в C: непрозрачные указатели, перехват всех исключений, парное выделение и освобождение памяти, компоновка с `g++`.
- Обратные вызовы (callbacks): лямбды без захвата преобразуются в указатели на функции; состояние передаётся через `void *`.
