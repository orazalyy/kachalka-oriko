# Разбор рекурсивным спуском

## Грамматика — это рекурсивное определение

Арифметические выражения определяются через самих себя: выражение в скобках — это множитель, а из множителей складываются слагаемые и выражения. **Грамматика** (grammar) записывает это в виде правил:

```
expr   = term   { ('+' | '-') term }
term   = factor { ('*' | '/') factor }
factor = number | '(' expr ')' | '-' factor
```

`{ ... }` означает «повторить ноль или больше раз». Каждый уровень связывает сильнее уровня над ним: `*` находится внутри `term`, поэтому `2 + 3 * 4` группируется как `2 + (3 * 4)`. Повторение — это цикл, объединяющий слева направо, поэтому `8 - 3 - 2` — это `(8 - 3) - 2`, то есть левая ассоциативность.

У **парсера рекурсивного спуска** (recursive descent parser) по одной функции на правило. Каждая функция читает ту часть входа, которую описывает её правило, и возвращает её значение. Позиция во входе — общее состояние: глобальный индекс или индекс, переданный по ссылке.

## Одна функция на правило

```cpp run
#include <cctype>
#include <iostream>
#include <string>

std::string s;
std::size_t pos = 0;

long long expr();

long long factor() {
    if (s[pos] == '-') { pos++; return -factor(); }
    if (s[pos] == '(') {
        pos++;                     // '('
        long long v = expr();
        pos++;                     // ')'
        return v;
    }
    long long v = 0;
    while (pos < s.size() && std::isdigit((unsigned char)s[pos])) v = v * 10 + (s[pos++] - '0');
    return v;
}

long long term() {
    long long v = factor();
    while (pos < s.size() && (s[pos] == '*' || s[pos] == '/')) {
        char op = s[pos++];
        long long r = factor();
        v = op == '*' ? v * r : v / r;
    }
    return v;
}

long long expr() {
    long long v = term();
    while (pos < s.size() && (s[pos] == '+' || s[pos] == '-')) {
        char op = s[pos++];
        long long r = term();
        v = op == '+' ? v + r : v - r;
    }
    return v;
}

long long eval(const std::string& text) { s = text; pos = 0; return expr(); }

int main() {
    std::cout << eval("2+3*4") << '\n';        //> 14
    std::cout << eval("8-3-2") << '\n';        //> 3
    std::cout << eval("(1+2)*-(3-7)") << '\n'; //> 12
    std::cout << eval("-7/2") << '\n';         //> -3
}
```

На что обратить внимание:

- `expr` объявлена до `factor`, потому что `factor` её вызывает: три функции **взаимно рекурсивны**.
- `std::isdigit` принимает `int`, который должен быть представим как `unsigned char` или `EOF`; предварительное приведение `char` избавляет от неопределённого поведения для отрицательных значений `char`.
- Деление в C++ отбрасывает дробную часть в сторону нуля, поэтому `-7/2` равно `-3`. Здесь унарный минус сначала применяется к `7`, а затем делит `/`.
- Каждый символ читается один раз: парсер работает за O(n) на входе длины n.

## Вычисление или построение дерева

Парсер выше вычисляет прямо во время разбора. Иногда выражение нужно вычислять много раз (с разными значениями переменных) или преобразовывать. Тогда те же функции возвращают дерево вместо числа.

```cpp run
#include <iostream>
#include <memory>
#include <string>

struct Node {
    char op;                         // '#' for a number
    long long val = 0;
    std::unique_ptr<Node> l, r;
};
using P = std::unique_ptr<Node>;

std::string s;
std::size_t pos = 0;

P leaf(long long v) { auto n = std::make_unique<Node>(); n->op = '#'; n->val = v; return n; }
P join(char op, P a, P b) { auto n = std::make_unique<Node>(); n->op = op; n->l = std::move(a); n->r = std::move(b); return n; }

P sum();
P atom() {
    if (s[pos] == '(') { pos++; P v = sum(); pos++; return v; }
    long long v = 0;
    while (pos < s.size() && isdigit((unsigned char)s[pos])) v = v * 10 + (s[pos++] - '0');
    return leaf(v);
}
P product() {
    P v = atom();
    while (pos < s.size() && s[pos] == '*') { pos++; v = join('*', std::move(v), atom()); }
    return v;
}
P sum() {
    P v = product();
    while (pos < s.size() && s[pos] == '+') { pos++; v = join('+', std::move(v), product()); }
    return v;
}

void print(const Node* n) {      // fully parenthesized form
    if (n->op == '#') { std::cout << n->val; return; }
    std::cout << '('; print(n->l.get()); std::cout << n->op; print(n->r.get()); std::cout << ')';
}

int main() {
    s = "1+2*3+4";
    P t = sum();
    print(t.get());
    std::cout << '\n'; //> ((1+(2*3))+4)
}
```

Напечатанные скобки делают группировку видимой: `*` связывает сильнее, а `+` группируется влево.

## Обработка ошибок

