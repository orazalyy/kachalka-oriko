# Указатели на структуры и объекты

## Оператор ->

`p->x` — это `(*p).x`. Скобки нужны, потому что точка связывает сильнее, чем звёздочка.

```c run
#include <stdio.h>
struct point { int x, y; };
int main(void) {
    struct point a = {1, 2}, *p = &a;
    p->x += 10;
    (*p).y++;
    int *py = &p->y;         // address of a field: &(p->y)
    *py *= 5;
    printf("%d %d\n", a.x, a.y); //> 11 15
    printf("%d\n", ++p->x);  //> 12
}
```

Приоритет: `++p->x` — это `++(p->x)`; `(++p)->x` сдвигает указатель; `*p->s` — это `*(p->s)`; `p->s++` — это `(p->s)++`.

## Неполные типы и ссылки на себя

Структура не может содержать саму себя (её размер был бы бесконечным), но может содержать указатель на себя: размер указателя известен.

```c
struct node {
    int val;
    struct node *next;       // at this point struct node is an incomplete type
};
struct a; struct b;          // mutual references
struct a { struct b *pb; };
struct b { struct a *pa; };
```

С неполным типом (incomplete type) можно объявлять указатель и передавать его. Нельзя использовать `sizeof`, разыменовывать, обращаться к полям или выполнять арифметику указателей.

## Непрозрачный указатель (opaque pointer)

Приём инкапсуляции в C: в заголовочном файле есть только объявление, а определение скрыто в файле `.c`.

```c
// stack.h
typedef struct stack stack;
stack *stack_new(void);
void   stack_push(stack *, int);
int    stack_pop(stack *);
void   stack_free(stack *);
```

Пользователь не видит полей и не может создать объект на стеке. Реализацию можно менять без перекомпиляции использующего её кода. Аналогично устроен `FILE *`. В C++ это Pimpl: `std::unique_ptr<Impl>` с деструктором, определённым в `.cpp`, где `Impl` является полным типом.

## Односвязный список

```c run
#include <stdio.h>
#include <stdlib.h>
struct node { int val; struct node *next; };
struct node *reverse(struct node *head) {
    struct node *prev = NULL;
    while (head) {
        struct node *next = head->next;  // 1. remember
        head->next = prev;               // 2. turn around
        prev = head;                     // 3. advance prev
        head = next;                     // 4. advance head
    }
    return prev;
}
int main(void) {
    struct node c = {3, NULL}, b = {2, &c}, a = {1, &b};
    for (struct node *p = reverse(&a); p; p = p->next) printf("%d ", p->val);
    printf("\n"); //> 3 2 1
}
```

Обход с освобождением памяти: следующий адрес нужно прочитать **до** `free`.

```c
while (p) { struct node *next = p->next; free(p); p = next; }
for (; p; p = p->next) free(p);   // bug: read after free
```

Быстрый и медленный указатели находят середину и цикл (алгоритм Флойда):

```c run
#include <stdio.h>
struct node { int val; struct node *next; };
struct node *cycle_start(struct node *h) {
    struct node *slow = h, *fast = h;
    while (fast && fast->next) {
        slow = slow->next;
        fast = fast->next->next;
        if (slow == fast) {                 // met inside the cycle
            for (slow = h; slow != fast; slow = slow->next) fast = fast->next;
            return slow;
        }
    }
    return NULL;
}
int main(void) {
    struct node n[5];
    for (int i = 0; i < 5; i++) n[i] = (struct node){i, i < 4 ? &n[i + 1] : &n[2]};
    printf("%d\n", cycle_start(n)->val); //> 2
}
```

## Двусвязный список со сторожевым узлом (sentinel)

Сторожевой узел замыкает список в кольцо. Особых случаев для «первого» и «последнего» элементов нет.

```c run
#include <stdio.h>
struct link { struct link *prev, *next; };
static void init(struct link *s) { s->prev = s->next = s; }
static void insert_after(struct link *pos, struct link *n) {
    n->prev = pos; n->next = pos->next;
    pos->next->prev = n;
    pos->next = n;
}
static void unlink_node(struct link *n) {
    n->prev->next = n->next;
    n->next->prev = n->prev;
}
int main(void) {
    struct link s, a, b;
    init(&s); insert_after(&s, &a); insert_after(&a, &b);
    unlink_node(&a);
    printf("%d %d\n", s.next == &b, b.prev == &s); //> 1 1
}
```

## Интрузивные списки (intrusive lists) и container_of

Вместо схемы «узел хранит данные» сами данные хранят узел. По адресу поля мы находим адрес структуры, вычитая смещение (offset).

```c run
#include <stdio.h>
#include <stddef.h>
#define container_of(ptr, type, member) \
    ((type *)((char *)(ptr) - offsetof(type, member)))
struct link { struct link *next; };
struct task { int id; struct link by_time; struct link by_prio; };
int main(void) {
    struct task t = {42, {NULL}, {NULL}};
    struct link *l = &t.by_prio;
    struct task *back = container_of(l, struct task, by_prio);
    printf("%d\n", back->id); //> 42
}
```

