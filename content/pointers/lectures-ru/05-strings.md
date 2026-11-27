# Строки C и указатели на char

## Строка — это соглашение

В C нет типа «строка». Строка — это последовательность `char`, которая заканчивается байтом `'\0'`. Функции получают указатель на первый символ и идут вперёд, пока не встретят ноль. Нет нуля — нет строки.

```mem
0x2000 | s[0] | 'H'  | 
0x2001 | s[1] | 'i'  |
0x2002 | s[2] | '\0' | the terminator counts in the size, not in the length
```

`strlen("Hi")` равно 2, `sizeof("Hi")` равно 3.

## Массив или указатель

```c run
#include <stdio.h>
#include <string.h>
int main(void) {
    char a[] = "hello";          // an array, 6 bytes, its own copy, writable
    const char *p = "hello";     // a pointer to a literal, not writable
    printf("%zu %zu\n", sizeof a, sizeof p);       //> 6 8
    printf("%zu %zu\n", strlen(a), strlen(p));     //> 5 5
    a[0] = 'J';
    printf("%s\n", a);           //> Jello
    p = "world";                 // the pointer may be redirected
    printf("%s\n", p);           //> world
}
```

| | `char a[] = "x"` | `char *p = "x"` |
|---|---|---|
| что это | массив с копией | указатель на литерал |
| где лежат данные | там же, где `a` | `.rodata` |
| запись символов | можно | UB |
| `sizeof` | длина + 1 | 8 |
| переприсваивание | нельзя | можно |

> [ub] Запись в строковый литерал — это UB, обычно SIGSEGV. В C литерал имеет тип `char[N]` (историческая ошибка), в C++ — `const char[N]`, и `char *p = "x"` в C++ не компилируется. Пиши `const char *` в обоих языках.

```c run ub
int main(void) {
    char *p = (char *)"abc";
    p[0] = 'X';
    return 0;
}
```

Компилятор может склеить одинаковые литералы, а может и не склеить. Сравнение `"a" == "a"` сравнивает адреса, и его результат не определён стандартом. Чтобы сравнить содержимое, нужен `strcmp`.

## Массив без места для нуля

`char s[5] = "hello";` компилируется в C, но терминатора в массиве не будет. В C++ это ошибка. Такой массив нельзя передавать в `printf("%s")` или `strlen`.

## Свои версии стандартных функций

Напиши каждую сам и повторяй, пока не получится без подсказок.

```c run
#include <stdio.h>
#include <stddef.h>
size_t my_strlen(const char *s) {
    const char *p = s;
    while (*p) ++p;
    return (size_t)(p - s);
}
char *my_strcpy(char *dst, const char *src) {
    char *ret = dst;
    while ((*dst++ = *src++)) ;
    return ret;
}
int my_strcmp(const char *a, const char *b) {
    while (*a && *a == *b) { ++a; ++b; }
    return (unsigned char)*a - (unsigned char)*b;
}
char *my_strchr(const char *s, int c) {
    for (; ; ++s) {
        if (*s == (char)c) return (char *)s;
        if (!*s) return NULL;
    }
}
int main(void) {
    char buf[16];
    printf("%zu\n", my_strlen("pointer"));              //> 7
    printf("%s\n", my_strcpy(buf, "copy"));             //> copy
    printf("%d\n", my_strcmp("abc", "abd") < 0);        //> 1
    const char *s = "key=value";
    printf("%s\n", my_strchr(s, '=') + 1);              //> value
    printf("%td\n", my_strchr(s, '\0') - s);            //> 9
}
```

Детали, на которых часто ошибаются:

- `strcmp` сравнивает как `unsigned char`. С обычным `char` символы с кодами больше 127 сравниваются неправильно, потому что на x86 `char` знаковый.
- `strchr(s, '\0')` должен вернуть указатель на терминатор.
- `strcpy` возвращает `dst`, поэтому начало нужно запомнить.
- `strchr` принимает `const char *`, а возвращает `char *`. В C++ для этого есть две перегрузки.

## Опасные и безопасные функции

| Функция | Проблема | Чем заменить |
|---|---|---|
| `gets` | нет ограничения, удалена в C11 | `fgets` |
| `strcpy`, `strcat` | нет ограничения | `snprintf`, проверка длины |
| `strncpy` | может не записать `'\0'`, забивает остаток нулями | `snprintf`, `memcpy` |
| `sprintf` | нет ограничения | `snprintf` |
| `scanf("%s")` | нет ограничения | `scanf("%15s")`, `fgets` |
| `strtok` | портит строку, статическое состояние | `strtok_r`, свой разбор |

