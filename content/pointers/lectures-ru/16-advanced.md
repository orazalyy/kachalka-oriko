# Продвинутые приёмы и итоги

## Указатели и кэш

Чтение из памяти, которой нет в кэше, стоит около 100 нс; из кэша L1 — около 1 нс. Процессор загружает кэш-линии (cache lines) по 64 байта и предсказывает последовательный доступ.

Связный список — худший случай: каждый шаг `p->next` зависит от предыдущего чтения, поэтому адрес невозможно предсказать. Вот почему `std::vector` почти всегда быстрее `std::list`, даже при вставках в середину.

```cpp run
#include <chrono>
#include <iostream>
#include <list>
#include <numeric>
#include <vector>
template <class C> long long time_sum(const C &c) {
    auto t = std::chrono::steady_clock::now();
    volatile long long s = std::accumulate(c.begin(), c.end(), 0LL);
    (void)s;
    return std::chrono::duration_cast<std::chrono::microseconds>(std::chrono::steady_clock::now() - t).count();
}
int main() {
    std::vector<int> v(300000, 1);
    std::list<int> l(v.begin(), v.end());
    std::cout << "vector, us: " << time_sum(v) << "\nlist, us:   " << time_sum(l) << '\n';
}
```

Вместо указателей часто хранят **индексы** в массиве: 4 байта вместо 8, они переживают реаллокацию и легко сохраняются в файл.

## Арена (arena)

Линейный аллокатор (linear allocator): один большой блок, выделение памяти сдвигает указатель, а освобождение происходит сразу целиком.

```c run
#include <stdio.h>
#include <stddef.h>
#include <stdint.h>
struct arena { unsigned char *cur, *end; };
void *arena_alloc(struct arena *a, size_t n, size_t align) {
    uintptr_t p = (uintptr_t)a->cur;
    size_t pad = (align - p % align) % align;           // distance to a multiple
    if (pad > (size_t)(a->end - a->cur) || n > (size_t)(a->end - a->cur) - pad) return NULL;
    void *r = a->cur + pad;
    a->cur += pad + n;
    return r;
}
int main(void) {
    static _Alignas(max_align_t) unsigned char mem[64];
    struct arena a = {mem, mem + sizeof mem};
    char *c = arena_alloc(&a, 1, 1);
    double *d = arena_alloc(&a, sizeof *d, _Alignof(double));
    printf("%td\n", (unsigned char *)d - (unsigned char *)c); //> 8
    printf("%d\n", arena_alloc(&a, 1000, 1) == NULL);         //> 1
}
```

Проверка пишется через вычитание, а не через `cur + pad + n > end`: так при вычислении ничто не выходит за границы.

Округление вверх до числа, кратного степени двойки: `(p + align - 1) & ~(align - 1)`.

## Пул с интрузивным списком (intrusive list)

Блоки одинакового размера. Свободный блок хранит внутри себя указатель на следующий свободный: дополнительная память под служебные данные (bookkeeping memory) не нужна.

```c run
#include <stdio.h>
#include <stddef.h>
union slot { union slot *next; max_align_t pad; unsigned char raw[32]; };
struct pool { union slot *free; };
void pool_init(struct pool *p, union slot *mem, size_t n) {
    p->free = NULL;
    while (n--) { mem[n].next = p->free; p->free = &mem[n]; }
}
void *pool_get(struct pool *p) {
    union slot *s = p->free;
    if (s) p->free = s->next;
    return s;
}
void pool_put(struct pool *p, void *x) {
    union slot *s = x;
    s->next = p->free;
    p->free = s;
}
int main(void) {
    static union slot mem[2];
    struct pool p; pool_init(&p, mem, 2);
    void *a = pool_get(&p), *b = pool_get(&p);
    printf("%d %d\n", a != b, pool_get(&p) == NULL); //> 1 1
    pool_put(&p, a);
    printf("%d\n", pool_get(&p) == a);               //> 1
}
```

## Тегированные указатели (tagged pointers)

У адреса объекта, выровненного на 8, три младших бита равны нулю. В них прячут флаги: цвет узла красно-чёрного дерева, вид значения в интерпретаторе, пометку об удалении. Перед разыменованием всегда накладывайте маску и работайте через `uintptr_t`.

## XOR-список (XOR list)

