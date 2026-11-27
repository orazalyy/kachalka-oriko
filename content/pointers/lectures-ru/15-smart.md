# Умные указатели

## RAII

Ресурс захватывается в конструкторе и освобождается в деструкторе. Деструкторы локальных объектов вызываются при любом выходе из блока: `return`, `break`, исключение. Умный указатель применяет этот принцип к памяти.

| Тип | Владение | Размер | Копируемость |
|---|---|---|---|
| `unique_ptr<T>` | исключительное | 8 | нет, только перемещение |
| `shared_ptr<T>` | разделяемое, с подсчётом ссылок | 16 | да |
| `weak_ptr<T>` | наблюдает за разделяемым | 16 | да |
| `T *`, `T &` | не владеет | 8 | да |

## unique_ptr

```cpp run
#include <iostream>
#include <memory>
struct Res { int id; ~Res() { std::cout << "free " << id << '\n'; } };
std::unique_ptr<Res> make(int id) { return std::make_unique<Res>(id); }
int main() {
    auto a = make(1);
    auto b = std::move(a);                         // ownership moved
    std::cout << (a == nullptr) << b->id << '\n';  //> 11
    b.reset(new Res{2});                           //> free 1
    Res *raw = b.release();                        // no longer owns it
    std::cout << (b == nullptr) << '\n';           //> 1
    delete raw;                                    //> free 2
}
```

| Операция | Что делает |
|---|---|
| `get()` | сырой указатель, владение остаётся |
| `release()` | отдаёт указатель, становится пустым, **не удаляет** |
| `reset(p)` | удаляет старый, принимает `p` |
| `swap` | обменивает |
| `*u`, `u->x`, `if (u)` | как у обычного указателя |

Частая ошибка — вызвать `release()` и выбросить результат. Это утечка.

С массивами: `std::unique_ptr<int[]>` вызывает `delete[]` и имеет `operator[]` вместо `*` и `->`. Обычно `std::vector` лучше.

Преобразование: `unique_ptr<Derived>` → `unique_ptr<Base>` работает, если у `Base` есть виртуальный деструктор.

## Пользовательские удалители (custom deleters)

```cpp run
#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <memory>
struct Free { void operator()(void *p) const { std::free(p); } };
int main() {
    std::unique_ptr<char, Free> s(static_cast<char *>(std::malloc(16)));
    std::unique_ptr<FILE, int (*)(FILE *)> f(std::tmpfile(), &std::fclose);
    std::cout << sizeof s << ' ' << sizeof f << '\n'; //> 8 16
}
```

Удалитель является частью типа. Пустой класс не занимает места (оптимизация пустого базового класса — empty base optimization), указатель на функцию добавляет 8 байт. Удалитель вызывается, только если указатель ненулевой.

## make_unique и make_shared

Почему они лучше, чем `new`:

- тип пишется один раз, без голого `new`;
- нет утечки при исключении в соседнем аргументе (до C++17 порядок вычислений мог перемежаться);
- `make_shared` делает одно выделение памяти вместо двух.

Недостатки `make_shared`: память объекта не освобождается, пока жив хотя бы один `weak_ptr` (блок общий); нет пользовательского удалителя; не работает с приватными конструкторами.

## shared_ptr

```mem
sp1 | ptr, ctrl | -> object, -> block | shared_ptr
sp2 | ptr, ctrl | -> object, -> block | shared_ptr
block | strong = 2 | weak = 1 | deleter, allocator
object | T | data | lives while strong > 0
```

Управляющий блок (control block) живёт, пока существует хотя бы один `shared_ptr` или `weak_ptr`.

```cpp run
#include <iostream>
#include <memory>
int main() {
    auto a = std::make_shared<int>(5);
    std::cout << a.use_count() << '\n';   //> 1
    {
        auto b = a;
        *b = 6;
        std::cout << a.use_count() << '\n'; //> 2
    }
    std::cout << a.use_count() << ' ' << *a << '\n'; //> 1 6
}
```

> [ub] Не создавайте два независимых `shared_ptr` из одного сырого указателя: будет два управляющих блока и двойное удаление (double delete).

```cpp run ub
#include <memory>
int main() {
    int *p = new int(1);
    std::shared_ptr<int> a(p);
    std::shared_ptr<int> b(p);   // a second counter for the same object
}
```

Удалитель у `shared_ptr` не входит в его тип; он хранится в блоке. Поэтому `shared_ptr<Base>` из `make_shared<Derived>` удаляется корректно даже без виртуального деструктора. `shared_ptr<void>` тоже работает.

### Потоки

