# Recursive descent parsing

## A grammar is a recursive definition

Arithmetic expressions are defined in terms of themselves: a parenthesized expression is a factor, and factors make up terms and expressions. A **grammar** writes this down as rules:

```
expr   = term   { ('+' | '-') term }
term   = factor { ('*' | '/') factor }
factor = number | '(' expr ')' | '-' factor
```

`{ ... }` means "repeat zero or more times". Each level binds tighter than the one above it: `*` is inside `term`, so `2 + 3 * 4` groups as `2 + (3 * 4)`. The repetition is a loop that combines left to right, so `8 - 3 - 2` is `(8 - 3) - 2`, which gives left associativity.

A **recursive descent parser** has one function per rule. Each function reads the part of the input its rule describes and returns its value. The position in the input is shared state: a global index or an index passed by reference.

## One function per rule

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

Points to notice:

- `expr` is declared before `factor` because `factor` calls it: the three functions are **mutually recursive**.
- `std::isdigit` takes an `int` that must be representable as `unsigned char` or `EOF`; casting a `char` first avoids UB for negative `char` values.
- C++ division truncates toward zero, so `-7/2` is `-3`. Here the unary minus binds to `7` first, then `/` divides.
- Every character is consumed once: the parser is O(n) for an input of length n.

## Evaluating versus building a tree

The parser above evaluates while it parses. Sometimes the expression must be evaluated many times (with different variable values) or transformed. Then the same functions return a tree instead of a number.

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

The printed parentheses make the grouping visible: `*` bound tighter and `+` grouped to the left.

## Handling errors

Real input can be malformed: `2+`, `(3`, `4)`, an empty string. A parser that blindly reads `s[pos]` past the end has UB. Two habits keep it safe:

- Write a `peek()` that returns `'\0'` at the end, and never index `s` directly.
- Write an `expect(c)` that checks the next character and reports an error otherwise. After parsing, check that the whole input was consumed.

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

Exceptions are a convenient way to abort from any depth of recursion at once. The alternative is an `ok` flag that every function checks after each call.

## Nested repetition: 3[a2[bc]]

Some formats compress text: `k[inner]` means `inner` repeated `k` times, and repetitions can nest. Decoding is a small grammar:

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

This expands the text, which is fine for small outputs. With `k` up to 10^9 and nesting, the decoded length can be 10^18: you cannot build it. Instead, compute the **length** of each part recursively (with saturation to avoid overflow), and answer "what is the p-th character" by descending into the right part and replacing p with p mod len(inner) inside a repetition. The structure of the code stays the same; only the return value changes from a string to a length.

## Nesting depth is stack depth

Every `(` in an expression adds three frames (`expr`, `term`, `factor`) to the stack. Input like `((((...1...))))` with 10^6 parentheses makes three million frames and crashes. Defenses:

| Approach | Cost |
|---|---|
| The statement bounds nesting (say 1000) | nothing to do |
| Count depth and reject input above a limit | one counter |
| Shunting-yard algorithm with explicit stacks | no recursion at all |

The shunting-yard algorithm keeps an operator stack and a value stack; it handles precedence by popping operators with higher or equal precedence before pushing a new one. It is the iterative twin of recursive descent, the same way an explicit stack replaces recursive DFS.

## What to put in your notes

- A grammar with one rule per precedence level; `{ }` repetition loops give left associativity.
- One function per rule, a shared position, forward declaration for mutual recursion.
- `std::isdigit((unsigned char)c)`; C++ division truncates toward zero.
- The same functions can evaluate directly or build a tree of `unique_ptr` nodes.
- `peek()` returning `'\0'` at the end, `expect(c)`, and a final "all input consumed" check; exceptions abort from any depth.
- `k[inner]` decoding: return a string for small outputs, a length (saturated) for huge ones, and find the p-th character with `p % len`.
- Each nesting level costs a few frames; bound the depth or switch to shunting-yard.
