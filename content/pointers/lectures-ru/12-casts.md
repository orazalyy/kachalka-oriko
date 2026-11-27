# void*, приведения типов, strict aliasing

## void *

`void *` — это адрес без типа. Его нельзя разыменовать, и стандарт не определяет для него адресную арифметику. Любой указатель на объект преобразуется в `void *` и обратно без потерь. Указатели на функции сюда не входят.

```c run
#include <stdio.h>
#include <string.h>
void swap_any(void *a, void *b, size_t n) {
    unsigned char *x = a, *y = b;       // no cast needed in C
    while (n--) { unsigned char t = *x; *x++ = *y; *y++ = t; }
}
int main(void) {
    double p = 1.5, q = 2.5;
    swap_any(&p, &q, sizeof p);
    printf("%.1f %.1f\n", p, q); //> 2.5 1.5
}
```

Обобщённый код в C строится так: `void *` + размер элемента + функции. Элемент с номером `i` находится по адресу `(char *)base + i * size`.

## Приведения типов в C++

| Приведение | Для чего | Проверка |
|---|---|---|
| `static_cast` | `void *` → `T *`, вниз по иерархии без проверки, числа | на этапе компиляции |
| `dynamic_cast` | вниз и поперёк полиморфной иерархии | во время выполнения, `nullptr` при неудаче |
| `const_cast` | снять или добавить `const`/`volatile` | — |
| `reinterpret_cast` | несвязанные указатели, указатель ↔ целое число | почти никакой |
| `(T)x` | первое подходящее из перечисленных выше | скрывает намерение |

```cpp run
#include <iostream>
struct A { virtual ~A() = default; };
struct B : A { int v = 7; };
struct C : A {};
int main() {
    A *a = new B;
    if (B *b = dynamic_cast<B *>(a)) std::cout << b->v << '\n'; //> 7
    std::cout << (dynamic_cast<C *>(a) == nullptr) << '\n';     //> 1
    delete a;
}
```

При множественном наследовании `static_cast` **меняет адрес**: второй базовый класс находится не в начале объекта. `reinterpret_cast` не корректирует адрес и даёт неверный указатель.

```cpp run
#include <iostream>
struct X { int x = 1; }; struct Y { int y = 2; };
struct Z : X, Y {};
int main() {
    Z z;
    Y *y = &z;                                      // shifted by 4 bytes
    std::cout << (reinterpret_cast<char *>(y) - reinterpret_cast<char *>(&z)) << '\n'; //> 4
    std::cout << (static_cast<Z *>(y) == &z) << '\n'; //> 1
    std::cout << y->y << '\n';                        //> 2
}
```

## Строгий алиасинг (strict aliasing)

Правило: к объекту можно обращаться только через выражение **совместимого типа**. Компилятор предполагает, что `int *` и `float *` не указывают на одно и то же место, и переупорядочивает обращения.

Обращение разрешено через:

- тот же тип с любыми `const`/`volatile`;
- знаковую или беззнаковую версию того же типа (`int` и `unsigned`);
- структуру или объединение, содержащее такой тип;
- `char`, `unsigned char`, а в C++ также `std::byte` (`signed char` только в C);
- в C++ — базовый класс объекта.

> [ub] `float f = 1.0f; int i = *(int *)&f;` — это неопределённое поведение, даже если размеры совпадают и всё «работает».

Корректные способы посмотреть на биты:

```cpp run
#include <bit>
#include <cstdint>
#include <cstring>
#include <iostream>
int main() {
    float f = 1.0f;
    std::uint32_t a;
    std::memcpy(&a, &f, sizeof a);            // C and C++, compiles to a single instruction
    auto b = std::bit_cast<std::uint32_t>(f); // C++20
    std::cout << std::hex << a << ' ' << (a == b) << '\n'; //> 3f800000 1
}
```

В C реинтерпретация через `union` разрешена; в C++ чтение неактивного члена — это неопределённое поведение.

