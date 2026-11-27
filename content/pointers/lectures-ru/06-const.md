# const, volatile, restrict и указатели

## Четыре комбинации

`const` может относиться к **тому, на что указывает указатель**, и к **самому указателю**.

| Объявление | Данные через p | Сам p |
|---|---|---|
| `int *p` | можно изменять | можно изменять |
| `const int *p` | только для чтения | можно изменять |
| `int *const p` | можно изменять | только для чтения |
| `const int *const p` | только для чтения | только для чтения |

Чтение справа налево: `int *const p` читается как «p — константный указатель на int». `const int *p` и `int const *p` — это одно и то же. Правило: `const` относится к тому, что слева от него, а если слева ничего нет — к тому, что справа.

```c run
#include <stdio.h>
int main(void) {
    int x = 1, y = 2;
    const int *a = &x;     // we only read through a
    a = &y;                // redirecting is allowed
    int *const b = &x;     // b looks at x forever
    *b = 10;               // writing is allowed
    printf("%d %d\n", *a, *b); //> 2 10
}
```

```c bad
int main(void) {
    int x = 1;
    const int *p = &x;
    *p = 2;
    return x;
}
```

```c bad
int main(void) {
    int x = 1, y = 2;
    int *const p = &x;
    p = &y;
    return *p;
}
```

## Что на самом деле обещает const

`const int *p` означает «**через p** я не буду его изменять». Это не означает, что объект неизменяем: он может измениться через другой указатель.

```c run
#include <stdio.h>
int main(void) {
    int x = 1;
    const int *p = &x;
    printf("%d\n", *p); //> 1
    x = 5;
    printf("%d\n", *p); //> 5
}
```

## Добавлять можно, убирать нельзя

Преобразование `T *` → `const T *` происходит неявно. В обратную сторону нужно приведение типов (cast), и это почти всегда признак ошибки.

> [ub] Снятие `const` и **изменение** объекта, который был создан с `const`, — это неопределённое поведение. Если сам объект не константный, а `const` появился только на указателе, изменение законно.

```cpp run
#include <iostream>
void legacy(char *s) { std::cout << s << '\n'; } // an old API that does not write
int main() {
    int x = 1;
    const int *p = &x;
    *const_cast<int *>(p) = 2;      // legal: x is not const
    std::cout << x << '\n';         //> 2
    const char *msg = "read only";
    legacy(const_cast<char *>(msg)); //> read only
    // const int c = 1; *const_cast<int *>(&c) = 2;  UB
}
```

## Ловушка int ** → const int **

Преобразование `T **` → `const T **` запрещено. Это кажется странным, но иначе можно было бы обойти `const` без единого приведения типов:

```c
const int c = 1;
int *p;
const int **pp = &p;  // if this were allowed
*pp = &c;             // legal: const int* = const int*
*p = 2;               // modifies the constant c
```

Безопасный вариант `T **` → `const T *const *` разрешён в C++; в C для него нужно приведение типов.

```cpp run
#include <iostream>
void print(const char *const *v, int n) {
    for (int i = 0; i < n; i++) std::cout << v[i] << ' ';
    std::cout << '\n';
}
int main() {
    char a[] = "one", b[] = "two";
    char *v[] = {a, b};
    print(v, 2); //> one two
}
```

## const в параметрах

```c
size_t strlen(const char *s);        // a promise: I will not modify the string
void fill(int *out, size_t n);       // the type shows that it writes
void f(int *const p);                // a local const, the caller does not care
```

Верхнеуровневый (top-level) `const` (на самом параметре) не является частью типа функции: `void f(int *)` и `void f(int *const)` — это одна и та же функция. Внутренний `const` является частью типа, и в C++ по нему можно делать перегрузку.

Правило: если функция не изменяет данные, добавляйте `const`. Это и документация, и проверка компилятором, и возможность передавать константные данные.

## Глубокий и поверхностный const

`const` на структуре делает константными её поля, но не то, на что эти поля указывают.

```cpp run
#include <iostream>
struct Box { int *data; };
int main() {
    int v = 1;
    const Box b{&v};   // b.data became int *const
    *b.data = 5;       // the data is still writable!
    std::cout << v << '\n'; //> 5
}
```

Это **поверхностная** константность (shallow constness). `std::vector` реализует глубокую константность: `const std::vector` выдаёт `const T &`. `std::unique_ptr` и `std::span` — поверхностные.

Метод `int get() const` меняет тип `this` с `Box *` на `const Box *`. Поля, помеченные `mutable`, всё ещё можно изменять.

## typedef и const

```c
typedef char *str;
const str s;      // this is char *const s, NOT const char *s
```

`const` относится к типу `str` целиком, а `str` — это указатель. Текстовая подстановка здесь не работает. По этой причине лучше не прятать указатели внутрь typedef.

## Указатели constexpr

В C++ `constexpr int *p = &g;` делает `p` константным указателем на `int`, причём адрес должен быть известен на этапе компиляции (статический объект). `constexpr const char *s = "x"` — это константный указатель на константный символ.

## volatile

`volatile int *p` сообщает компилятору, что каждое чтение и запись через `p` — это наблюдаемый эффект: их нельзя удалять, объединять или переставлять между собой. Применение:

- отображённые в память (memory-mapped) регистры устройств: `volatile uint32_t *const UART = (volatile uint32_t *)0x40001000;`
- переменные, изменяемые обработчиком сигналов (`volatile sig_atomic_t`);
- переменные между `setjmp` и `longjmp`.

> [note] `volatile` не делает доступ атомарным и не упорядочивает потоки. Для потоков есть `_Atomic` и `std::atomic`.

## restrict

`restrict` (C99) обещает, что в пределах области видимости этого указателя объект, к которому обращаются и который изменяют через него, доступен только через него и производные от него указатели. Компилятор получает право не перечитывать память и выполнять векторизацию.

```c run
#include <stdio.h>
void axpy(size_t n, float *restrict y, const float *restrict x, float a) {
    for (size_t i = 0; i < n; i++) y[i] += a * x[i];
}
int main(void) {
    float x[] = {1, 2, 3}, y[] = {10, 20, 30};
    axpy(3, y, x, 2.0f);
    printf("%.0f %.0f %.0f\n", y[0], y[1], y[2]); //> 12 24 36
}
```

Без `restrict` компилятор обязан предполагать, что `y` и `x` могут перекрываться. Нарушение обещания — это неопределённое поведение. В стандартном C++ нет `restrict`; компиляторы предоставляют `__restrict`.

Разница видна в сигнатурах: `memcpy(void *restrict, const void *restrict, size_t)`, тогда как у `memmove` нет `restrict`.

Почему алиасинг (aliasing) мешает оптимизации:

```c
int f(int *a, int *b) {
    *a = 1;
    *b = 2;
    return *a;     // cannot be replaced by 1: what if a == b
}
```

С `int *restrict a` — может. Для указателей на разные типы (`int *` и `float *`) компилятор и так вправе считать, что они не перекрываются: это строгое правило алиасинга (strict aliasing) из главы 12.

## Что записать в конспект

- Таблица четырёх комбинаций и правило чтения.
- `const` на указателе — это обещание не изменять объект через него; сам объект может меняться другими способами.
- Когда снятие `const` законно, а когда это неопределённое поведение.
- Почему нет преобразования `int **` → `const int **`: выписать пример из четырёх строк.
- Верхнеуровневый `const` в параметрах.
- Поверхностная константность.
- `typedef char *str; const str s;`.
- Для чего нужен `volatile` и для чего он не предназначен; что означает `restrict`.
