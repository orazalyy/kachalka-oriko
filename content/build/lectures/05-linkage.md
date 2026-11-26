# Declarations, definitions and linkage

Separate compilation works only if every translation unit agrees on what each name means and exactly one of them provides the real thing. The language rules for that are declarations, definitions and linkage.

## Declaration versus definition

A **declaration** introduces a name and its type. A **definition** is a declaration that also creates the thing: allocates the object or provides the function body.

```c
int add(int a, int b);            // declaration of a function (prototype)
int add(int a, int b) { return a + b; }   // definition

extern int counter;               // declaration of an object
int counter = 0;                  // definition
int limit;                        // C: tentative definition (see below); C++: definition

struct point;                     // declaration of a type (incomplete)
struct point { int x, y; };       // definition of the type
```

A name may be declared many times but, for functions and objects with linkage, defined **once in the whole program**. Type definitions are different: every translation unit that uses `struct point` needs its own copy of the definition, and those copies must match.

## Linkage

**Linkage** decides whether the same name in different places refers to the same entity:

| Linkage | Meaning | How you get it |
|---|---|---|
| External | the same entity in every translation unit | functions and file-scope objects by default; `extern` |
| Internal | one entity per translation unit, invisible to others | `static` at file scope; in C++ also `const`/`constexpr` namespace-scope objects and anonymous namespaces |
| None | the name refers to a separate entity in each scope | local variables, function parameters, types, `typedef`s |

Linkage is not the same as **storage duration**. A `static` local variable has static storage duration (it lives for the whole program) but no linkage. The keyword `static` means "internal linkage" at file scope and "static storage" at block scope.

```c run
#include <stdio.h>

static int hidden = 5;        // internal linkage: other files cannot see it

static int next_id(void) {    // a static function: also internal
    static int id;            // static storage, no linkage, starts at 0
    return ++id;
}

int main(void) {
    extern int hidden;        // refers to the file-scope hidden above
    int a = next_id(), b = next_id();
    printf("%d %d %d\n", hidden, a, b); //> 5 1 2
}
```

A block-scope `extern` declaration takes the linkage of a visible earlier declaration, so `extern int hidden;` inside `main` names the `static` object, not some external one.

> [note] Make every function and file-scope object `static` unless another file needs it. It keeps the global namespace clean, lets the compiler inline and delete unused code, and turns name clashes between files into a non-issue.

## Tentative definitions and -fno-common

In C, a file-scope object declaration without an initializer and without `extern` (`int limit;`) is a **tentative definition**. Within one translation unit, any number of them, plus at most one real definition, all refer to one object:

```c run
#include <stdio.h>

int counter;        // tentative
int counter;        // tentative again: fine in C
int counter = 3;    // the definition
int unset;          // tentative, no definition: becomes "int unset = 0;"

int main(void) {
    printf("%d %d\n", counter, unset); //> 3 0
}
```

The old Unix linker went further: `int x;` in **two different files** was merged into one object (a "common" symbol). GCC did the same until version 10. Since GCC 10 the default is `-fno-common`, and that program fails to link:

```sh
$ cat a.c          # int x;  int main(void) { return x; }
$ cat b.c          # int x;
$ gcc a.c b.c
/usr/bin/ld: /tmp/b.o:(.bss+0x0): multiple definition of `x'; /tmp/a.o:(.bss+0x0): first defined here
```

The fix is the correct pattern, not `-fcommon`: one `.c` file defines the object, the header declares it with `extern`.

> [cpp] C++ has no tentative definitions. `int x;` at namespace scope is a definition, and two of them in one translation unit are an error.

## The header pattern

```c
// config.h
#ifndef CONFIG_H
#define CONFIG_H

extern int verbosity;                 // declaration only
int parse_level(const char *s);       // declaration only
static inline int clamp(int v) {      // inline: allowed in headers
    return v < 0 ? 0 : v > 9 ? 9 : v;
}
struct options { int level; };        // type definitions belong here

#endif