Счётчики атомарны: копировать и уничтожать **разные** `shared_ptr` на один объект из разных потоков безопасно. Изменять **один и тот же** экземпляр `shared_ptr` из разных потоков — нет, без `std::atomic<std::shared_ptr<T>>`. Сам объект `T` вообще не защищён.

### Накладные расходы

Копирование — это атомарный инкремент, десятки тактов при конкуренции (contention). Передавайте `const T &` или `T *` в функции, которым не нужно владение.

### Конструктор псевдонима (aliasing constructor)

`std::shared_ptr<int> f(owner, &owner->field)` указывает на поле, но удерживает в живых весь объект.

```cpp run
#include <iostream>
#include <memory>
struct S { int a = 1, b = 2; ~S() { std::cout << "~S\n"; } };
int main() {
    std::shared_ptr<int> f;
    {
        auto s = std::make_shared<S>();
        f = std::shared_ptr<int>(s, &s->b);
    }
    std::cout << *f << '\n'; //> 2
    f.reset();               //> ~S
}
```

## weak_ptr и циклы

Два объекта с `shared_ptr` друг на друга никогда не освобождаются: счётчики не достигают нуля. Обратную ссылку делают слабой.

```cpp run
#include <iostream>
#include <memory>
struct Node {
    std::shared_ptr<Node> next;
    std::weak_ptr<Node> prev;          // with shared_ptr this would leak
    ~Node() { std::cout << "~Node\n"; }
};
int main() {
    auto a = std::make_shared<Node>(), b = std::make_shared<Node>();
    a->next = b;
    b->prev = a;
    std::cout << a.use_count() << ' ' << b.use_count() << '\n'; //> 1 2
    if (auto p = b->prev.lock()) std::cout << (p == a) << '\n'; //> 1
    std::weak_ptr<Node> w = a;
    a.reset();                 //> ~Node
    std::cout << w.expired() << '\n'; //> 1
    b.reset();                 //> ~Node
}
```

`lock()` атомарно возвращает `shared_ptr` или пустой. Проверять `expired()` и затем вызывать `lock()` — это гонка (race) в многопоточном коде: объект может умереть между ними. Проверяйте результат `lock()`.

Применение: обратные ссылки, кэши, наблюдатели (observers).

## enable_shared_from_this

Чтобы получить `shared_ptr` на себя из метода, унаследуйтесь от `std::enable_shared_from_this<T>` и вызовите `shared_from_this()`. `std::shared_ptr<T>(this)` создал бы второй блок. Если объектом ещё не владеет `shared_ptr` (например, в конструкторе), начиная с C++17 выбрасывается `std::bad_weak_ptr`.

## Владение в сигнатурах

| Параметр | Значение |
|---|---|
| `unique_ptr<T>` по значению | Я забираю владение |
| `unique_ptr<T> &` | Я могу заменить объект |
| `const unique_ptr<T> &` | почти никогда, используйте `T *` |
| `shared_ptr<T>` по значению | Я становлюсь совладельцем |
| `const shared_ptr<T> &` | Я могу стать совладельцем |
| `T &`, `const T &` | Я просто использую его |
| `T *` | Я просто использую его, он может отсутствовать |

Фабрика возвращает `unique_ptr`. Он неявно преобразуется в `shared_ptr`, но не наоборот.

## Рекурсивное разрушение

Список, построенный из `unique_ptr<Node> next`, при удалении вызывает деструкторы вложенно, и миллион узлов переполняют стек. Лечение — цикл в деструкторе:

```cpp
~List() { while (head) head = std::move(head->next); }
```

`head = std::move(head->next)` безопасен: `unique_ptr::operator=` сначала выполняет `release()` у источника, затем `reset()` у приёмника.

## Как написать свой unique_ptr

Понадобится: запрет копирования, перемещения с пометкой `noexcept`, деструктор, `reset` с правильным порядком (сначала сохранить новый указатель, потом удалить старый, чтобы деструктор, который снова обращается к указателю, не увидел мёртвый адрес), `release`, `explicit operator bool`. Перемещение в самого себя (self-move) не должно ломать объект.

## Что записать в конспект

- RAII и таблица четырёх видов владения.
- `get`, `release`, `reset`: разница.
- Удалитель: когда он является частью типа и размер.
- Схема управляющего блока; когда умирает объект и когда умирает блок.
- Почему два `shared_ptr` из одного сырого указателя — это катастрофа.
- Цикл и `weak_ptr`, почему `lock`, а не `expired`.
- Что потокобезопасно в `shared_ptr`.
- Таблица сигнатур.
