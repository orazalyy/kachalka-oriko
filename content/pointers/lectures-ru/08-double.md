# Указатель на указатель

## Зачем нужен второй уровень

1. Чтобы изменить чужой указатель внутри функции.
2. Чтобы работать с массивом указателей (`argv`, таблица строк).
3. Чтобы построить матрицу из отдельных строк.
4. Чтобы изменять связные структуры без особых случаев.
5. Чтобы сортировать адреса, не перемещая сами данные.

```mem
0x1000 | x  | 7      | int
0x2000 | p  | 0x1000 | int *
0x3000 | pp | 0x2000 | int **
```

`*pp` — это `p`, `**pp` — это `x`. `pp + 1` сдвигается на размер указателя, 8 байт.

## Владеющий выходной параметр (owning output)

```c run
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
// 0 on success, -1 when out of memory. The caller frees *out.
int dup_upper(const char *s, char **out) {
    size_t n = strlen(s);
    char *r = malloc(n + 1);
    if (!r) return -1;
    for (size_t i = 0; i < n; i++)
        r[i] = (char)(s[i] >= 'a' && s[i] <= 'z' ? s[i] - 32 : s[i]);
    r[n] = '\0';
    *out = r;             // written only on success
    return 0;
}
int main(void) {
    char *u = NULL;
    if (dup_upper("gym", &u) == 0) printf("%s\n", u); //> GYM
    free(u);
}
```

Связанная идиома — «освободить и обнулить» (free and null out): `void destroy(T **p) { if (p && *p) { free(*p); *p = NULL; } }`.

## Матрица из строк

```c run
#include <stdio.h>
#include <stdlib.h>
void free_matrix(int **m, size_t r) {
    if (!m) return;
    for (size_t i = 0; i < r; i++) free(m[i]);
    free(m);
}
int **make_matrix(size_t r, size_t c) {
    int **m = calloc(r, sizeof *m);          // null pointers in case of an error
    if (!m) return NULL;
    for (size_t i = 0; i < r; i++) {
        m[i] = calloc(c, sizeof **m);
        if (!m[i]) { free_matrix(m, r); return NULL; }
    }
    return m;
}
int main(void) {
    int **m = make_matrix(2, 3);
    m[1][2] = 8;
    int *t = m[0]; m[0] = m[1]; m[1] = t;    // swapping rows in O(1)
    printf("%d %d\n", m[0][2], m[1][2]);     //> 8 0
    free_matrix(m, 2);
}
```

```mem
m     | m[0] | 0x5000 | -> row 0
m + 8 | m[1] | 0x7000 | -> row 1
0x5000 | row 0 | 0 0 8 | separate block
0x7000 | row 1 | 0 0 0 | separate block
```

Порядок важен: выделять память сверху вниз, освобождать снизу вверх. После `free(m)` читать `m[i]` уже нельзя.

## Матрица в одном блоке

Строки идут подряд, а указатели на них лежат в начале того же блока. Один `malloc`, один `free`, данные лежат рядом в кэше.

```c run
#include <stdio.h>
#include <stdlib.h>
double **make(size_t r, size_t c) {
    size_t head = r * sizeof(double *);
    size_t a = _Alignof(double);
    head = (head + a - 1) / a * a;                    // data alignment
    double **m = malloc(head + r * c * sizeof(double));
    if (!m) return NULL;
    double *data = (double *)((char *)m + head);
    for (size_t i = 0; i < r; i++) m[i] = data + i * c;
    return m;
}
int main(void) {
    double **m = make(3, 4);
    m[2][3] = 1.5;
    printf("%.1f %td\n", m[2][3], m[1] - m[0]); //> 1.5 4
    free(m);
}
```

## Связные списки и трюк с int **

Обычное удаление узла требует отдельного случая для головы списка:

```c
struct node *prev = NULL, *cur = head;
while (cur) {
    if (cur->val == x) {
        if (prev) prev->next = cur->next;
        else      head = cur->next;     // special case
        ...
```