// config.c
#include "config.h"                   // lets the compiler check that the definitions match
int verbosity = 1;                    // the one definition
int parse_level(const char *s) { return clamp(*s - '0'); }
```

What may go into a header that several `.c` files include:

- declarations of functions and `extern` objects;
- type definitions, `typedef`s, `enum`s, macros;
- `static inline` functions (each unit gets its own copy, unused ones cost nothing);
- in C++: `inline` functions and variables, templates, class definitions with member function bodies, `constexpr` objects.

What must not: a non-inline function body or an object definition (`int verbosity = 1;`), because every file that includes the header would define it.

Including `config.h` in `config.c` matters. If someone changes the declaration to `int parse_level(const char *s, int base)` and forgets the definition, the compiler catches the conflict. Without that include, both compile and the call passes garbage.

## Mismatched declarations are not checked across files

```c
// a.c                                   // b.c
double ratio = 0.5;                      extern int ratio;   // wrong type
                                         int get(void) { return ratio; }
```

Each file compiles. The linker matches the names and does not know the types. `get` reads the first 4 bytes of a `double` as an `int`: undefined behavior that prints nonsense. The same happens with functions: calling `double f(double)` through a declaration `int f(int)` passes the argument in the wrong register.

The defense is always the same: one header with the declaration, included both by the definer and by every user. Link-time optimization (`-flto`) and `-Wlto-type-mismatch` can also detect some mismatches.

## The one definition rule in C++

C++ formalizes this as the **one definition rule** (ODR):

1. In one translation unit, a variable, function, class, enum or template is defined at most once.
2. In the whole program, a non-inline function or variable that is used is defined exactly once.
3. Classes, enums, inline functions and variables, and templates may be defined in several translation units, but every definition must consist of the **same token sequence** with the same meaning.

Breaking rule 3 is "ill-formed, no diagnostic required": the program compiles and links, and the linker silently keeps one of the definitions. A typical way to break it is a header compiled with different macros or `#pragma pack` in different files.

## C++: inline variables and anonymous namespaces

C++17 lets you define a global in a header with `inline`: all definitions are merged into one object.

```cpp run
#include <iostream>
#include <string>

// Imagine this block in settings.hpp, included by many .cpp files.
inline int retry_count = 3;                 // one object for the whole program
inline const std::string app_name = "gym";  // same
constexpr int max_users = 100;              // internal linkage: a copy per file, which is fine for constants

namespace {                                 // anonymous namespace: internal linkage
int calls = 0;
void touch() { ++calls; }
}

struct Limits {
    static constexpr int depth = 8;         // constexpr static members are implicitly inline
};

int main() {
    touch(); touch();
    std::cout << retry_count << ' ' << app_name << ' ' << max_users << ' ' << calls << ' ' << Limits::depth << '\n'; //> 3 gym 100 2 8
}
```

Before C++17 a header-defined global needed the C pattern (`extern` in the header, the definition in one `.cpp`), and `static constexpr` members used in a way that needs an address required an out-of-class definition.

Two linkage differences between C and C++ trip people who move code between them:

| Declaration at file / namespace scope | C | C++ |
|---|---|---|
| `const int N = 10;` | external linkage | internal linkage |
| `int x;` | tentative definition | definition |

So a C header with `const int table_size = 64;` defines one external object per including file, which breaks the link in C (multiple definition) and works in C++. In C use `enum { TABLE_SIZE = 64 };`, a macro, or `static const`.

## Choosing the linkage

| You want | C | C++ |
|---|---|---|
| A helper used in one file | `static` function | function in an anonymous namespace (or `static`) |
| A constant used in many files | macro, `enum`, or `static const` in the header | `constexpr` / `inline constexpr` in the header |
| A global variable shared by many files | `extern` in header + one definition | `inline` variable in header, or `extern` + one definition |
| A function shared by many files | prototype in header + one definition | same, or `inline` definition in header |

## What to put in your notes

- Declaration versus definition for functions, objects and types; how many of each are allowed.
- External, internal and no linkage, and which keywords give each; `static` at file scope versus block scope.
- Tentative definitions in C, common symbols, and why GCC 10 made `int x;` in two files a link error.
- What may and may not go into a header, and why the `.c` file includes its own header.
- Type mismatches across translation units are not diagnosed.
- The three parts of the C++ ODR and what "no diagnostic required" means.
- C++17 `inline` variables, anonymous namespaces, and `const` linkage in C versus C++.
