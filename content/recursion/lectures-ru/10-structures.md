# Рекурсия на списках и деревьях

## Рекурсивные данные — рекурсивный код

Связный список — это либо пустой список, либо узел, за которым идёт список. Двоичное дерево — либо пустое, либо узел с двумя поддеревьями. Когда данные определены рекурсивно, естественный код тоже рекурсивен: обработать пустой случай, обработать один узел, уйти в рекурсию по частям.

В C++ узел владеет своими детьми через `std::unique_ptr`. Уничтожение корня уничтожает всю структуру, и нет ни утечек, ни двойного освобождения.

```cpp run
#include <iostream>
#include <memory>

struct Node {
    int val;
    std::unique_ptr<Node> next;
};

int length(const Node* p) { return p ? 1 + length(p->next.get()) : 0; }
long long sum(const Node* p) { return p ? p->val + sum(p->next.get()) : 0; }

int main() {
    std::unique_ptr<Node> head;
    for (int v : {5, 4, 3, 2, 1}) head = std::make_unique<Node>(Node{v, std::move(head)});
    std::cout << length(head.get()) << ' ' << sum(head.get()) << '\n'; //> 5 15
}
```

Функции принимают обычный `const Node*`: они только смотрят на список и не владеют им. Передача `const std::unique_ptr<Node>&` тоже сработала бы, но простой указатель — общепринятый тип «наблюдателя», и пустой случай превращается в простую проверку `nullptr`.

Каждый рекурсивный вызов выше спускается на один узел, поэтому глубина равна длине списка. Для списка из миллиона узлов это миллион кадров: рекурсия по длинным спискам в C++ — плохая идея. Цикл делает то же самое с O(1) стека.

## Двоичные деревья: размер, высота, обходы

```cpp run
#include <algorithm>
#include <iostream>
#include <memory>

struct T {
    int key;
    std::unique_ptr<T> l, r;
    T(int k) : key(k) {}
};

int size(const T* t) { return t ? 1 + size(t->l.get()) + size(t->r.get()) : 0; }
int height(const T* t) { return t ? 1 + std::max(height(t->l.get()), height(t->r.get())) : 0; }

void pre(const T* t)  { if (!t) return; std::cout << t->key << ' '; pre(t->l.get()); pre(t->r.get()); }
void in(const T* t)   { if (!t) return; in(t->l.get()); std::cout << t->key << ' '; in(t->r.get()); }
void post(const T* t) { if (!t) return; post(t->l.get()); post(t->r.get()); std::cout << t->key << ' '; }

int main() {
    //        4
    //      2   6
    //     1 3   7
    auto root = std::make_unique<T>(4);
    root->l = std::make_unique<T>(2);
    root->r = std::make_unique<T>(6);
    root->l->l = std::make_unique<T>(1);
    root->l->r = std::make_unique<T>(3);
    root->r->r = std::make_unique<T>(7);
    std::cout << size(root.get()) << ' ' << height(root.get()) << '\n'; //> 6 3
    pre(root.get());  std::cout << '\n'; //> 4 2 1 3 6 7
    in(root.get());   std::cout << '\n'; //> 1 2 3 4 6 7
    post(root.get()); std::cout << '\n'; //> 1 3 2 7 6 4
}
```

Три обхода отличаются только тем, где обрабатывается сам узел: до детей (прямой порядок, preorder), между ними (симметричный, inorder) или после них (обратный, postorder). Симметричный обход двоичного дерева поиска посещает ключи в отсортированном порядке. Обратный порядок — это порядок, в котором узел можно освободить или вычислить после его детей, как в дереве выражения.

Каждая функция посещает каждый узел один раз: O(n) времени. Глубина стека равна **высоте** дерева: O(log n) для сбалансированного дерева, но O(n) для вырожденного, похожего на список.

## Возврат двух значений: диаметр

Диаметр — самый длинный путь между любыми двумя узлами, считая в рёбрах. В каждом узле самый длинный путь через него равен `height(left) + height(right)`. Вычисление высот отдельно в каждом узле стоит O(n^2) на цепочке. Вместо этого одна функция возвращает высоту и попутно обновляет лучший диаметр.

```cpp run
#include <algorithm>
#include <iostream>
#include <memory>

struct T {
    std::unique_ptr<T> l, r;
};

int best = 0;
int depth(const T* t) {                      // height in nodes
    if (!t) return 0;
    int a = depth(t->l.get()), b = depth(t->r.get());
    best = std::max(best, a + b);            // path through t, in edges
    return 1 + std::max(a, b);
}

int main() {
    auto root = std::make_unique<T>();
    root->l = std::make_unique<T>();
    root->l->l = std::make_unique<T>();
    root->l->r = std::make_unique<T>();
    root->l->r->r = std::make_unique<T>();
    root->r = std::make_unique<T>();
    std::cout << depth(root.get()) << ' ' << best << '\n'; //> 4 4
}
```

