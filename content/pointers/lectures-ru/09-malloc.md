# Динамическая память в C

## Четыре функции

| Функция | Что делает | Содержимое |
|---|---|---|
| `malloc(n)` | выделяет `n` байт | мусор |
| `calloc(k, n)` | выделяет `k * n` байт, проверяет переполнение | нули |
| `realloc(p, n)` | изменяет размер блока | старые данные сохраняются до меньшего размера |
| `free(p)` | освобождает | — |

Также есть `aligned_alloc(align, size)` (C11), которая освобождается тем же `free`. В C23 добавили `free_sized` и `strdup`.

Правильная форма вызова:

```c
int *a = malloc(n * sizeof *a);
if (a == NULL) { /* handle it */ }
```

- `sizeof *a` вместо `sizeof(int)`: если тип изменится, править нужно будет только в одном месте.
- Приводить результат в C не нужно: `void *` преобразуется сам. В C++ приведение обязательно, но там лучше использовать `new` или контейнер.
- Проверка обязательна. В Linux из-за оверкоммита (overcommit) `malloc` редко возвращает `NULL`, но при огромных размерах или ограничениях это случается.

## Переполнение размера

> [ub] При огромном `n` переполняется `malloc(n * sizeof *a)`: беззнаковое умножение заворачивается (wraps around), выделяется маленький блок, и запись выходит за его границы. Это классическая уязвимость.

```c run
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
int main(void) {
    size_t n = SIZE_MAX / 4 + 2;                 // an attacker's "number of elements"
    printf("%zu\n", n * sizeof(int));            //> 4
    int *p = calloc(n, sizeof(int));             // calloc notices the overflow
    printf("%s\n", p ? "allocated" : "NULL");    //> NULL
    free(p);
}
```

Либо `calloc`, либо явная проверка: `if (n > SIZE_MAX / sizeof *a) return NULL;`.

## malloc(0)

Может вернуть `NULL` или уникальный указатель, который нельзя разыменовывать, но нужно освободить. Проверка `if (!p)` в этом случае не означает ошибку.

## realloc

Возможны три исхода: блок расширяется на месте; выделяется новый блок, данные копируются и старый освобождается; ошибка — возвращается `NULL`, и **старый блок остаётся живым**.

```c
p = realloc(p, n);          // bug: on NULL the old block is lost forever

void *tmp = realloc(p, n);  // correct
if (!tmp) { free(p); return -1; }
p = tmp;
```

После успешного `realloc` все прежние указатели внутрь блока становятся недействительными, даже если адрес выглядит тем же. `realloc(NULL, n)` эквивалентно `malloc(n)`. `realloc(p, 0)` в C23 объявлено неопределённым поведением (UB); не используйте это.

Динамический массив с удвоением:

```c run
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
struct vec { int *data; size_t len, cap; };

int push(struct vec *v, int x) {
    if (v->len == v->cap) {
        size_t cap = v->cap ? v->cap * 2 : 4;
        if (cap > SIZE_MAX / sizeof *v->data) return -1;
        int *d = realloc(v->data, cap * sizeof *d);
        if (!d) return -1;            // v is not damaged
        v->data = d;
        v->cap = cap;
    }
    v->data[v->len++] = x;
    return 0;
}
int main(void) {
    struct vec v = {0};
    for (int i = 0; i < 10; i++) push(&v, i * i);
    printf("%zu %zu %d\n", v.len, v.cap, v.data[9]); //> 10 16 81
    free(v.data);
}
```

Почему удвоение: суммарное число копирований для `n` добавлений меньше `2n`, то есть амортизированное O(1). Рост на константу дал бы O(n²).

Проблема самоссылки: `push(&v, v.data[0])` безопасно, потому что значение копируется в параметр до `realloc`. Если бы параметр был указателем `const int *`, после `realloc` он стал бы висячим (dangling).

## free

- Аргумент: ровно тот указатель, который вернул аллокатор, или `NULL`.
- `free(p + 1)`, `free(&local)`, повторный `free(p)` — это неопределённое поведение (UB).
- `free` не обнуляет `p`; туда передаётся копия.
- Память обычно не возвращается системе сразу; она остаётся в списках аллокатора.

