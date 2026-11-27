# Динамическая память в C++

## new делает две вещи

`new T(args)`:

1. вызывает `operator new(sizeof(T))`, то есть получает сырую память;
2. вызывает конструктор `T` в этой памяти.

`delete p`:

1. вызывает деструктор `~T`;
2. вызывает `operator delete`.

`malloc` делает только первое. Поэтому `malloc` для `std::string` даёт память без объекта в ней, и её использование — неопределённое поведение.

```cpp run
#include <iostream>
struct Noisy {
    int id;
    explicit Noisy(int i) : id(i) { std::cout << "ctor " << id << '\n'; }
    ~Noisy() { std::cout << "dtor " << id << '\n'; }
};
int main() {
    Noisy *p = new Noisy(1); //> ctor 1
    std::cout << p->id << '\n'; //> 1
    delete p;                //> dtor 1
}
```

## Формы инициализации

| Форма | Значение для `int` | Для класса |
|---|---|---|
| `new T` | не инициализировано | конструктор по умолчанию |
| `new T()` | 0 | инициализация значением (value-initialization) |
| `new T{}` | 0 | значением или списком |
| `new T(5)` | 5 | конструктор от 5 |
| `new T[n]` | мусор | n конструкторов по умолчанию |
| `new T[n]()` | нули | то же самое |
| `new T[3]{1, 2}` | 1, 2, 0 | |

## new[] и delete[]

Для массива нужен `delete[]`: он вызывает деструкторы всех элементов в обратном порядке. Для этого реализация обычно хранит число элементов перед массивом (array cookie), если у типа нетривиальный деструктор.

```cpp run
#include <iostream>
struct N { int id; static inline int next = 1; N() : id(next++) {} ~N() { std::cout << id << ' '; } };
int main() {
    N *a = new N[3];
    delete[] a;
    std::cout << '\n'; //> 3 2 1
}
```

Пары нельзя смешивать. Любая комбинация, кроме перечисленных в таблице ниже, — неопределённое поведение:

| Выделено через | Освобождать через |
|---|---|
| `malloc`, `calloc`, `realloc` | `free` |
| `new` | `delete` |
| `new[]` | `delete[]` |
| `aligned_alloc` | `free` |
| размещающий new (placement new) | явный вызов деструктора, без `delete` |

```cpp run ub
int main() {
    int *a = new int[10];
    delete a;            // should be delete[]
}
```

> [note] `using Row = int[4]; int *p = new Row;` — это тоже `new[]`, поэтому освобождайте его через `delete[] p`, даже несмотря на то, что в выражении не видно скобок.

## Ошибки выделения памяти

При нехватке памяти `new` выбрасывает `std::bad_alloc`, поэтому проверять на `nullptr` бессмысленно. Некорректный размер массива выбрасывает `std::bad_array_new_length`. Вариант без исключений:

```cpp
int *p = new (std::nothrow) int[n];
if (!p) { /* ... */ }
```

Если конструктор выбрасывает исключение, память освобождается автоматически. Деструктор объекта **не** вызывается (объект так и не был создан), но вызываются деструкторы уже сконструированных полей и базовых классов.

`std::set_new_handler` задаёт функцию, которую `new` вызывает перед тем, как выбросить исключение.

## Исключения и утечки

```cpp
void f() {
    int *p = new int[100];
    g();              // throws, and p leaks
    delete[] p;
}
```

Любой `return`, `throw` или вызов между `new` и `delete` — это потенциальная утечка. Решение — RAII: ресурсом владеет объект, деструктор которого его освобождает. В прикладном коде почти не должно быть голых `new` и `delete`: их заменяют контейнеры, `make_unique` и `make_shared`.

## Размещающий new

Он создаёт объект в уже существующей памяти. Так работают `std::vector`, `std::optional` и пулы памяти.

```cpp run
#include <iostream>
#include <new>
#include <string>
int main() {
    alignas(std::string) unsigned char buf[sizeof(std::string)]; // raw memory
    std::string *s = new (buf) std::string("placed");            // the object
    std::cout << *s << '\n';                                     //> placed
    s->~basic_string();                                          // destructor by hand
}                                                                // no delete needed
```

Требования: достаточный размер, правильное выравнивание, ручной вызов деструктора, отсутствие `delete`.