Исключение для `char *` одностороннее: смотреть на `int` через `char *` можно; смотреть на массив `char` через `int *` нельзя.

`-fno-strict-aliasing` отключает это правило в GCC и Clang; так собирается ядро Linux.

## Почему получаются разные результаты

```c
int f(int *i, float *f) {
    *i = 1;
    *f = 0.0f;
    return *i;    // the compiler may return 1 without reading memory
}
```

Если передать один и тот же адрес с приведением типа, при `-O0` получится 0, а при `-O2` — 1. Оба результата «правильные»: в программе есть неопределённое поведение.

## Выравнивание при приведении типов

```c run ub
#include <stdio.h>
#include <stdint.h>
int main(void) {
    unsigned char buf[8] = {0, 1, 0, 0, 0, 0, 0, 0};
    uint32_t *p = (uint32_t *)(buf + 1);  // the address may not be a multiple of 4
    uint32_t *q = (uint32_t *)(buf + 2);  // one of the two certainly is not
    printf("%u\n", *p + *q);
}
```

Двоичные данные (файлы, сеть) разбирают с помощью `memcpy` или сборкой из байтов. Сборка из байтов также не зависит от порядка байтов (endianness) машины:

```c run
#include <stdio.h>
#include <stdint.h>
uint32_t read_le32(const unsigned char *p) {
    return (uint32_t)p[0] | (uint32_t)p[1] << 8 | (uint32_t)p[2] << 16 | (uint32_t)p[3] << 24;
}
int main(void) {
    unsigned char b[] = {0xff, 0x78, 0x56, 0x34, 0x12};
    printf("%x\n", read_le32(b + 1)); //> 12345678
}
```

Приведение `(uint32_t)p[3]` необходимо: иначе `unsigned char` продвигается (integer promotion) до `int`, и сдвиг на 24 может затронуть знаковый бит.

## Указатели и целые числа

`uintptr_t` из `<stdint.h>` может хранить любой указатель на объект. Гарантия: `(void *)(uintptr_t)p == p`. Применение: проверка выравнивания, хеширование, теги в младших битах.

```c run
#include <stdio.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
int main(void) {
    int *p = malloc(sizeof *p);
    printf("%d\n", (uintptr_t)p % _Alignof(max_align_t) == 0); //> 1
    uintptr_t tagged = (uintptr_t)p | 1u;         // the low bits are free
    int *back = (int *)(tagged & ~(uintptr_t)1);
    printf("%d %d\n", (int)(tagged & 1), back == p); //> 1 1
    free(p);
}
```

Нельзя использовать `int` для адреса: на 64-битной архитектуре теряется половина битов.

## Происхождение указателя (provenance)

В модели языка указатель — это больше, чем число. Он помнит, **от какого объекта** был получен (provenance). Два указателя с одинаковым адресом могут быть не эквивалентны: через указатель, полученный от `a`, нельзя обращаться к `b`, даже если `a + 1` численно равно `&b`. Компилятор использует это при оптимизации.

```c
int a = 1, b = 2;
int *p = &a + 1;
if (p == &b) *p = 10;   // UB, even if the comparison is true
```

## Общая начальная последовательность (common initial sequence)

Адрес структуры равен адресу её первого поля, и приведение в обе стороны законно. На этом строится наследование в C: `struct sockaddr` и `sockaddr_in`, `struct shape` и `struct rect` из предыдущей главы.

## Что записать в конспект

- Что можно и чего нельзя делать с `void *`.
- Таблица приведений типов в C++; почему приведение в стиле C хуже.
- Сдвиг адреса при множественном наследовании.
- Правило строгого алиасинга и список исключений.
- `memcpy` / `bit_cast` вместо приведения типов; `union` в C и C++.
- `read_le32` из памяти и зачем там нужны приведения типов.
- `uintptr_t`, теги в младших битах.
- Что такое происхождение указателя (provenance), пример с `a` и `b`.