С двойным указателем этот случай исчезает. Мы идём не по узлам, а по **адресам указателей на узлы**: сначала `&head`, затем `&head->next` и так далее.

```c run
#include <stdio.h>
#include <stdlib.h>
struct node { int val; struct node *next; };

void push(struct node **head, int v) {
    struct node *n = malloc(sizeof *n);
    n->val = v;
    n->next = *head;
    *head = n;
}
void remove_all(struct node **head, int x) {
    struct node **pp = head;
    while (*pp) {
        struct node *cur = *pp;
        if (cur->val == x) {
            *pp = cur->next;     // rewrite the pointer that led here
            free(cur);           // do not move pp: a new node is already there
        } else {
            pp = &cur->next;
        }
    }
}
int main(void) {
    struct node *h = NULL;
    int v[] = {1, 2, 1, 3, 1};
    for (int i = 0; i < 5; i++) push(&h, v[i]);   // 1 3 1 2 1
    remove_all(&h, 1);
    for (struct node *p = h; p; p = p->next) printf("%d ", p->val);
    printf("\n"); //> 3 2
    while (h) { struct node *n = h->next; free(h); h = n; }
}
```

Вставка в отсортированный список следует той же схеме:

```c
void insert_sorted(struct node **pp, struct node *n) {
    while (*pp && (*pp)->val < n->val) pp = &(*pp)->next;
    n->next = *pp;
    *pp = n;
}
```

Порядок присваиваний принципиален: сначала `n->next`, затем `*pp`, иначе хвост будет потерян.

## Дерево поиска

```c run
#include <stdio.h>
#include <stdlib.h>
struct t { int key; struct t *l, *r; };
struct t **find(struct t **pp, int key) {           // the slot where the node is or should be
    while (*pp && (*pp)->key != key)
        pp = key < (*pp)->key ? &(*pp)->l : &(*pp)->r;
    return pp;
}
void insert(struct t **root, int key) {
    struct t **slot = find(root, key);
    if (!*slot) { *slot = calloc(1, sizeof **slot); (*slot)->key = key; }
}
void print(const struct t *x) { if (x) { print(x->l); printf("%d ", x->key); print(x->r); } }
void drop(struct t *x) { if (x) { drop(x->l); drop(x->r); free(x); } }
int main(void) {
    struct t *root = NULL;
    int v[] = {5, 2, 8, 1, 5};
    for (int i = 0; i < 5; i++) insert(&root, v[i]);
    print(root); printf("\n"); //> 1 2 5 8
    drop(root);
}
```

Одна функция, `find`, обслуживает поиск, вставку и удаление.

## Сортировка указателей

Когда элементы большие, сортируют массив указателей. Компаратор `qsort` получает указатели на **элементы массива**, а сами элементы являются указателями, поэтому внутри есть ещё один уровень:

```c run
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
int cmp(const void *a, const void *b) {
    const char *x = *(const char *const *)a;
    const char *y = *(const char *const *)b;
    return strcmp(x, y);
}
int main(void) {
    const char *w[] = {"pear", "apple", "fig"};
    qsort(w, 3, sizeof w[0], cmp);
    printf("%s %s %s\n", w[0], w[1], w[2]); //> apple fig pear
}
```

Ошибка `strcmp(a, b)` без разыменования компилируется молча: `void *` преобразуется к чему угодно.

## Три звёздочки и больше

`T ***` встречается, например, как выходной параметр для матрицы: `int make(int ***out, ...)`. Дальше двух уровней код читается плохо. Лучше определить структуру `struct matrix { size_t r, c; int **rows; };`.

## Что записать в конспект

- Пять случаев для `T **`.
- Порядок выделения и освобождения памяти для матрицы и обработка ошибки на полпути.
- Матрица в одном блоке: схема и выравнивание.
- `remove_all` с использованием `struct node **` по памяти, со схемой того, что именно перезаписывает `*pp = cur->next`.
- `find` для дерева, возвращающая слот (slot).
- Компаратор для массива строк и почему он разыменовывает указатель дважды.
