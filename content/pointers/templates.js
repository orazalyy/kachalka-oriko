// Question generators: numbers and moves are random, so questions never run out. The answer is computed here,
// and tools/check-quiz.js verifies the formulas against a real compiler.
const arr = (r, n, lo = 1, hi = 60) => { const s = new Set(); while (s.size < n) s.add(r.rnd(lo, hi)); return [...s]; };
const prog = (body, pre = '') => `#include <stdio.h>\n${pre}int main(void) {\n${body.split('\n').map(l => '    ' + l).join('\n')}\n}`;
const Q = 'What does the program print?';

export default [
  { id: 'walk', ch: '03', make(r) {
    const a = arr(r, 8), n = a.length;
    let p = r.rnd(0, 2), out = [], lines = [`int a[] = {${a.join(', ')}};`, `int *p = a + ${p};`];
    for (let i = 0; i < 4; i++) {
      const op = r.pick(p < n - 2 ? ['*p++', '*++p', '(*p)++', '++*p', '*p + 1', '*(p + 1)'] : ['*p--', '(*p)++', '++*p', '*p + 1']);
      lines.push(`printf("%d ", ${op});`);
      out.push({ '*p++': () => a[p++], '*++p': () => a[++p], '(*p)++': () => a[p]++, '++*p': () => ++a[p], '*p + 1': () => a[p] + 1, '*(p + 1)': () => a[p + 1], '*p--': () => a[p--] }[op]());
    }
    lines.push('printf("%td\\n", p - a);'); out.push(p);
    return { q: Q, lang: 'c', code: prog(lines.join('\n')), ans: out.join(' '), why: '`*p++` reads and moves p, `*++p` moves and reads, `(*p)++` returns the old value and increments the element, `++*p` increments and returns the new value.' };
  } },
  { id: 'neg', ch: '03', make(r) {
    const a = arr(r, 7), k = r.rnd(2, 4), i = r.rnd(1, k), j = r.rnd(1, 6 - k);
    return { q: Q, lang: 'c', code: prog(`int a[] = {${a.join(', ')}};\nint *p = a + ${k};\nprintf("%d %d %d\\n", p[-${i}], *(p + ${j}), ${j}[p] - *p);`), ans: `${a[k - i]} ${a[k + j]} ${a[k + j] - a[k]}`, why: `p points to a[${k}]. Indices count from p, and i[p] is the same as p[i].` };
  } },
  { id: 'diff', ch: '03', make(r) {
    const [t, s] = r.pick([['char', 1], ['short', 2], ['int', 4], ['double', 8], ['long', 8]]), n = r.rnd(12, 40), i = r.rnd(0, 5), j = r.rnd(6, n);
    return { q: Q, lang: 'c', code: prog(`${t} a[${n}];\n${t} *p = a + ${i}, *q = a + ${j};\nprintf("%td %td\\n", q - p, (char *)q - (char *)p);`), ans: `${j - i} ${(j - i) * s}`, why: `The difference is ${j - i} elements; for bytes multiply by sizeof(${t}) = ${s}.` };
  } },
  { id: 'sizes', ch: '04', make(r) {
    const [t, s] = r.pick([['char', 1], ['short', 2], ['int', 4], ['double', 8]]), n = r.rnd(3, 30);
    return { q: Q, lang: 'c', code: prog(`${t} a[${n}];\n${t} *p = a;\nprintf("%zu %zu %zu %zu\\n", sizeof a, sizeof p, sizeof *p, sizeof &a);`), ans: `${n * s} 8 ${s} 8`, why: 'sizeof of an array covers all its elements; a pointer of any type takes 8 bytes.' };
  } },
  { id: 'amp', ch: '04', make(r) {
    const a = arr(r, r.rnd(4, 8)), n = a.length, k = r.rnd(1, n - 1);
    return { q: Q, lang: 'c', code: prog(`int a[${n}] = {${a.join(', ')}};\nint *p = (int *)(&a + 1);\nprintf("%d %td\\n", *(p - ${k}), p - a);`), ans: `${a[n - k]} ${n}`, why: '&a + 1 points right past the whole array.' };
  } },
  { id: 'matrix', ch: '04', make(r) {
    const R = r.rnd(3, 4), C = r.rnd(2, 4), v = arr(r, R * C, 1, 99), m = (i, j) => v[i * C + j];
    const rows = Array.from({ length: R }, (_, i) => `{${v.slice(i * C, i * C + C).join(', ')}}`).join(', ');
    const s = r.rnd(1, R - 2), j = r.rnd(0, C - 1);
    return { q: Q, lang: 'c', code: prog(`int m[${R}][${C}] = {${rows}};\nint (*r)[${C}] = m + ${s};\nprintf("%d %d %d\\n", **r, *(r[1] + ${j}), (*(r - 1))[${C - 1}]);`), ans: `${m(s, 0)} ${m(s + 1, j)} ${m(s - 1, C - 1)}`, why: `r points to row ${s}; r + 1 moves by a whole row of ${C} elements.` };
  } },
  { id: 'msize', ch: '04', make(r) {
    const R = r.rnd(2, 9), C = r.rnd(2, 9);
    return { q: Q, lang: 'c', code: prog(`int m[${R}][${C}];\nprintf("%zu %zu %td\\n", sizeof m, sizeof *m, (char *)(m + 1) - (char *)m);`), ans: `${R * C * 4} ${C * 4} ${C * 4}`, why: `*m is a row of ${C} int, and the step m + 1 equals its size.` };
  } },
  { id: 'str', ch: '05', make(r) {
    const w = r.pick(['pointer', 'memory', 'address', 'compiler', 'kettlebell', 'barbell', 'segment', 'register', 'allocator', 'reference', 'template', 'deadlift']), i = r.rnd(1, 3), j = r.rnd(i + 1, w.length - 2), n = w.length + r.rnd(3, 12);
    return { q: Q, lang: 'c', code: prog(`char s[${n}] = "${w}";\nchar *p = s + ${i};\ns[${j}] = '\\0';\nprintf("%s %zu %zu\\n", p, strlen(s), sizeof s);`, '#include <string.h>\n'), ans: `${w.slice(i, j)} ${j} ${n}`, why: 'A string ends at the first zero; the array size does not change.' };
  } },
  { id: 'words', ch: '08', make(r) {
    const W = r.shuffle(['ALPHA', 'BRAVO', 'DELTA', 'GAMMA', 'OMEGA', 'SIGMA', 'THETA', 'KAPPA']).slice(0, 4), a = r.rnd(0, 3), b = r.rnd(1, 4);
    return { q: Q, lang: 'c', code: prog(`const char *w[] = {${W.map(x => `"${x}"`).join(', ')}};\nconst char **p = w + 1;\nprintf("%c ", *(*p + ${a}));\nprintf("%s ", *++p + ${b});\nprintf("%c\\n", *p[-2]);`), ans: `${W[1][a]} ${W[2].slice(b)} ${W[0][0]}`, why: 'p moves over the array of pointers, *p is a string, *p + k is its tail, and p[-2] is the first element of w again.' };
  } },
  { id: 'alias', ch: '02', make(r) {
    const a = r.rnd(1, 20), b = r.rnd(21, 40), c = r.rnd(41, 60), d = r.rnd(2, 9);
    const M = { a, b };
    let p = 'a', q = 'b';
    const lines = [`int a = ${a}, b = ${b};`, 'int *p = &a, *q = &b;'];
    const ops = r.shuffle(['*p = *q;', 'p = q;', `*q += ${d};`, `*p = ${c};`]);
    for (const o of ops) {
      lines.push(o);
      if (o === '*p = *q;') M[p] = M[q]; else if (o === 'p = q;') p = q; else if (o.startsWith('*q')) M[q] += d; else M[p] = c;
    }
    return { q: Q, lang: 'c', code: prog(lines.join('\n') + '\nprintf("%d %d %d\\n", a, b, p == q);'), ans: `${M.a} ${M.b} ${p === q ? 1 : 0}`, why: '`p = q` copies the address, `*p = *q` copies the value.' };
  } },
  { id: 'pass', ch: '07', make(r) {
    const x = r.rnd(1, 30), y = r.rnd(31, 60), k = r.rnd(2, 9);
    return { q: Q, lang: 'c', code: prog(`int x = ${x}, y = ${y};\nint *p = &x;\nf(p, &y);\nprintf("%d %d %d\\n", x, y, *p);\ng(&p, &y);\n*p += ${k};\nprintf("%d %d\\n", x, y);`, `static void f(int *a, int *b) { *a += *b; a = b; *a = ${k}; }\nstatic void g(int **a, int *b) { *a = b; }\n`), ans: `${x + y} ${k} ${x + y} ${x + y} ${k + k}`, why: 'f modifies objects, but its a is a copy. g redirects p itself through an int **.' };
  } },
  { id: 'struct', ch: '01', make(r) {
    const T = { char: 1, short: 2, int: 4, double: 8 };
    const f = Array.from({ length: 4 }, () => r.pick(Object.keys(T)));
    let o = 0, al = 1; const off = [];
    for (const t of f) { o = Math.ceil(o / T[t]) * T[t]; off.push(o); o += T[t]; al = Math.max(al, T[t]); }
    return { q: Q, lang: 'c', code: prog('printf("%zu %zu %zu\\n", offsetof(struct S, c), offsetof(struct S, d), sizeof(struct S));', `#include <stddef.h>\nstruct S { ${f.map((t, i) => `${t} ${'abcd'[i]};`).join(' ')} };\n`), ans: `${off[2]} ${off[3]} ${Math.ceil(o / al) * al}`, why: 'Each field goes to an offset that is a multiple of its alignment; the structure size is a multiple of the largest one.' };
  } },
  { id: 'endian', ch: '12', make(r) {
    const b = Array.from({ length: 4 }, () => r.rnd(17, 255)), h = x => x.toString(16).padStart(2, '0'), i = r.rnd(0, 3), j = r.rnd(0, 2);
    return { q: 'What does the program print on x86-64?', lang: 'c', code: prog(`unsigned v = 0x${b.map(h).join('')}u;\nconst unsigned char *p = (const unsigned char *)&v;\nprintf("%02x %02x\\n", p[${i}], *(p + ${j}) ^ p[${j}]);`), ans: `${h(b[3 - i])} 00`, why: 'Little-endian: p[0] is the low byte of the number. A byte XORed with itself gives 0.' };
  } },
  { id: 'list', ch: '13', make(r) {
    const v = arr(r, 4), k = r.rnd(1, 9);
    return { q: Q, lang: 'c', code: prog(`struct n d = {${v[3]}, NULL}, c = {${v[2]}, &d}, b = {${v[1]}, &c}, a = {${v[0]}, &b};\nstruct n **pp = &a.next;\n*pp = (*pp)->next;\n(*pp)->v += ${k};\npp = &(*pp)->next;\nprintf("%d %d %d\\n", a.next->v, (*pp)->v, b.next->v);`, '#include <stddef.h>\nstruct n { int v; struct n *next; };\n'), ans: `${v[2] + k} ${v[3]} ${v[2] + k}`, why: '*pp = (*pp)->next removes node b by rewriting a.next. Node b itself still leads to c.' };
  } },
  { id: 'fnptr', ch: '11', make(r) {
    const a = r.rnd(2, 9), b = r.rnd(2, 5), x = r.rnd(1, 9), seq = r.shuffle(['add', 'mul', 'neg', 'add']).slice(0, 3);
    let y = x; for (const s of seq) y = s === 'add' ? y + a : s === 'mul' ? y * b : -y;
    return { q: Q, lang: 'c', code: prog(`int (*t[])(int) = {${seq.join(', ')}};\nint (**p)(int) = t;\nint x = ${x};\nfor (; p != t + 3; ++p) x = (*p)(x);\nprintf("%d %zu\\n", x, sizeof t);`, `static int add(int x) { return x + ${a}; }\nstatic int mul(int x) { return x * ${b}; }\nstatic int neg(int x) { return -x; }\n`), ans: `${y} 24`, why: 'The functions are applied in turn; the array holds three 8-byte pointers.' };
  } },
  { id: 'shared', ch: '15', make(r) {
    const n = r.rnd(2, 5), d = r.rnd(1, n - 1);
    const copies = Array.from({ length: n }, (_, i) => `    auto c${i} = a;`).join('\n'), resets = r.shuffle([...Array(n).keys()]).slice(0, d).map(i => `    c${i}.reset();`).join('\n');
    return { q: Q, lang: 'cpp', code: `#include <iostream>\n#include <memory>\nint main() {\n    auto a = std::make_shared<int>(1);\n${copies}\n    std::weak_ptr<int> w = a;\n    std::cout << a.use_count() << ' ';\n${resets}\n    auto m = std::move(a);\n    std::cout << m.use_count() << ' ' << (a == nullptr) << '\\n';\n}`, ans: `${n + 1} ${n + 1 - d} 1`, why: 'Each copy increments the counter, reset decrements it, a move does not change it, and weak_ptr is not counted.' };
  } },
  { id: 'uniq', ch: '15', make(r) {
    const L = r.shuffle(['A', 'B', 'C', 'D', 'E']).slice(0, 3);
    const v = r.rnd(0, 1);
    const mid = v ? '    a = std::move(b);\n    std::cout << \'-\';\n    a.reset();' : '    b.reset();\n    std::cout << \'-\';\n    b = std::move(a);';
    const tail = v ? [L[0], '-', L[1], '-', L[2]] : [L[1], '-', '-', L[2], L[0]];
    return { q: Q, lang: 'cpp', code: `#include <iostream>\n#include <memory>\nstruct R { char c; ~R() { std::cout << c; } };\nint main() {\n    std::unique_ptr<R> a(new R{'${L[0]}'}), b(new R{'${L[1]}'}), c(new R{'${L[2]}'});\n${mid}\n    std::cout << '-';\n}`, ans: tail.join(''), why: 'Assignment and reset delete the previous object immediately. Local objects are destroyed in reverse order of declaration, and empty ones print nothing.' };
  } },
  { id: 'const', ch: '06', make(r) {
    const x = r.rnd(1, 20), y = r.rnd(21, 40), z = r.rnd(41, 60);
    return { q: Q, lang: 'c', code: prog(`int x = ${x}, y = ${y};\nconst int *p = &x;\nint *const q = &y;\nx = ${z};\n*q += *p;\np = q;\n*q += 1;\nprintf("%d %d %d\\n", x, y, *p);`), ans: `${z} ${y + z + 1} ${y + z + 1}`, why: 'const int * forbids modification through p, but the object may change in another way, and p itself can be redirected.' };
  } },
  { id: 'arena', ch: '16', make(r) {
    const al = r.pick([4, 8, 16, 32]), p = r.rnd(100, 999);
    return { q: Q, lang: 'c', code: prog(`unsigned p = ${p}, a = ${al};\nprintf("%u %u\\n", (p + a - 1) & ~(a - 1), p & ~(a - 1));`), ans: `${Math.ceil(p / al) * al} ${Math.floor(p / al) * al}`, why: 'The first expression rounds up to a multiple, the second rounds down.' };
  } },
  { id: 'cap', ch: '09', make(r) {
    const n = r.rnd(9, 70), c0 = r.pick([1, 2, 3, 4]);
    let cap = 0, g = 0; for (let len = 0; len < n; len++) if (len === cap) { cap = cap ? cap * 2 : c0; g++; }
    return { q: Q, lang: 'c', code: prog(`size_t len = 0, cap = 0;\nint grows = 0;\nint *d = NULL;\nfor (int i = 0; i < ${n}; i++) {\n    if (len == cap) {\n        cap = cap ? cap * 2 : ${c0};\n        int *t = realloc(d, cap * sizeof *t);\n        if (!t) { free(d); return 1; }\n        d = t;\n        grows++;\n    }\n    d[len++] = i;\n}\nprintf("%zu %d %d\\n", cap, grows, d[len - 1]);\nfree(d);`, '#include <stdlib.h>\n'), ans: `${cap} ${g} ${n - 1}`, why: `The capacity doubles starting from ${c0} until it is at least ${n}.` };
  } },
];