Преимущества: ноль лишних выделений памяти, объект может находиться сразу в нескольких списках, удаление за O(1) без поиска. Так устроено ядро Linux (`list_head`).

## Глубокое и поверхностное копирование

Присваивание структуры копирует её поля. Если поле — владеющий указатель, у одного блока памяти оказывается два владельца.

```c run ub
#include <stdlib.h>
#include <string.h>
struct str { char *s; };
int main(void) {
    struct str a = {malloc(8)};
    strcpy(a.s, "gym");
    struct str b = a;      // the address was copied, not the text
    free(a.s);
    free(b.s);             // second free of the same block
}
```

В C++ из этого следует **правило пяти**: если класс сам владеет ресурсом, ему нужны деструктор, конструкторы и операторы присваивания для копирования и перемещения. **Правило нуля**: лучше встраивать готовые владеющие типы (`vector`, `unique_ptr`) и не писать ничего.

```cpp run
#include <algorithm>
#include <cstddef>
#include <iostream>
#include <utility>
class Buf {
    std::size_t n_ = 0;
    int *p_ = nullptr;
public:
    explicit Buf(std::size_t n) : n_(n), p_(new int[n]()) {}
    ~Buf() { delete[] p_; }
    Buf(const Buf &o) : n_(o.n_), p_(new int[o.n_]) { std::copy(o.p_, o.p_ + n_, p_); }
    Buf(Buf &&o) noexcept : n_(std::exchange(o.n_, 0)), p_(std::exchange(o.p_, nullptr)) {}
    Buf &operator=(Buf o) noexcept { std::swap(n_, o.n_); std::swap(p_, o.p_); return *this; }
    int &operator[](std::size_t i) { return p_[i]; }
    std::size_t size() const { return n_; }
};
int main() {
    Buf a(3); a[0] = 5;
    Buf b = a; b[0] = 9;
    Buf c = std::move(a);
    std::cout << c[0] << ' ' << b[0] << ' ' << a.size() << '\n'; //> 5 9 0
}
```

Присваивание по значению (copy-and-swap) заменяет сразу и копирующее, и перемещающее присваивание и безопасно при самоприсваивании.

## this

Внутри нестатического метода `this` — это указатель на объект, prvalue типа `T *` (`const T *` в методе `const`). Присваивать в `this` нельзя. Вызов метода через нулевой указатель — неопределённое поведение (UB), даже если метод не обращается к полям: компилятор может удалить проверку `if (!this)`.

## Полиморфизм и срезка (slicing)

Виртуальный вызов работает только через указатель или ссылку. Передача по значению **срезает** часть производного класса.

```cpp run
#include <iostream>
#include <memory>
#include <vector>
struct Animal { virtual ~Animal() = default; virtual const char *say() const { return "..."; } };
struct Dog : Animal { const char *say() const override { return "woof"; } };
void by_value(Animal a) { std::cout << a.say() << '\n'; }
void by_ref(const Animal &a) { std::cout << a.say() << '\n'; }
int main() {
    Dog d;
    by_value(d); //> ...
    by_ref(d);   //> woof
    std::vector<std::unique_ptr<Animal>> zoo;
    zoo.push_back(std::make_unique<Dog>());
    std::cout << zoo[0]->say() << '\n'; //> woof
}
```

> [ub] По массиву `Derived` нельзя проходить через `Base *`: `p + 1` сдвигается на `sizeof(Base)`, а не на `sizeof(Derived)`. Компилятор не выдаст предупреждения.

## Указатели на элементы контейнеров

| Контейнер | Когда указатели на элементы становятся недействительными |
|---|---|
| `vector`, `string` | при переаллокации, при вставке и удалении перед элементом |
| `deque` | указатели переживают вставку в концы, итераторы — нет |
| `list`, `forward_list` | только при удалении самого элемента |
| `map`, `set` | только при удалении самого элемента |
| `unordered_map` | указатели переживают рехеширование (rehash), итераторы — нет |

```cpp run ub
#include <iostream>
#include <vector>
int main() {
    std::vector<int> v{1, 2, 3};
    int *p = &v[0];
    v.resize(1000);          // reallocation
    std::cout << *p << '\n'; // reads freed memory
}
```

## Что записать в конспект

- Приоритет `->`, `*`, `++` на четырёх примерах.
- Что можно делать с неполным типом; непрозрачный указатель.
- `reverse` шаг за шагом со схемой.
- Сторожевой узел в двусвязном списке: четыре присваивания при вставке в правильном порядке.
- `container_of`: вывести формулу.
- Правила пяти и нуля, copy-and-swap.
- Срезка; почему по массиву Derived нельзя проходить через указатели Base.
- Таблица инвалидации.
