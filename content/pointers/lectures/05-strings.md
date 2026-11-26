# C strings and pointers to char

## A string is a convention

C has no "string" type. A string is a sequence of `char` that ends with the byte `'\0'`. Functions receive a pointer to the first character and walk until the zero. No zero, no string.

```mem
0x2000 | s[0] | 'H'  | 
0x2001 | s[1] | 'i'  |
0x2002 | s[2] | '\0' | the terminator counts in the size, not in the length
```

`strlen("Hi")` is 2, `sizeof("Hi")` is 3.

## Array or pointer

```c run
#include <stdio.h>
#include <string.h>
int main(void) {
    char a[] = "hello";          // an array, 6 bytes, its own copy, writable
    const char *p = "hello";     // a pointer to a literal, not writable
    printf("%zu %zu\n", sizeof a, sizeof p);       //> 6 8
    printf("%zu %zu\n", strlen(a), strlen(p));     //> 5 5
    a[0] = 'J';
    printf("%s\n", a);           //> Jello
    p = "world";                 // the pointer may be redirected
    printf("%s\n", p);           //> world
}
```

| | `char a[] = "x"` | `char *p = "x"` |
|---|---|---|
| what it is | an array with a copy | a pointer to a literal |
| where the data is | wherever `a` is | `.rodata` |
| writing characters | allowed | UB |
| `sizeof` | length + 1 | 8 |
| reassigning | not allowed | allowed |

> [ub] Writing to a string literal is UB, usually SIGSEGV. In C a literal has type `char[N]` (a historical mistake), in C++ `const char[N]`, and `char *p = "x"` does not compile in C++. Write `const char *` in both languages.

```c run ub
int main(void) {
    char *p = (char *)"abc";
    p[0] = 'X';
    return 0;
}
```

The compiler may or may not merge identical literals. The comparison `"a" == "a"` compares addresses, and its result is not specified. To compare contents you need `strcmp`.

## An array with no room for the zero

`char s[5] = "hello";` compiles in C, but the array will hold no terminator. In C++ it is an error. Such an array must not be passed to `printf("%s")` or `strlen`.

## Your own versions of the standard functions

Implement each one yourself until you can do it without hints.

```c run
#include <stdio.h>
#include <stddef.h>
size_t my_strlen(const char *s) {
    const char *p = s;
    while (*p) ++p;
    return (size_t)(p - s);
}
char *my_strcpy(char *dst, const char *src) {
    char *ret = dst;
    while ((*dst++ = *src++)) ;
    return ret;
}
int my_strcmp(const char *a, const char *b) {
    while (*a && *a == *b) { ++a; ++b; }
    return (unsigned char)*a - (unsigned char)*b;
}
char *my_strchr(const char *s, int c) {
    for (; ; ++s) {
        if (*s == (char)c) return (char *)s;
        if (!*s) return NULL;
    }
}
int main(void) {
    char buf[16];
    printf("%zu\n", my_strlen("pointer"));              //> 7
    printf("%s\n", my_strcpy(buf, "copy"));             //> copy
    printf("%d\n", my_strcmp("abc", "abd") < 0);        //> 1
    const char *s = "key=value";
    printf("%s\n", my_strchr(s, '=') + 1);              //> value
    printf("%td\n", my_strchr(s, '\0') - s);            //> 9
}
```

Details that catch people out:

- `strcmp` compares as `unsigned char`. With plain `char`, characters with codes above 127 compare incorrectly, because `char` is signed on x86.
- `strchr(s, '\0')` must return a pointer to the terminator.
- `strcpy` returns `dst`, so you have to remember the beginning.
- `strchr` takes a `const char *` but returns a `char *`. C++ has two overloads for this.

## Dangerous and safe functions

| Function | Problem | Use instead |
|---|---|---|
| `gets` | no bound, removed in C11 | `fgets` |
| `strcpy`, `strcat` | no bound | `snprintf`, a length check |
| `strncpy` | may not write `'\0'`, fills the rest with zeros | `snprintf`, `memcpy` |
| `sprintf` | no bound | `snprintf` |
| `scanf("%s")` | no bound | `scanf("%15s")`, `fgets` |
| `strtok` | modifies the string, static state | `strtok_r`, your own parser |

