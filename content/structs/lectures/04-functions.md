# Structures and functions

## Passing by value vs by pointer

Passing a structure by value copies its contents to the callee. Modifying the parameter changes only the local copy, never the caller's object. Passing a pointer (in C or C++) or a reference (in C++) shares the original object and avoids copying large structures.

```c run
#include <stdio.h>
struct vec2 { int x, y; };
void move_val(struct vec2 v, int dx) { v.x += dx; }
void move_ptr(struct vec2 *v, int dx) { v->x += dx; }
int dot(const struct vec2 *a, const struct vec2 *b) {
    return a->x * b->x + a->y * b->y;
}
int main(void) {
    struct vec2 p = {3, 4};
    move_val(p, 10);
    printf("%d\n", p.x);         //> 3
    move_ptr(&p, 10);
    printf("%d\n", p.x);         //> 13
    printf("%d\n", dot(&p, &p)); //> 185
}
```

> [cpp] In C++, prefer `const T &` over `T` for large or non-trivial structures. For small trivial structures up to 16 bytes, passing by value often beats `const T &` because the fields stay in registers with no pointer indirection.

## const parameters

A top-level `const` on a by-value parameter (`void f(const struct vec2 v)`) prevents `f` from modifying its own local copy. In both C and C++, top-level `const` on a parameter is ignored in the function's type, so a declaration without `const` matches a definition with `const`:

```c
void draw(struct vec2 p);
void draw(const struct vec2 p) { /* p cannot be reassigned here */ }
```

By contrast, `const struct vec2 *p` (or `const vec2 &p` in C++) forbids writing through `p`. It is an interface contract, not an immutability proof: another non-`const` pointer in the program can still alias `*p`. Unless `restrict` (in C) proves no aliasing, the compiler must still reload `*p` across writes to other pointers of compatible type.

## System V AMD64 classification

On x86-64 Linux (System V AMD64 ABI), GCC does not push every by-value structure onto the stack. Each structure is split into 8-byte chunks (*eightbytes*) and classified:

- **INTEGER**: integral types, pointers, `_Bool`/`bool`, enumerations. Passed in `%rdi`, `%rsi`, `%rdx`, `%rcx`, `%r8`, `%r9`; returned in `%rax`, `%rdx`.
- **SSE**: `float`, `double`. Passed in `%xmm0`–`%xmm7`; returned in `%xmm0`, `%xmm1`.
- **MEMORY**: passed on the caller's stack and returned via a hidden pointer.

**The 16-byte rule**: any structure larger than 16 bytes (more than two eightbytes) or with unaligned fields is classified as `MEMORY`. When an eightbyte mixes fields of different kinds, `INTEGER` overrides `SSE`.

| Struct fields | Size | Eightbyte classes | Passing | Returning |
|---|---|---|---|---|
| `{ int a, b; }` | 8 | `INTEGER` | `%rdi` | `%rax` |
| `{ double x, y; }` | 16 | `SSE`, `SSE` | `%xmm0`, `%xmm1` | `%xmm0`, `%xmm1` |
| `{ int a; double b; }` | 16 | `INTEGER`, `SSE` | `%rdi`, `%xmm0` | `%rax`, `%xmm0` |
| `{ int a; float b; }` | 8 | `INTEGER` | `%rdi` | `%rax` |
| `{ long a, b, c; }` | 24 | `MEMORY` | stack | `sret` in `%rdi` |

> [cpp] Under the Itanium C++ ABI on x86-64 Linux, any type with a **non-trivial copy constructor, move constructor, or destructor** is passed by **invisible reference**, regardless of size. It is not classified as `MEMORY` (a `MEMORY` argument is copied onto the stack): the caller builds a temporary and passes its address like an ordinary pointer argument, in `%rdi`–`%r9` or on the stack when those are used up. When returned, it uses `sret`, like a `MEMORY` return.

## The hidden sret pointer

When a function returns a `MEMORY`-class structure, the caller allocates space for the result in its own stack frame and passes the address of that buffer as a hidden first argument, `sret`, in `%rdi`. Explicit integer and pointer parameters shift right by one register (`%rsi`, `%rdx`, ..., and the sixth goes to the stack); `float` and `double` parameters still start at `%xmm0`. The callee writes the result directly into `*sret` and returns `sret` in `%rax`.

```mem
stack 0x7ffd1040 | caller buffer | 24 bytes   | reserved in the caller frame
register         | %rdi          | 0x7ffd1040 | hidden sret pointer -> buffer
register         | %rsi          | 42         | first explicit argument, shifted by one
register         | %rax          | 0x7ffd1040 | on return: the sret pointer again
```