Реальный вход может быть некорректным: `2+`, `(3`, `4)`, пустая строка. Парсер, который вслепую читает `s[pos]` за концом, получает неопределённое поведение. Две привычки делают его безопасным:

- Напишите `peek()`, который в конце возвращает `'\0'`, и никогда не индексируйте `s` напрямую.
- Напишите `expect(c)`, который проверяет следующий символ и иначе сообщает об ошибке. После разбора проверьте, что весь вход прочитан.

```cpp run
#include <iostream>
#include <stdexcept>
#include <string>

std::string s;
std::size_t pos;

char peek() { return pos < s.size() ? s[pos] : '\0'; }
void expect(char c) {
    if (peek() != c) throw std::runtime_error(std::string("expected '") + c + "' at " + std::to_string(pos));
    pos++;
}

int depth();
int item() {                     // item = 'x' | '[' depth-list ']'
    if (peek() == 'x') { pos++; return 0; }
    expect('[');
    int d = 0;
    if (peek() != ']') {
        d = depth();
        while (peek() == ',') { pos++; d = std::max(d, depth()); }
    }
    expect(']');
    return d + 1;
}
int depth() { return item(); }

void check(const std::string& text) {
    s = text; pos = 0;
    try {
        int d = item();
        if (pos != s.size()) throw std::runtime_error("extra input at " + std::to_string(pos));
        std::cout << "depth " << d << '\n';
    } catch (const std::exception& e) {
        std::cout << "error: " << e.what() << '\n';
    }
}

int main() {
    check("[x,[x,[]],x]"); //> depth 3
    check("[x,[x]");       //> error: expected ']' at 6
    check("[x]]");         //> error: extra input at 3
}
```

Исключения — удобный способ разом выйти с любой глубины рекурсии. Альтернатива — флаг `ok`, который каждая функция проверяет после каждого вызова.

## Вложенные повторения: 3[a2[bc]]

Некоторые форматы сжимают текст: `k[inner]` означает `inner`, повторённое `k` раз, и повторения могут быть вложенными. Распаковка — маленькая грамматика:

```
seq  = { letter | number '[' seq ']' }
```

```cpp run
#include <iostream>
#include <string>

std::string s;
std::size_t pos = 0;

std::string seq() {
    std::string out;
    while (pos < s.size() && s[pos] != ']') {
        if (isalpha((unsigned char)s[pos])) { out += s[pos++]; continue; }
        long long k = 0;
        while (isdigit((unsigned char)s[pos])) k = k * 10 + (s[pos++] - '0');
        pos++;                                   // '['
        std::string inner = seq();
        pos++;                                   // ']'
        for (long long i = 0; i < k; i++) out += inner;
    }
    return out;
}

int main() {
    s = "3[a2[bc]]x";
    std::cout << seq() << '\n'; //> abcbcabcbcabcbcx
}
```

Это разворачивает текст, что годится для небольших выходов. При `k` до 10^9 и вложенности распакованная длина может быть 10^18: её не построить. Вместо этого рекурсивно вычислите **длину** каждой части (с насыщением, чтобы избежать переполнения) и отвечайте на вопрос «какой символ стоит на позиции p», спускаясь в нужную часть и заменяя внутри повторения p на p mod len(inner). Структура кода остаётся той же; меняется только возвращаемое значение — длина вместо строки.

## Глубина вложенности — это глубина стека

Каждая `(` в выражении добавляет на стек три кадра (`expr`, `term`, `factor`). Вход вроде `((((...1...))))` с 10^6 скобками даёт три миллиона кадров и падает. Защита:

| Подход | Цена |
|---|---|
| Условие ограничивает вложенность (скажем, 1000) | ничего делать не нужно |
| Считать глубину и отвергать вход выше предела | один счётчик |
| Алгоритм сортировочной станции с явными стеками | никакой рекурсии |

Алгоритм сортировочной станции (shunting-yard) хранит стек операторов и стек значений; приоритет он учитывает, снимая операторы с большим или равным приоритетом перед тем, как положить новый. Это итеративный двойник рекурсивного спуска — так же, как явный стек заменяет рекурсивный DFS.

## Что записать в конспект

- Грамматика с одним правилом на уровень приоритета; циклы повторения `{ }` дают левую ассоциативность.
- Одна функция на правило, общая позиция, предварительное объявление для взаимной рекурсии.
- `std::isdigit((unsigned char)c)`; деление в C++ отбрасывает дробную часть к нулю.
- Те же функции могут вычислять сразу или строить дерево из узлов `unique_ptr`.
- `peek()`, возвращающий `'\0'` в конце, `expect(c)` и финальная проверка «весь вход прочитан»; исключения выходят с любой глубины.
- Распаковка `k[inner]`: для маленьких выходов возвращать строку, для огромных — длину (с насыщением), а p-й символ искать через `p % len`.
- Каждый уровень вложенности стоит нескольких кадров; ограничьте глубину или перейдите на сортировочную станцию.