`snprintf(buf, n, ...)` всегда записывает ноль, если `n > 0`, и возвращает длину, которая **понадобилась бы**. Обрезание видно по условию `ret >= n`. Вызов `snprintf(NULL, 0, ...)` вычисляет нужный размер.

```c run
#include <stdio.h>
#include <stdlib.h>
char *greet(const char *name, int age) {
    int need = snprintf(NULL, 0, "%s (%d)", name, age);
    char *s = malloc((size_t)need + 1);
    if (s) snprintf(s, (size_t)need + 1, "%s (%d)", name, age);
    return s;                       // the caller frees it
}
int main(void) {
    char *s = greet("Aru", 19);
    printf("%s\n", s);              //> Aru (19)
    free(s);
    char tiny[4];
    int r = snprintf(tiny, sizeof tiny, "%s", "abcdef");
    printf("%s %d\n", tiny, r);     //> abc 6
}
```

## memcpy, memmove, memcmp, memset

Они работают с байтами и не ищут терминатор.

- `memcpy(dst, src, n)`: области не должны перекрываться, иначе UB.
- `memmove(dst, src, n)`: перекрытие разрешено.
- `memset(p, byte, n)`: заполняет **байтами**. `memset(a, 1, sizeof a)` для int даёт `0x01010101`, а не 1.
- Размер указывается в байтах: `n * sizeof *a`.

Свой `memmove` выбирает направление: если `dst < src`, копирует вперёд, иначе назад.

```c run
#include <stdio.h>
#include <stddef.h>
#include <stdint.h>
void *my_memmove(void *dst, const void *src, size_t n) {
    unsigned char *d = dst;
    const unsigned char *s = src;
    if ((uintptr_t)d < (uintptr_t)s) while (n--) *d++ = *s++;
    else { d += n; s += n; while (n--) *--d = *--s; }
    return dst;
}
int main(void) {
    char b[] = "abcdef";
    my_memmove(b + 2, b, 4);
    printf("%s\n", b); //> ababcd
}
```

Сравнение через `uintptr_t` нужно потому, что `<` для указателей на разные объекты — это UB.

## Разбор на месте

Указатели позволяют резать строку без копирования: срез — это пара `begin, end` или `ptr, len`.

```c run
#include <stdio.h>
int main(void) {
    const char *s = "red,green,,blue";
    for (const char *b = s; ; ) {
        const char *e = b;
        while (*e && *e != ',') ++e;
        printf("[%.*s]", (int)(e - b), b);
        if (!*e) break;
        b = e + 1;
    }
    printf("\n"); //> [red][green][][blue]
}
```

`%.*s` печатает ограниченное число символов; строка не обязана заканчиваться нулём.

> [cpp] В C++ ту же роль играет `std::string_view`: указатель плюс длина, без владения. Он не гарантирует терминатор, поэтому `sv.data()` нельзя отдавать функциям C. Он становится висячим, когда строки уже нет, например `std::string_view v = std::string("tmp");`.

`std::string::c_str()` даёт указатель на строку с терминатором, который действителен до следующего изменения строки.

## argv

`int main(int argc, char **argv)`: `argv` указывает на массив указателей на строки, и `argv[argc] == NULL`. Поэтому обойти его можно двумя способами.

```c
for (int i = 0; i < argc; i++) puts(argv[i]);
for (char **p = argv; *p; ++p) puts(*p);
```

Строки `argv` можно менять на месте, но нельзя удлинять.

## char, signed char, unsigned char

Это три разных типа. Знаковый ли `char`, зависит от платформы: на x86 знаковый, на ARM обычно беззнаковый. Функции вроде `isalpha` и `toupper` принимают `int` в диапазоне `unsigned char` или `EOF`; передать отрицательный `char` — это UB. Правильно: `isalpha((unsigned char)*p)`.

UTF-8: кириллическая буква занимает 2 байта, поэтому у слова из шести кириллических букв `strlen` равен 12. `p + 1` сдвигает на байт, а не на букву.

## Что записать в конспект

- Таблицу `char a[]` против `char *p`.
- `strlen` против `sizeof`, место для `'\0'`.
- Свои `strlen`, `strcpy`, `strcmp`, `strchr`, `memmove` по памяти.
- Что не так со `strncpy`, что возвращает `snprintf`.
- Разницу между `memcpy` и `memmove`; что делает `memset(a, 1, ...)`.
- Почему `isalpha((unsigned char)c)`.
- Как устроен `argv`.
