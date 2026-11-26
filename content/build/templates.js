// Question generators: the answer is computed here and verified against a real run by tools/check-quiz.js.
const prog = (body, pre = '') => `#include <stdio.h>\n${pre}int main(void) {\n${body.split('\n').map(l => '    ' + l).join('\n')}\n}`;
const Q = 'What does the program print?';
const words = ['gym', 'core', 'io', 'net', 'plate', 'set', 'node', 'buffer', 'sub'];

export default [
  { id: 'atexit', ch: '01', make(r) {
    const n = r.rnd(2, 5), names = r.shuffle(['a', 'b', 'c', 'd', 'e']).slice(0, n);
    const pre = names.map(x => `static void ${x}(void) { printf("${x}"); }\n`).join('') + '#include <stdlib.h>\n';
    return { q: Q, lang: 'c', code: prog(`${names.map(x => `atexit(${x});`).join('\n')}\nprintf("main ");`, pre), ans: `main ${[...names].reverse().join('')}`, why: 'Returning from main calls exit, which runs atexit handlers in the reverse order of registration.' };
  } },
  { id: 'precedence', ch: '02', make(r) {
    const a = r.rnd(1, 9), b = r.rnd(1, 9), k = r.rnd(2, 5);
    return { q: Q, lang: 'c', code: prog(`printf("%d %d\\n", BAD(${a} + ${b}), ${k} * TWICE(${a}));`, `#define BAD(x) x * x\n#define TWICE(x) (x) + (x)\n`), ans: `${a + b * a + b} ${k * a + a}`, why: `BAD(${a} + ${b}) becomes ${a} + ${b} * ${a} + ${b}, and ${k} * TWICE(${a}) becomes ${k} * (${a}) + (${a}). Parenthesize parameters and the whole body.` };
  } },
  { id: 'twice-eval', ch: '02', make(r) {
    const i = r.rnd(1, 9), j = r.rnd(0, 12);
    const first = i > j ? i + 1 : j, after = i > j ? i + 2 : i + 1;
    return { q: Q, lang: 'c', code: prog(`int i = ${i}, j = ${j};\nint m = MAX(i++, j);\nprintf("%d %d\\n", m, i);`, '#define MAX(a, b) ((a) > (b) ? (a) : (b))\n'), ans: `${first} ${after}`, why: 'The argument i++ is copied into the expansion twice: it is evaluated in the comparison and again if its branch is chosen.' };
  } },
  { id: 'stringize', ch: '02', make(r) {
    const a = r.pick(['x', 'width', 'n']), b = r.rnd(2, 9), op = r.pick(['*', '+', '-']);
    const v = r.rnd(3, 9), res = op === '*' ? v * b : op === '+' ? v + b : v - b;
    return { q: Q, lang: 'c', code: prog(`int ${a} = ${v};\nSHOW(${a}  ${op}   ${b});`, '#define SHOW(e) printf("%s = %d\\n", #e, (e))\n'), ans: `${a} ${op} ${b} = ${res}`, why: '# turns the argument into a string, collapsing runs of whitespace between tokens into one space.' };
  } },
  { id: 'xstr', ch: '03', make(r) {
    const n = r.rnd(10, 99), name = r.pick(['VERSION', 'LIMIT', 'SIZE']);
    return { q: Q, lang: 'c', code: prog(`puts(STR(${name}));\nputs(XSTR(${name}));`, `#define STR(x) #x\n#define XSTR(x) STR(x)\n#define ${name} ${n}\n`), ans: `${name} ${n}`, why: 'An argument next to # is not expanded; the extra level in XSTR expands the macro first.' };
  } },
  { id: 'paste', ch: '03', make(r) {
    const n = r.rnd(1, 9), v1 = r.rnd(10, 50), v2 = r.rnd(51, 99);
    return { q: Q, lang: 'c', code: prog(`int var${n} = ${v1}, varN = ${v2};\nprintf("%d %d\\n", CAT(var, N), XCAT(var, N));`, `#define CAT(a, b) a##b\n#define XCAT(a, b) CAT(a, b)\n#define N ${n}\n`), ans: `${v2} ${v1}`, why: 'CAT pastes the raw tokens var and N; XCAT expands N first, giving var' + n + '.' };
  } },
  { id: 'selfref', ch: '03', make(r) {
    const v = r.rnd(1, 20), k = r.rnd(1, 9);
    return { q: Q, lang: 'c', code: prog(`printf("%d\\n", x);`, `int x = ${v};\n#define x (${k} + x)\n`), ans: `${v + k}`, why: 'Inside its own expansion the macro x is disabled, so (k + x) refers to the variable.' };
  } },
  { id: 'count', ch: '03', make(r) {
    const n = r.rnd(1, 5), args = Array.from({ length: n }, (_, i) => 'abcde'[i]).join(', ');
    return { q: Q, lang: 'c', code: prog(`printf("%d\\n", COUNT(${args}));`, '#define COUNT(...) COUNT_(__VA_ARGS__, 5, 4, 3, 2, 1, 0)\n#define COUNT_(a, b, c, d, e, N, ...) N\n'), ans: `${n}`, why: 'The arguments push the number list to the right, so the count lands in the sixth position.' };
  } },
  { id: 'generic', ch: '03', make(r) {
    const cases = [['int', 'int'], ['short', 'other'], ['const int', 'int'], ['double', 'double'], ['float', 'other'], ['long', 'long'], ['char', 'other']];
    const pick = r.shuffle(cases).slice(0, 3);
    const decls = pick.map(([t], i) => `${t} v${i} = 1;`).join('\n');
    return { q: Q, lang: 'c', code: prog(`${decls}\nprintf("%s %s %s\\n", T(v0), T(v1), T(v2));`, '#define T(x) _Generic((x), int: "int", long: "long", double: "double", default: "other")\n'), ans: pick.map(p => p[1]).join(' '), why: '_Generic drops qualifiers (const int matches int) but does no promotions, so short, char and float go to default.' };
  } },
  { id: 'ifarith', ch: '04', make(r) {
    const a = r.rnd(1, 9), unsig = r.rnd(0, 1);
    const cond = unsig ? `-${a} < 0u` : `-${a} < 0`, res = unsig ? 'false' : 'true';
    return { q: Q, lang: 'c', code: prog(`#if ${cond}\nputs("true");\n#else\nputs("false");\n#endif`), ans: res, why: unsig ? `In #if, as in C, -${a} is converted to unsigned when compared with 0u, giving a huge value.` : 'Both operands are signed, so the comparison is the ordinary one.' };
  } },
  { id: 'undef', ch: '04', make(r) {
    const a = r.rnd(1, 9), name = r.pick(['HAVE_SSE', 'FEATURE_X', 'USE_FAST']);
    return { q: Q, lang: 'c', code: prog(`#if ${name} + ${a} == ${a}\nputs("unknown is zero");\n#else\nputs("defined");\n#endif`), ans: 'unknown is zero', why: 'An identifier that is not a macro becomes 0 in #if. -Wundef warns about it.' };
  } },
  { id: 'tentative', ch: '05', make(r) {
    const v = r.rnd(2, 40);
    return { q: Q, lang: 'c', code: prog('printf("%d %d\\n", counter, other);', `int counter;\nint counter = ${v};\nint counter;\nint other;\n`), ans: `${v} 0`, why: 'In one C translation unit, tentative definitions and one real definition all mean the same object; a lone tentative definition becomes zero.' };
  } },
  { id: 'staticlocal', ch: '05', make(r) {
    const n = r.rnd(2, 6), step = r.rnd(1, 5);
    return { q: Q, lang: 'c', code: prog(`for (int i = 0; i < ${n}; i++) next();\nprintf("%d\\n", next());`, `static int next(void) { static int id; id += ${step}; return id; }\n`), ans: `${step * (n + 1)}`, why: 'A static local is initialized once and keeps its value between calls.' };
  } },
  { id: 'weak', ch: '06', make(r) {
    const v = r.rnd(1, 50);
    return { q: Q, lang: 'c', code: prog(`printf("%d %s\\n", level, plugin ? "plugin" : "none");`, `__attribute__((weak)) int level = ${v};\n__attribute__((weak)) void plugin(void);\n`), ans: `${v} none`, why: 'Nothing overrides the weak definition, and an undefined weak function has the address 0.' };
  } },
  { id: 'typeid', ch: '08', make(r) {
    const ns = r.shuffle(words.slice(0, 4)).slice(0, r.rnd(1, 2)), cls = r.pick(words.slice(4));
    const open = ns.map(n => `namespace ${n} { `).join(''), close = '}'.repeat(ns.length);
    const mangled = `N${ns.map(n => n.length + n).join('')}${cls.length}${cls}E`;
    return { q: Q, lang: 'cpp', code: `#include <iostream>\n#include <typeinfo>\n${open}struct ${cls} {}; ${close}\nint main() {\n    std::cout << typeid(${ns.join('::')}::${cls}).name() << '\\n';\n}`, ans: mangled, why: 'GCC returns the Itanium-mangled name: N, each component with its length, E.' };
  } },
  { id: 'initorder', ch: '11', make(r) {
    const k = r.rnd(1, 9), d = r.rnd(10, 20);
    return { q: Q, lang: 'cpp', code: `#include <cstdio>\nstruct V { const char *n; int v; V(const char *n, int v) : n(n), v(v) { std::printf("+%s=%d ", n, v); } ~V() { std::printf("-%s ", n); } };\nV &config() { static V s("s", ${k}); return s; }\nV first("first", ${d});\nV second("second", config().v + 1);\nint main() { std::printf("| "); }`, ans: `+first=${d} +s=${k} +second=${k + 1} | -second -s -first`, why: 'Globals of one file are built in order; the function-local static is built on the first call, inside second\'s initializer. Destruction runs in the reverse order of completed construction, so s dies after second.' };
  } },
  { id: 'ndebug', ch: '13', make(r) {
    const n = r.rnd(2, 5), nd = r.rnd(0, 1);
    return { q: Q, lang: 'c', code: `#include <stdio.h>\n${nd ? '#define NDEBUG\n' : ''}#include <assert.h>\nint main(void) {\n    int calls = 0;\n${Array.from({ length: n }, () => '    assert(++calls > 0);').join('\n')}\n    printf("%d\\n", calls);\n}`, ans: `${nd ? 0 : n}`, why: nd ? 'With NDEBUG defined before <assert.h>, assert expands to nothing, side effects included.' : 'Without NDEBUG every assert evaluates its expression.' };
  } },
];