This means returning a 24-byte structure does not copy the 24 bytes twice. The callee constructs the return value directly inside the caller's destination slot.

## Returning structs and copy elision

In C, all structures are trivial: returning a structure copies bytes into registers or writes into `*sret`, with no constructors or destructors to run or elide.

In C++17 and C++20, returning a prvalue (`return Type{...};`) triggers **guaranteed copy elision**. The prvalue is not a temporary object that gets copied; it initializes the caller's target object directly. This works even when copy and move constructors are deleted.

```cpp run
#include <iostream>
struct Token {
    int id;
    explicit Token(int i) : id(i) {}
    Token(const Token &) = delete;
    Token(Token &&) = delete;
};
Token make_token(int i) {
    return Token{i};
}
int main() {
    Token t = make_token(42);
    std::cout << t.id << '\n'; //> 42
}
```

Returning a named local variable (`Token t{i}; return t;`) is **NRVO** (Named Return Value Optimization). GCC usually constructs `t` directly in the caller's slot when all return paths return the same variable, but C++ does not guarantee NRVO. Because elision is optional there, `Token` still needs an accessible, non-deleted copy or move constructor to compile.

## Result structs instead of out-parameters

C APIs often use out-parameters (`void divmod(int a, int b, int *q, int *r)`). That forces the caller to declare uninitialized variables, take their addresses, and spill values to memory. It also creates aliasing hazards: if the compiler cannot prove `q != r` and neither aliases another pointer, it must reload values instead of keeping them in registers.

Returning a small result structure keeps the outputs in `%rax`/`%rdx` and eliminates aliasing.

```c run
#include <stdio.h>
struct div_res { int q, r, ok; };
struct div_res safe_div(int a, int b) {
    if (b == 0) return (struct div_res){0, 0, 0};
    return (struct div_res){a / b, a % b, 1};
}
int main(void) {
    struct div_res r1 = safe_div(17, 5);
    struct div_res r2 = safe_div(17, 0);
    printf("%d %d %d\n", r1.ok, r1.q, r1.r); //> 1 3 2
    printf("%d\n", r2.ok);                   //> 0
}
```

> [cpp] C++20 structured bindings unpack a result structure cleanly at the call site: `auto [q, r, ok] = safe_div(17, 5);`.

## Error handling with struct results

In C, returning a structure `{ value, err }` or `{ value, ok }` avoids overloaded sentinel values like `-1` or `NULL` when every bit pattern of the payload can be valid. The caller checks `.ok` or `.err == 0` before reading `.value`.

In C++20, `std::optional<T>` handles functions that may return no value without needing a separate `ok` flag. When callers need an error code or message alongside a missing value, use a result structure `{ T value; Err err; }` (C++23 adds `std::expected<T, E>` for the same pattern).

## Named arguments and options structs

Neither C nor C++ has native named function arguments, but designated initializers on an options structure emulate them. C and C++20 differ sharply in what designated initializers allow:

| Feature | C17 / C23 | C++20 |
|---|---|---|
| Out-of-order designators | Allowed | Compile error (must match declaration order) |
| Nested designators (`.a.b = 1`) | Allowed | Compile error |
| Array designators (`.a[2] = 1`) | Allowed | Compile error |
| Mix positional and designated | Allowed | Compile error |
| Default values for omitted fields | Zero-initialized | Default member initializers, else value-initialized (`{}`) |

In C, design the options structure so `0` and `NULL` mean "use default", and wrap the function in a variadic macro with a compound literal:

```c run
#include <stdio.h>
struct conn_opts {
    const char *host;
    int port;
    int timeout_ms;
};
static void connect_impl(struct conn_opts o) {
    const char *host = o.host ? o.host : "127.0.0.1";
    int port = o.port ? o.port : 8080;
    int timeout = o.timeout_ms ? o.timeout_ms : 1000;
    printf("%s:%d (%dms)\n", host, port, timeout);
}
#define connect_to(...) connect_impl((struct conn_opts){ __VA_ARGS__ })
int main(void) {
    connect_to(.port = 443);                           //> 127.0.0.1:443 (1000ms)
    connect_to(.timeout_ms = 250, .host = "db.local"); //> db.local:8080 (250ms)
}
```

In C17, an empty brace initializer `{}` is a GNU extension; standard C17 requires at least `{0}` inside the braces. C23 standardizes `{}` for zero-initialization, so a zero-argument `connect_to()` is portable C23:

