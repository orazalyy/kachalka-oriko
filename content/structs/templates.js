// Question generators: the answer is computed here and verified against a real run by tools/check-quiz.js.
const prog = (body, pre = '') => `#include <stdio.h>\n${pre}int main(void) {\n${body.split('\n').map(l => '    ' + l).join('\n')}\n}`;
const Q = 'What does the program print?';
const T = { char: 1, short: 2, int: 4, float: 4, double: 8, long: 8 };
const up = (x, a) => Math.ceil(x / a) * a;
function layout(fields) { // [{size, align}]
  let o = 0, al = 1; const off = [];
  for (const f of fields) { o = up(o, f.align); off.push(o); o += f.size; al = Math.max(al, f.align); }
  return { off, size: up(o, al), align: al };
}
const prim = t => ({ size: T[t], align: T[t] });

export default [
  { id: 'size', ch: '02', make(r) {
    const f = Array.from({ length: 5 }, () => r.pick(Object.keys(T))), l = layout(f.map(prim)), i = r.rnd(2, 4);
    return { q: Q, lang: 'c', code: prog(`printf("%zu %zu\\n", offsetof(struct S, ${'abcde'[i]}), sizeof(struct S));`, `#include <stddef.h>\nstruct S { ${f.map((t, k) => `${t} ${'abcde'[k]};`).join(' ')} };\n`), ans: `${l.off[i]} ${l.size}`, why: 'Each member goes to a multiple of its alignment, and the total is rounded up to the largest alignment.' };
  } },
  { id: 'arrays', ch: '02', make(r) {
    const f = Array.from({ length: 3 }, () => ({ t: r.pick(Object.keys(T)), n: r.rnd(1, 5) })), l = layout(f.map(x => ({ size: T[x.t] * x.n, align: T[x.t] })));
    return { q: Q, lang: 'c', code: prog(`printf("%zu %zu %zu\\n", offsetof(struct S, b), offsetof(struct S, c), sizeof(struct S));`, `#include <stddef.h>\nstruct S { ${f.map((x, k) => `${x.t} ${'abc'[k]}[${x.n}];`).join(' ')} };\n`), ans: `${l.off[1]} ${l.off[2]} ${l.size}`, why: 'An array member has the alignment of its element and the size of all its elements.' };
  } },
  { id: 'nested', ch: '05', make(r) {
    const a = [r.pick(Object.keys(T)), r.pick(Object.keys(T))], i = layout(a.map(prim)), b = [r.pick(Object.keys(T)), r.pick(Object.keys(T))];
    const o = layout([prim(b[0]), i, prim(b[1])]);
    return { q: Q, lang: 'c', code: prog(`printf("%zu %zu %zu\\n", sizeof(struct In), offsetof(struct Out, in), sizeof(struct Out));`, `#include <stddef.h>\nstruct In { ${a[0]} x; ${a[1]} y; };\nstruct Out { ${b[0]} p; struct In in; ${b[1]} q; };\n`), ans: `${i.size} ${o.off[1]} ${o.size}`, why: 'A nested structure keeps its own padding and brings its own alignment.' };
  } },
  { id: 'packed', ch: '02', make(r) {
    const f = Array.from({ length: 4 }, () => r.pick(Object.keys(T))), l = layout(f.map(prim)), p = f.reduce((s, t) => s + T[t], 0);
    const body = f.map((t, k) => `${t} ${'abcd'[k]};`).join(' ');
    return { q: Q, lang: 'c', code: prog('printf("%zu %zu\\n", sizeof(struct N), sizeof(struct P));', `struct N { ${body} };\nstruct __attribute__((packed)) P { ${body} };\n`), ans: `${l.size} ${p}`, why: 'packed removes all padding, so the size is the plain sum of the member sizes.' };
  } },
  { id: 'init', ch: '01', make(r) {
    const a = r.rnd(1, 9), b = r.rnd(10, 19), c = r.rnd(20, 29), i = r.rnd(1, 3);
    const v = [0, 0, 0, 0, 0, 0]; v[i] = a; v[i + 1] = b; v[0] = c;
    return { q: Q, lang: 'c', code: prog(`struct S s = {.v = {[${i}] = ${a}, ${b}, [0] = ${c}}, .y = ${i}};\nprintf("%d %d %d %d %d %d\\n", s.v[0], s.v[${i}], s.v[${i + 1}], s.v[5], s.x, s.y);`, 'struct S { int x; int v[6]; int y; };\n'), ans: `${v[0]} ${v[i]} ${v[i + 1]} ${v[5]} 0 ${i}`, why: 'After a designator initialization continues with the next element. Everything not mentioned is zero.' };
  } },
  { id: 'value', ch: '04', make(r) {
    const x = r.rnd(1, 30), k = r.rnd(2, 9), n = r.rnd(31, 60);
    return { q: Q, lang: 'c', code: prog(`struct P a = {${x}, {1, 2}};\nstruct P b = f(a);\ng(&a);\na.v[1] += b.v[1];\nprintf("%d %d %d %d\\n", a.n, a.v[0], a.v[1], b.n);`, `struct P { int n; int v[2]; };\nstatic struct P f(struct P p) { p.n += ${k}; p.v[1] = ${n}; return p; }\nstatic void g(struct P *p) { p->v[0] = ${k}; p->n *= 2; }\n`), ans: `${2 * x} ${k} ${2 + n} ${x + k}`, why: 'f receives a full copy, the array included. g modifies the original.' };
  } },
  { id: 'fam', ch: '06', make(r) {
    const t = r.pick(['char', 'short', 'int', 'double']), h = r.pick([['int', 'char'], ['char', 'char'], ['short', 'char'], ['int', 'short']]), n = r.rnd(3, 20);
    const o = up(layout(h.map(prim)).off[1] + T[h[1]], T[t]), al = Math.max(T[h[0]], T[h[1]], T[t]), size = up(o, al);
    return { q: Q, lang: 'c', code: prog(`printf("%zu %zu %zu\\n", sizeof(struct S), offsetof(struct S, d), sizeof(struct S) + ${n} * sizeof(${t}));`, `#include <stddef.h>\nstruct S { ${h[0]} a; ${h[1]} b; ${t} d[]; };\n`), ans: `${size} ${o} ${size + n * T[t]}`, why: 'The flexible array adds no elements to sizeof, but its alignment counts. Its offset may lie inside the tail padding.' };
  } },
  { id: 'union', ch: '07', make(r) {
    const t = r.pick(['short', 'int', 'double']), n = r.rnd(3, 21), al = Math.max(T[t], 2), size = up(Math.max(T[t], n, 2), al), m = r.rnd(1, 3);
    return { q: Q, lang: 'c', code: prog(`printf("%zu %zu\\n", sizeof(union U), sizeof(struct S));`, `union U { ${t} a; char b[${n}]; short c; };\nstruct S { char t[${m}]; union U u; };\n`), ans: `${size} ${up(up(m, al) + size, al)}`, why: 'A union is as large as its largest member, rounded up to the strictest alignment.' };
  } },
  { id: 'pun', ch: '07', make(r) {
    const b = Array.from({ length: 4 }, () => r.rnd(17, 127)), h = x => x.toString(16).padStart(2, '0'), s = r.rnd(0, 1);
    return { q: 'What does the program print on x86-64?', lang: 'c', code: prog(`union U u = {.w = 0x${b.map(h).join('')}u};\nu.b[${s}] = 0x0f;\nprintf("%08x %02x %04x\\n", u.w, u.b[3], u.h[0]);`, '#include <stdint.h>\nunion U { uint32_t w; uint16_t h[2]; uint8_t b[4]; };\n'), ans: (() => { const c = [...b]; c[3 - s] = 15; return `${c.map(h).join('')} ${h(c[0])} ${h(c[2])}${h(c[3])}`; })(), why: 'In C all members share the same bytes, and on little-endian b[0] is the low byte.' };
  } },
  { id: 'enum', ch: '09', make(r) {
    const a = r.rnd(2, 9), c = r.rnd(20, 40), d = r.rnd(1, 5);
    return { q: Q, lang: 'c', code: prog('printf("%d %d %d %d\\n", B, D, E, N);', `enum { A = ${a}, B, C = ${c}, D, E = A - ${d}, N };\n`), ans: `${a + 1} ${c + 1} ${a - d} ${a - d + 1}`, why: 'An enumerator without a value is the previous one plus 1.' };
  } },
  { id: 'bf', ch: '10', make(r) {
    const w = r.rnd(3, 6), v = r.rnd(1 << w, (1 << w) * 3), s = r.rnd(1 << (w - 1), (1 << w) - 1);
    return { q: 'What does the program print with GCC on x86-64?', lang: 'c', code: prog(`struct F f = {0};\nint v = ${v}, s = ${s};\nf.u = (unsigned)v & ${(1 << w) - 1}u;\nf.s = s;\nprintf("%u %d %d\\n", f.u, f.s, f.u - ${1 << w} < 0);`, `struct F { unsigned u : ${w}; signed s : ${w}; };\n`), ans: `${v % (1 << w)} ${s - (1 << w)} 1`, why: 'The unsigned field keeps the low bits. The same bit pattern in a signed field has its top bit as the sign. A field narrower than int promotes to int, so the subtraction is signed.' };
  } },
  { id: 'bfsize', ch: '10', make(r) {
    const w = Array.from({ length: 4 }, () => r.rnd(3, 20));
    let bit = 0; for (const x of w) { if (Math.floor(bit / 32) !== Math.floor((bit + x - 1) / 32)) bit = up(bit, 32); bit += x; }
    return { q: 'What does the program print with GCC on x86-64?', lang: 'c', code: prog('printf("%zu\\n", sizeof(struct F));', `struct F { ${w.map((x, i) => `unsigned ${'abcd'[i]} : ${x};`).join(' ')} };\n`), ans: String(up(bit, 32) / 8), why: 'A field that would cross a 4-byte boundary of its type moves to the next unit.' };
  } },
  { id: 'mask', ch: '11', make(r) {
    const x = r.rnd(0x1000, 0xffff), lo = r.rnd(2, 8), n = r.rnd(3, 6), v = r.rnd(0, (1 << n) - 1), m = ((1 << n) - 1) << lo;
    return { q: Q, lang: 'c', code: prog(`unsigned x = 0x${x.toString(16)}u, m = ((1u << ${n}) - 1u) << ${lo};\nprintf("%u %x\\n", (x & m) >> ${lo}, (x & ~m) | ${v}u << ${lo});`), ans: `${(x & m) >> lo} ${((x & ~m) | (v << lo)).toString(16)}`, why: 'Extract with and plus shift. Insert by clearing the field with the inverted mask and or-ing the shifted value.' };
  } },
  { id: 'tricks', ch: '11', make(r) {
    let x = r.rnd(20, 4000); if (!(x & (x - 1))) x++;
    const pop = x.toString(2).split('1').length - 1;
    return { q: Q, lang: 'c', code: prog(`unsigned x = ${x}, n = 0;\nfor (unsigned y = x; y; y &= y - 1) n++;\nprintf("%u %u %u\\n", x & -x, x & (x - 1), n);`), ans: `${x & -x} ${x & (x - 1)} ${pop}`, why: 'x & -x isolates the lowest set bit, x & (x - 1) clears it, and clearing repeatedly counts the set bits.' };
  } },
  { id: 'bytes', ch: '12', make(r) {
    const v = r.rnd(300, 60000), w = r.rnd(130, 16000), h = x => x.toString(16).padStart(2, '0');
    return { q: Q, lang: 'c', code: prog(`unsigned v = ${v}, w = ${w};\nprintf("%02x%02x ", v >> 8 & 255, v & 255);\nprintf("%02x%02x\\n", (w & 127) | 128, w >> 7);`), ans: `${h(v >> 8)}${h(v & 255)} ${h((w & 127) | 128)}${h(w >> 7)}`, why: 'First big-endian bytes, then a LEB128 varint: low 7 bits first, with the top bit meaning that more follows.' };
  } },
  { id: 'agg', ch: '13', make(r) {
    const a = r.rnd(1, 9), b = r.rnd(10, 20), d = r.rnd(30, 40), k = r.rnd(2, 5);
    return { q: Q, lang: 'cpp', code: `#include <iostream>\nstruct P { int x = ${d}; int y = ${b}; int z{}; };\nint main() {\n    P p{${a}};\n    P q{.y = ${k}};\n    auto [x, y, z] = q;\n    x += 100;\n    auto &[u, v, w] = p;\n    w = u * ${k};\n    std::cout << p.x << ' ' << p.y << ' ' << p.z << ' ' << q.x << ' ' << y << '\\n';\n}`, ans: `${a} ${b} ${a * k} ${d} ${k}`, why: 'Members without an initializer take their default member initializer. auto [..] binds to a copy, auto &[..] to the object itself.' };
  } },
  { id: 'cmp', ch: '03', make(r) {
    const a = [r.rnd(1, 3), r.rnd(1, 9)], b = [r.rnd(1, 3), r.rnd(1, 9)], lt = a[0] !== b[0] ? a[0] < b[0] : a[1] < b[1], eq = a[0] === b[0] && a[1] === b[1];
    return { q: Q, lang: 'cpp', code: `#include <compare>\n#include <iostream>\nstruct V { int major, minor; auto operator<=>(const V &) const = default; };\nint main() {\n    V a{${a}}, b{${b}};\n    std::cout << (a < b) << (a == b) << (a >= b) << '\\n';\n}`.replaceAll(`{${a}}`, `{${a.join(', ')}}`).replaceAll(`{${b}}`, `{${b.join(', ')}}`), ans: `${+lt}${+eq}${+!lt}`, why: 'A defaulted <=> compares members in declaration order and also provides ==.' };
  } },
  { id: 'soa', ch: '14', make(r) {
    const n = r.rnd(10, 90), l = layout([prim('char'), prim('double'), prim('int')]);
    return { q: Q, lang: 'c', code: prog(`printf("%zu %zu\\n", ${n} * sizeof(struct E), ${n} * (sizeof(char) + sizeof(double) + sizeof(int)));`, 'struct E { char tag; double w; int id; };\n'), ans: `${n * l.size} ${n * 13}`, why: 'An array of structures pays padding for every element, separate columns do not.' };
  } },
];