```c run ub
#include <stdlib.h>
int main(void) {
    int *p = malloc(4 * sizeof *p);
    int *q = p;
    free(p);
    p = NULL;      // does not help: q still stores the address
    free(q);       // double free
}
```

Присваивание `p = NULL` после `free` полезно, если указатель продолжает жить, но оно не спасает другие копии адреса.

## Утечки

Утечка происходит, когда теряется последний указатель на блок. Типичные места:

```c run ub
#include <stdlib.h>
#include <string.h>
char *make(const char *a) {
    char *buf = malloc(64);
    char *copy = malloc(32);
    if (strlen(a) > 10) return NULL;  // buf and copy are lost
    strcpy(copy, a);
    strcpy(buf, copy);
    free(copy);
    return buf;
}
int main(void) { free(make("a very long string")); }
```

Единая точка выхода через `goto` — принятая практика в C:

```c
int work(void) {
    int rc = -1;
    char *a = NULL, *b = NULL;
    a = malloc(100); if (!a) goto done;
    b = malloc(200); if (!b) goto done;
    /* ... */
    rc = 0;
done:
    free(b);
    free(a);
    return rc;
}
```

Инициализация значением `NULL` и допустимость `free(NULL)` делают очистку одинаковой на каждом пути.

## Владение

Владелец блока обязан его освободить. Язык это не отслеживает, поэтому договорённость фиксируют в комментариях и именах: `create/destroy`, `open/close`. В любой момент времени владелец один. Другие указатели **заимствуют** (borrow): они смотрят на данные, но не освобождают их и не переживают владельца.

## Гибкий массив в конце структуры

```c run
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
struct str { size_t len; char data[]; };   // flexible array member, C99
struct str *str_new(const char *s) {
    size_t n = strlen(s);
    struct str *r = malloc(sizeof *r + n + 1);
    if (!r) return NULL;
    r->len = n;
    memcpy(r->data, s, n + 1);
    return r;
}
int main(void) {
    struct str *s = str_new("flex");
    printf("%zu %s %zu\n", s->len, s->data, sizeof(struct str)); //> 4 flex 8
    free(s);
}
```

Один блок вместо двух: меньше вызовов и лучше локальность (locality). Такую структуру нельзя копировать присваиванием или хранить в массиве. В стандартном C++ такого нет.

## Как устроен аллокатор

Упрощённо: перед возвращённым адресом лежит заголовок с размером блока. Поэтому `free` размер не нужен.

```mem
p - 16 | header    | size, flags            | bookkeeping
p      | data      | what malloc returned   | yours
p + n  | tail      | rounding up to 16      | not yours
```

Свободные блоки связываются в списки по размеру. При освобождении соседние свободные блоки сливаются (coalescing). Запись за границу повреждает заголовок соседа, и сбой происходит позже, в другом `malloc` или `free`. Поэтому место сбоя часто отличается от места ошибки.

**Внутренняя фрагментация**: блок больше запрошенного. **Внешняя**: свободной памяти достаточно, но она разбита на куски.

Крупные блоки (от 128 КБ в glibc, порог различается) выделяются через `mmap` и возвращаются системе немедленно.

## alloca и VLA

`alloca(n)` выделяет память на стеке вызывающей функции и освобождает при выходе из **функции**, а не из блока. Массив переменной длины (VLA) освобождается при выходе из блока. Ни то, ни другое не сообщает об ошибке переполнения стека.

## Что записать в конспект

- Таблицу четырёх функций и правильную форму `malloc`.
- Переполнение `n * sizeof` и два способа защиты от него.
- Три исхода `realloc`, правильный шаблон с `tmp`.
- Динамический массив по памяти и почему именно удвоение.
- Список того, что нельзя передавать в `free`.
- Шаблон очистки с `goto`.
- Схему блока с заголовком; почему сбой происходит «где-то в другом месте».
- Гибкий массив.