Двусвязный список с одним полем `link = prev ^ next` (через `uintptr_t`). Зная предыдущий узел, мы получаем следующий: `next = link ^ prev`. Это экономит 8 байт, но узел нельзя удалить, имея только указатель на него, а отладчики и сборщики мусора ломаются. Полезно в качестве упражнения.

## std::span, string_view, mdspan

Пара «указатель + длина» без владения. Она заменяет `(T *p, size_t n)` в интерфейсах. Правило: хороши как параметры, в полях храните их только при понятном времени жизни, возвращайте только для данных, переживающих вызов.

## addressof, to_address, pointer_traits

- `std::addressof(x)` возвращает адрес, даже если `operator&` перегружен.
- `std::to_address(p)` извлекает сырой адрес из умного или пользовательского указателя (fancy pointer).
- `std::pointer_traits` позволяет аллокатору использовать собственные указатели — например, смещения в разделяемой памяти (shared memory).

## operator-> и цепочки вызовов

Для класса `p->x` вызывает `p.operator->()`, и если возвращённое значение не является сырым указателем, вызов повторяется. Так строятся прокси-объекты (proxy objects).

```cpp run
#include <iostream>
struct Data { int v = 3; };
struct Log { Data *d; Data *operator->() { std::cout << "access "; return d; } };
struct Ptr { Data *d; Log operator->() { return Log{d}; } };
int main() {
    Data d; Ptr p{&d};
    std::cout << p->v << '\n'; //> access 3
}
```

Порядок вычисления здесь определён начиная с C++17: левый операнд `<<` вычисляется раньше правого, но сам `std::cout` ничего не печатает, поэтому «access» появляется раньше числа.

## Относительные указатели (relative pointers)

Вместо адреса хранится смещение от самого поля или от начала файла. Такие данные можно отображать в память с помощью `mmap` по любому адресу и использовать без разбора (парсинга). Так устроены некоторые форматы баз данных и `offset_ptr` из Boost.

## Атомарные указатели

`std::atomic<T *>` предоставляет атомарные чтения, записи, `fetch_add` и `compare_exchange`. На нём строятся неблокирующие (lock-free) структуры. Главные трудности — проблема ABA (ABA problem) и вопрос о том, когда узел можно освободить (указатели опасности (hazard pointers), RCU).

## Указатели в других языках

Ссылки в Java и Python — это указатели без арифметики и со сборщиком мусора. В Rust правила владения и заимствования из глав 9 и 15 проверяются компилятором. Понимание модели C объясняет, что происходит внутри всех этих языков.

## Итоги: выбор инструмента в C++

1. Значение на стеке.
2. Контейнер: `vector`, `string`, `array`.
3. `unique_ptr`, если нужна куча и один владелец (полиморфизм, крупный объект, Pimpl).
4. `shared_ptr`, только если владельцев действительно несколько.
5. `T &` для обязательного заимствования (borrow), `T *` для опционального.
6. `span` и `string_view` для последовательностей.
7. Голый `new` — только внутри владеющего класса.

## Итоги: вопросы для каждого указателя

1. На что он указывает и какого типа?
2. Может ли он быть нулевым?
3. Сколько там элементов?
4. Кто владелец?
5. Как долго живёт объект?
6. Можно ли туда писать?
7. Кто ещё туда указывает?
8. Выровнен ли адрес?

Если на все восемь вопросов есть ответ, указатель не станет причиной ошибки.

## Самопроверка перед тестом

Ответьте вслух, не подглядывая:

- Чем отличаются `a`, `&a`, `&a[0]`?
- Почему `int m[2][3]` нельзя передать в `int **`?
- Что возвращает `*p++` и что при этом меняется?
- Почему запрещено преобразование `int **` → `const int **`?
- Каковы три исхода `realloc`?
- Что делает `new` помимо выделения памяти?
- Через какие типы разрешено смотреть на другой объект?
- Как удалить узел списка без особого случая для головы?
- Когда умирает блок управления (control block) `shared_ptr`?
- Что не поймает ASan?

## Что записать в конспект

- Почему список медленнее вектора.
- Арена: формула выравнивания и безопасная проверка свободного места.
- Пул: где хранится список свободных блоков.
- Тегированные указатели и XOR-список: идея и недостатки.
- Список «выбор инструмента» и восемь вопросов.