Глобальная `best` — самый простой способ вернуть второе значение. Варианты без глобальных переменных: вернуть `std::pair<int,int>` или маленькую структуру `{height, diameter}` либо передать `int& best` параметром.

## Построение дерева по двум обходам

Один прямой обход дерево не определяет, а прямой плюс симметричный (при различных ключах) — определяют. Первый ключ прямого обхода — корень; его позиция в симметричном обходе делит последовательность на левое и правое поддеревья; их размеры так же делят остаток прямого обхода.

```cpp run
#include <iostream>
#include <unordered_map>
#include <vector>

std::vector<int> pre, in, out;
std::unordered_map<int, int> where;   // key -> position in inorder

// subtree whose preorder starts at p and whose inorder is in[lo, hi)
void build(int p, int lo, int hi) {
    if (lo >= hi) return;
    int root = pre[p], m = where[root], leftSize = m - lo;
    build(p + 1, lo, m);
    build(p + 1 + leftSize, m + 1, hi);
    out.push_back(root);              // postorder
}

int main() {
    pre = {4, 2, 1, 3, 6, 7};
    in = {1, 2, 3, 4, 6, 7};
    for (int i = 0; i < (int)in.size(); i++) where[in[i]] = i;
    build(0, 0, (int)in.size());
    for (int x : out) std::cout << x << ' ';
    std::cout << '\n'; //> 1 3 2 7 6 4
}
```

O(n) получается благодаря отображению ключа в позицию симметричного обхода. Линейный поиск корня в `in[lo, hi)` даёт O(n^2) на дереве-цепочке: 2 · 10^5 узлов потребовали бы 2 · 10^10 шагов.

## Ловушка рекурсивного деструктора

`std::unique_ptr` уничтожает свой объект, чей член `next` уничтожает следующий объект, и так далее. Для списка это рекурсия глубиной во весь список, спрятанная в деструкторе, который сгенерировал компилятор.

```cpp run ub
#include <memory>

struct Node {
    std::unique_ptr<Node> next;
};

int main() {
    std::unique_ptr<Node> head;
    for (int i = 0; i < 1000000; i++) {
        auto n = std::make_unique<Node>();
        n->next = std::move(head);
        head = std::move(n);
    }
}   // head goes out of scope: one million nested destructor calls
```

Под ASan эта программа падает с переполнением стека на закрывающей скобке, хотя видимой рекурсии в ней нет. Исправление — деструктор, который отцепляет узлы в цикле, так что каждый узел уничтожается, когда его `next` уже пуст:

```cpp run
#include <iostream>
#include <memory>

struct Node {
    std::unique_ptr<Node> next;
};

struct List {
    std::unique_ptr<Node> head;
    ~List() {
        while (head) head = std::move(head->next);  // destroys one node per step
    }
};

int main() {
    List l;
    for (int i = 0; i < 1000000; i++) {
        auto n = std::make_unique<Node>();
        n->next = std::move(l.head);
        l.head = std::move(n);
    }
    std::cout << "built\n"; //> built
}
```

`head = std::move(head->next)` сначала забирает хвост из старого узла, а затем уничтожает старый узел, чей `next` теперь пуст. Та же проблема есть у вырожденных деревьев; итеративное исправление там использует явный стек или при уничтожении поворотами вытягивает дерево в список.

## Глубина на вырожденных входах

Двоичное дерево поиска, построенное из отсортированных ключей, — это цепочка. Любая рекурсивная операция на нём уходит на n кадров в глубину.

| Форма дерева | n = 10^3 | n = 10^5 | n = 10^6 |
|---|---|---|---|
| Сбалансированное (высота ≈ log2 n) | 10 | 17 | 20 |
| Случайный порядок вставки (высота в среднем ≈ 3 log2 n) | около 25 | около 40 | около 50 |
| Вставка по возрастанию (цепочка) | 1 000 | 100 000 | 1 000 000 |

С кадрами по 50–100 байт глубина 10^5 помещается в стек 8 МБ, а 10^6 — нет. Под ASan кадры в несколько раз больше. Если условие задачи не ограничивает высоту, рассчитывайте на худшее и используйте цикл или явный стек.

## Что записать в конспект

- Рекурсивные данные (список, дерево) дают рекурсивный код: пустой случай, один узел, рекурсия по частям.
- Дети принадлежат `std::unique_ptr`; функции наблюдают через `const Node*`.
- Прямой, симметричный и обратный порядки отличаются местом обработки узла; симметричный обход BST отсортирован.
- O(n) времени; глубина стека равна высоте, а у цепочки это n.
- Диаметр за один проход: возвращать высоту, обновлять `best = max(best, hl + hr)`.
- Построение по прямому и симметричному обходам с отображением ключа в позицию: O(n); линейный поиск — O(n^2).
- Длинная цепочка `unique_ptr` переполняет стек в деструкторе; отцепляйте в цикле: `while (head) head = std::move(head->next);`.