```c
// C23: empty {} is standard, no dummy 0 needed
struct conn_opts defaults = {};
```

In C++20, an aggregate structure can hold non-zero default member initializers directly in its definition. Omitted fields receive those defaults instead of zero:

```cpp run
#include <iostream>
struct ServerOpts {
    const char *host = "127.0.0.1";
    int port = 8080;
    bool tls = false;
};
void serve(ServerOpts o) {
    std::cout << o.host << ':' << o.port << ' ' << o.tls << '\n';
}
int main() {
    serve({});                         //> 127.0.0.1:8080 0
    serve({.port = 443, .tls = true}); //> 127.0.0.1:443 1
}
```

## Chaining

In C, chaining functions that mutate a structure returns `struct T *`, which forces inside-out nesting (`add_path(set_host(&b, "a"), "/b")`). Returning a new structure by value works well for small math types (`vec_add(vec_scale(v, 2), w)`), where everything stays in registers.

In C++, member functions return `*this` as `T &` for left-to-right chaining:

```cpp run
#include <iostream>
#include <string>
struct UrlBuilder {
    std::string url;
    UrlBuilder &host(const char *h) { url += h; return *this; }
    UrlBuilder &path(const char *p) { url += p; return *this; }
};
int main() {
    UrlBuilder b;
    b.host("https://example.com").path("/api");
    std::cout << b.url << '\n'; //> https://example.com/api
}
```

> [ub] Saving a chained reference from a temporary (`UrlBuilder &r = UrlBuilder{}.host("x");`) leaves `r` dangling after the semicolon. If a method may be called on a temporary, return by value on an rvalue overload (the `&&` ref-qualifier after the parameter list) or return by value directly.

## Temporary lifetime in C

In C17 and C23, a non-lvalue expression of structure or union type that contains an array member (such as a function return value) has **temporary lifetime**. Its lifetime begins when the expression is evaluated and ends at the end of the containing full expression (`;`).

Because of temporary lifetime, reading elements of the returned array or passing the decayed pointer within the same full expression is valid:

```c run
#include <stdio.h>
struct label { char text[16]; };
struct label make_label(int n) {
    struct label r;
    snprintf(r.text, sizeof r.text, "item-%d", n);
    return r;
}
int main(void) {
    printf("%s %c\n", make_label(7).text, make_label(7).text[0]); //> item-7 i
}
```

> [ub] In C, modifying an array inside an object with temporary lifetime (`make_label(7).text[0] = 'X';`) is undefined behavior. Saving the decayed pointer (`const char *p = make_label(7).text;`) and reading `*p` on the next statement is also UB in both C and C++ because the temporary ends at the semicolon.

> [cpp] In C++, `make_label(7)` is a prvalue that materializes a temporary object whose lifetime also ends at the full-expression semicolon. Assigning to its array element (`make_label(7).text[0] = 'X'`) does not compile: the element is an rvalue of a built-in type.

## Opaque handles vs value parameters

Passing or returning a structure by value requires a **complete type** at both the function definition and every call site, because the compiler needs `sizeof` and the ABI register classification. An incomplete type is permitted only in a function declaration.

```c bad
struct opaque;
void use(struct opaque x) {}
int main(void) {}
```

An opaque handle (`typedef struct ctx ctx;` passed as `ctx *`, or an integer handle) hides the layout behind the header. Callers do not recompile when fields change, and invariants stay private. Value parameters trade that ABI encapsulation for zero heap allocation, register passing, and cross-module inlining when headers expose the definition.

## What to put in your notes

- Pass by value vs pointer/`const &`; why top-level `const` on a by-value parameter does not change the function type.
- System V AMD64 classification: `INTEGER`, `SSE`, `MEMORY`, the 16-byte rule, `INTEGER` beating `SSE` in one eightbyte, and C++ non-trivial types going by invisible reference and returning through `sret`.
- How `sret` works (`%rdi` input, shifted arguments, `%rax` output).
- Guaranteed prvalue copy elision vs NRVO in C++20, and why C has no observable copy elision.
- Result structures vs out-parameters (registers, no pointer aliasing, structured bindings, error flags).
- Designated initializers in C17/C23 vs C++20 (order, nesting, arrays, default member initializers, C23 `{}`).
- Chaining with `*this` and the dangling-reference trap on temporaries.
- Temporary lifetime in C for returned structs with array members: valid to read in the full expression, UB to modify or keep a pointer past `;`.
- Complete-type requirement for value calls vs opaque handles.