`snprintf(buf, n, ...)` always writes the zero when `n > 0` and returns the length that **would have been needed**. Truncation shows as `ret >= n`. Calling `snprintf(NULL, 0, ...)` computes the required size.

```c run
#include <stdio.h>
#include <stdlib.h>
char *greet(const char *name, int age) {
    int need = snprintf(NULL, 0, "%s (%d)", name, age);
    char *s = malloc((size_t)need + 1);
    if (s) snprintf(s, (size_t)need + 1, "%s (%d)", name, age);
    return s;                       // the caller frees it
}
int main(void) {
    char *s = greet("Aru", 19);
    printf("%s\n", s);              //> Aru (19)
    free(s);
    char tiny[4];
    int r = snprintf(tiny, sizeof tiny, "%s", "abcdef");
    printf("%s %d\n", tiny, r);     //> abc 6
}
```

## memcpy, memmove, memcmp, memset

They work on bytes and do not look for a terminator.

- `memcpy(dst, src, n)`: the regions must not overlap, otherwise UB.
- `memmove(dst, src, n)`: overlap is allowed.
- `memset(p, byte, n)`: fills with **bytes**. `memset(a, 1, sizeof a)` on int gives `0x01010101`, not 1.
- The size is in bytes: `n * sizeof *a`.

Your own `memmove` chooses a direction: if `dst < src`, copy forward, otherwise backward.

```c run
#include <stdio.h>
#include <stddef.h>
#include <stdint.h>
void *my_memmove(void *dst, const void *src, size_t n) {
    unsigned char *d = dst;
    const unsigned char *s = src;
    if ((uintptr_t)d < (uintptr_t)s) while (n--) *d++ = *s++;
    else { d += n; s += n; while (n--) *--d = *--s; }
    return dst;
}
int main(void) {
    char b[] = "abcdef";
    my_memmove(b + 2, b, 4);
    printf("%s\n", b); //> ababcd
}
```

Comparing via `uintptr_t` is needed because `<` on pointers to different objects is UB.

## Parsing in place

Pointers let you slice a string without copying: a slice is a pair `begin, end` or `ptr, len`.

```c run
#include <stdio.h>
int main(void) {
    const char *s = "red,green,,blue";
    for (const char *b = s; ; ) {
        const char *e = b;
        while (*e && *e != ',') ++e;
        printf("[%.*s]", (int)(e - b), b);
        if (!*e) break;
        b = e + 1;
    }
    printf("\n"); //> [red][green][][blue]
}
```

`%.*s` prints a limited number of characters; the string does not have to end with a zero.

> [cpp] In C++ the same role is played by `std::string_view`: a pointer plus a length, with no ownership. It does not guarantee a terminator, so `sv.data()` must not be given to C functions. It dangles once the string is gone, for example `std::string_view v = std::string("tmp");`.

`std::string::c_str()` gives a terminated pointer that is valid until the string is next modified.

## argv

`int main(int argc, char **argv)`: `argv` points to an array of pointers to strings, and `argv[argc] == NULL`. So there are two ways to walk it.

```c
for (int i = 0; i < argc; i++) puts(argv[i]);
for (char **p = argv; *p; ++p) puts(*p);
```

The `argv` strings may be modified in place, but not made longer.

## char, signed char, unsigned char

These are three different types. Whether `char` is signed depends on the platform: signed on x86, usually unsigned on ARM. Functions such as `isalpha` and `toupper` take an `int` in the range of `unsigned char` or `EOF`; passing a negative `char` is UB. Correct: `isalpha((unsigned char)*p)`.

UTF-8: a Cyrillic letter takes 2 bytes, so a six-letter Cyrillic word has `strlen` equal to 12. `p + 1` moves by a byte, not by a letter.

## What to put in your notes

- The `char a[]` versus `char *p` table.
- `strlen` versus `sizeof`, room for `'\0'`.
- Your own `strlen`, `strcpy`, `strcmp`, `strchr`, `memmove` from memory.
- What is wrong with `strncpy`, what `snprintf` returns.
- The difference between `memcpy` and `memmove`; what `memset(a, 1, ...)` does.
- Why `isalpha((unsigned char)c)`.
- How `argv` is laid out.