Стандартные обёртки в C++17/20: `std::construct_at`, `std::destroy_at`, `std::destroy_n`, `std::uninitialized_copy`, `std::uninitialized_move`.

## Отделение памяти от времени жизни объекта

`std::vector<T>` хранит сырую память вместимостью `cap` и `size` живых объектов. Схема:

```cpp run
#include <iostream>
#include <memory>
#include <new>
#include <string>
int main() {
    using T = std::string;
    std::size_t cap = 4, size = 0;
    T *data = static_cast<T *>(::operator new(cap * sizeof(T)));  // no objects yet
    std::construct_at(data + size++, "a");
    std::construct_at(data + size++, "b");
    std::cout << data[0] << data[1] << '\n'; //> ab
    std::destroy_n(data, size);              // only the live ones
    ::operator delete(data);
}
```

Если `alignof(T)` больше `__STDCPP_DEFAULT_NEW_ALIGNMENT__` (16), нужна перегрузка `operator new(size, std::align_val_t{alignof(T)})`.

## Правила времени жизни

Время жизни объекта начинается, когда есть память нужного размера и выравнивания и завершена инициализация; оно заканчивается с вызовом деструктора (для тривиальных типов — когда память освобождается или переиспользуется другим объектом).

> [cpp] Начиная с C++20 некоторые функции (`malloc`, `memcpy`, `operator new`) **неявно создают** объекты типов с неявным временем жизни (implicit-lifetime types): скалярные типы, массивы, агрегаты с тривиальным деструктором. Поэтому `int *p = (int *)malloc(4); *p = 1;` теперь формально допустимо. На `std::string` это не распространяется.

`std::launder` требуется, когда на месте старого объекта создан новый, доступ идёт через старый указатель, а тип содержит `const` поля или ссылки (до C++20 это касалось всех подобных типов). Указатель, возвращённый размещающим new, в отмывании (laundering) не нуждается.

## Перегрузка operator new

Выделение памяти можно заменить глобально или для отдельного класса: для пула, подсчёта, отладки.

```cpp run
#include <cstdlib>
#include <iostream>
#include <new>
struct Counted {
    static inline int live = 0;
    static void *operator new(std::size_t n) { ++live; if (void *p = std::malloc(n)) return p; throw std::bad_alloc{}; }
    static void operator delete(void *p) noexcept { --live; std::free(p); }
    int x = 0;
};
int main() {
    auto *a = new Counted, *b = new Counted;
    std::cout << Counted::live << '\n'; //> 2
    delete a; delete b;
    std::cout << Counted::live << '\n'; //> 0
}
```

Различайте **выражение** `new` (нельзя перегрузить, вызывает конструктор) и **функцию** `operator new` (выдаёт память, можно перегрузить).

## Удаление через указатель на базовый класс

> [ub] Если у `Base` нет виртуального деструктора, то `delete` через `Base *` на объект `Derived` — неопределённое поведение: деструктор `Derived` не вызывается, а размер, передаваемый для освобождения памяти, неверный. Класс с виртуальными функциями должен иметь виртуальный (или защищённый невиртуальный) деструктор.

```cpp run
#include <iostream>
struct Base { virtual ~Base() { std::cout << "~Base\n"; } };
struct D : Base { ~D() override { std::cout << "~D\n"; } };
int main() {
    Base *p = new D;
    delete p;
    //> ~D
    //> ~Base
}
```

## delete this, delete nullptr, delete void*

- `delete nullptr` ничего не делает.
- `delete` для `void *` — неопределённое поведение: деструктор неизвестен.
- `delete` для указателя на неполный тип — неопределённое поведение, если у типа нетривиальный деструктор. Компилятор выдаст предупреждение. Именно так ломается Pimpl, если деструктор определён в заголовочном файле.
- `delete this` допустимо, если объект был создан через `new` и после этого к нему не обращаются.

## Что записать в конспект

- Два действия `new` и два действия `delete`.
- Таблица форм инициализации.
- Таблица пар выделения и освобождения памяти.
- Что происходит при исключении в конструкторе.
- Размещающий new: четыре требования.
- Схема вектора: сырая память плюс живые объекты.
- Выражение `new` против функции `operator new`.
- Когда нужен виртуальный деструктор.
