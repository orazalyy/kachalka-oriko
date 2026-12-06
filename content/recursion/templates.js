// Question generators: the answer is computed here and verified against a real run by tools/check-quiz.js.
const prog = (body, pre = '') => `#include <iostream>\n${pre}int main() {\n${body.split('\n').map(l => '    ' + l).join('\n')}\n}`;
const Q = 'What does the program print?';
const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);

export default [
  { id: 'byref', ch: '01', make(r) {
    const a = r.rnd(1, 50), b = r.rnd(1, 50), k = r.rnd(2, 9);
    return { q: Q, lang: 'cpp', code: prog(`int a = ${a}, b = ${b};\nf(a, b);\nstd::cout << a << ' ' << b << '\\n';`, `void f(int x, int& y) { x *= ${k}; y += x; }\n`), ans: `${a} ${b + a * k}`, why: `x is a copy, so a stays ${a}; y is a reference to b, which becomes ${b} + ${a} * ${k} = ${b + a * k}.` };
  } },
  { id: 'overload', ch: '01', make(r) {
    const a = r.rnd(2, 40), b = r.rnd(2, 40);
    return { q: Q, lang: 'cpp', code: prog(`std::cout << g(${a}) << ' ' << g(${a}.5) << ' ' << g(${a}, ${b}) << '\\n';`, 'int g(int x) { return x + 1; }\nint g(double) { return -1; }\nint g(int x, int y) { return x * y; }\n'), ans: `${a + 1} -1 ${a * b}`, why: 'Overload resolution picks the exact match: g(int) for an int literal, g(double) for a double literal, g(int, int) for two arguments.' };
  } },
  { id: 'statics', ch: '02', make(r) {
    const n = r.rnd(3, 9);
    return { q: Q, lang: 'cpp', code: prog(`int s = 0;\nfor (int i = 0; i < ${n}; i++) s = tick();\nstd::cout << s << '\\n';`, 'int tick() { static int c = 0; int local = 0; local++; c += local; return c; }\n'), ans: `${n}`, why: `The static c lives outside the stack frame and keeps its value between calls; local is recreated as 0 every call. After ${n} calls c is ${n}.` };
  } },
  { id: 'digitsum', ch: '03', make(r) {
    const n = r.rnd(1000, 99999999);
    const s = String(n).split('').reduce((x, y) => x + +y, 0), d = String(n).length;
    return { q: Q, lang: 'cpp', code: prog(`int calls = 0;\nstd::cout << ds(${n}, calls) << ' ' << calls << '\\n';`, 'int ds(int n, int& calls) { calls++; return n < 10 ? n : n % 10 + ds(n / 10, calls); }\n'), ans: `${s} ${d}`, why: `Each call strips one digit; the base case is a single digit. ${d} digits make ${d} calls and the sum is ${s}.` };
  } },
  { id: 'gcd', ch: '03', make(r) {
    const a = r.rnd(10, 5000), b = r.rnd(10, 5000);
    let x = a, y = b, c = 1; while (y) { [x, y] = [y, x % y]; c++; }
    return { q: Q, lang: 'cpp', code: prog(`int calls = 0;\nstd::cout << gcd(${a}, ${b}, calls) << ' ' << calls << '\\n';`, 'int gcd(int a, int b, int& calls) { calls++; return b == 0 ? a : gcd(b, a % b, calls); }\n'), ans: `${x} ${c}`, why: `Euclid: gcd(a, b) = gcd(b, a mod b) until b is 0. The gcd is ${x}, reached in ${c} calls.` };
  } },
  { id: 'prepost', ch: '04', make(r) {
    const n = r.rnd(2, 6);
    const out = []; const f = k => { if (k === 0) return; out.push(k); f(k - 1); out.push(k); }; f(n);
    return { q: Q, lang: 'cpp', code: prog(`f(${n});\nstd::cout << '\\n';`, 'void f(int n) {\n    if (n == 0) return;\n    std::cout << n << \' \';\n    f(n - 1);\n    std::cout << n << \' \';\n}\n'), ans: out.join(' '), why: 'Output before the call appears on the way down (n..1), output after the call on the way back up (1..n).' };
  } },
  { id: 'calltree', ch: '04', make(r) {
    const n = r.rnd(3, 15);
    const T = k => k <= 1 ? 1 : 1 + T(k - 1) + T(k - 2);
    return { q: Q, lang: 'cpp', code: prog(`g(${n});\nstd::cout << calls << '\\n';`, 'int calls = 0;\nvoid g(int n) { calls++; if (n <= 1) return; g(n - 1); g(n - 2); }\n'), ans: `${T(n)}`, why: `C(n) = 1 + C(n-1) + C(n-2) with C(0) = C(1) = 1 gives ${T(n)} calls: the call tree grows like Fibonacci.` };
  } },
  { id: 'mutual', ch: '04', make(r) {
    const n = r.rnd(3, 40);
    return { q: Q, lang: 'cpp', code: prog(`std::cout << is_even(${n}) << is_odd(${n}) << '\\n';`, 'bool is_odd(int n);\nbool is_even(int n) { return n == 0 ? true : is_odd(n - 1); }\nbool is_odd(int n) { return n == 0 ? false : is_even(n - 1); }\n'), ans: n % 2 ? '01' : '10', why: `The functions alternate down to 0; ${n} is ${n % 2 ? 'odd' : 'even'}. bool prints as 1 or 0.` };
  } },
  { id: 'accum', ch: '05', make(r) {
    const n = r.rnd(3, 12), m = r.rnd(2, 5);
    let acc = 1; for (let i = 1; i <= n; i++) acc = (acc * m + i) % 1000;
    return { q: Q, lang: 'cpp', code: prog(`std::cout << h(1, 1) << '\\n';`, `int h(int i, int acc) { return i > ${n} ? acc : h(i + 1, (acc * ${m} + i) % 1000); }\n`), ans: `${acc}`, why: `A tail-recursive loop with an accumulator: acc = (acc * ${m} + i) % 1000 for i = 1..${n} gives ${acc}.` };
  } },
  { id: 'fastpow', ch: '06', make(r) {
    const a = r.rnd(2, 9), b = r.rnd(5, 60);
    let c = 0; const f = k => { c++; if (k === 0) return; f(Math.floor(k / 2)); }; f(b);
    let p = 1n; for (let i = 0; i < b; i++) p = p * BigInt(a) % 1000007n;
    return { q: Q, lang: 'cpp', code: prog(`std::cout << pw(${a}, ${b}) << ' ' << calls << '\\n';`, 'int calls = 0;\nlong long pw(long long a, int b) {\n    calls++;\n    if (b == 0) return 1;\n    long long h = pw(a, b / 2);\n    long long r = h * h % 1000007;\n    return b % 2 ? r * a % 1000007 : r;\n}\n'), ans: `${p} ${c}`, why: `Squaring halves the exponent: ${c} calls for b = ${b} (floor(log2 b) + 2), and ${a}^${b} mod 1000007 = ${p}.` };
  } },
  { id: 'bsearch', ch: '06', make(r) {
    const n = r.rnd(8, 14), a = r.shuffle(range(1, 60)).slice(0, n).sort((x, y) => x - y), x = r.pick([...a, r.rnd(1, 60)]);
    let c = 0; const f = (lo, hi) => { c++; if (lo >= hi) return -1; const m = lo + Math.floor((hi - lo) / 2); if (a[m] === x) return m; return a[m] < x ? f(m + 1, hi) : f(lo, m); };
    const res = f(0, n);
    return { q: Q, lang: 'cpp', code: `#include <iostream>\n#include <vector>\nstd::vector<int> a{${a.join(', ')}};\nint calls = 0;\nint find(int x, int lo, int hi) {\n    calls++;\n    if (lo >= hi) return -1;\n    int m = lo + (hi - lo) / 2;\n    if (a[m] == x) return m;\n    return a[m] < x ? find(x, m + 1, hi) : find(x, lo, m);\n}\nint main() {\n    int i = find(${x}, 0, (int)a.size());\n    std::cout << i << ' ' << calls << '\\n';\n}`, ans: `${res} ${c}`, why: `Each call halves [lo, hi): the answer is ${res} after ${c} calls.` };
  } },
  { id: 'subsets', ch: '07', make(r) {
    const n = r.rnd(4, 10), k = r.rnd(1, n - 1);
    const C = (a, b) => { let x = 1; for (let i = 0; i < b; i++) x = x * (a - i) / (i + 1); return Math.round(x); };
    return { q: Q, lang: 'cpp', code: prog(`gen(0, 0);\nstd::cout << cnt << '\\n';`, `int cnt = 0;\nvoid gen(int i, int taken) {\n    if (taken == ${k}) { cnt++; return; }\n    if (i == ${n}) return;\n    gen(i + 1, taken + 1);\n    gen(i + 1, taken);\n}\n`), ans: `${C(n, k)}`, why: `Include-or-exclude recursion reaches taken == ${k} once per combination: C(${n}, ${k}) = ${C(n, k)}.` };
  } },
  { id: 'perms', ch: '07', make(r) {
    const n = r.rnd(3, 5), k = r.rnd(1, [1, 1, 2, 6, 24, 120][n] - 1);
    const all = []; const g = (p, used) => { if (p.length === n) { all.push(p.join('')); return; } for (let i = 1; i <= n; i++) if (!used[i]) { used[i] = 1; g([...p, i], used); used[i] = 0; } }; g([], []);
    return { q: Q, lang: 'cpp', code: `#include <iostream>\n#include <string>\n#include <vector>\nint n = ${n}, cnt = 0;\nstd::vector<bool> used(n + 1);\nvoid g(std::string& p) {\n    if ((int)p.size() == n) { if (++cnt == ${k + 1}) std::cout << p << '\\n'; return; }\n    for (int i = 1; i <= n; i++) if (!used[i]) {\n        used[i] = true; p.push_back('0' + i);\n        g(p);\n        p.pop_back(); used[i] = false;\n    }\n}\nint main() {\n    std::string p;\n    g(p);\n}`, ans: all[k], why: `Trying values in increasing order lists permutations lexicographically; the ${k + 1}-th one is ${all[k]}.` };
  } },
  { id: 'queens', ch: '08', make(r) {
    const n = r.rnd(4, 8), A = [0, 1, 0, 0, 2, 10, 4, 40, 92];
    return { q: Q, lang: 'cpp', code: prog(`std::cout << solve(0, 0, 0, 0) << '\\n';`, `const int N = ${n};\nint solve(int row, int cols, int d1, int d2) {\n    if (row == N) return 1;\n    int total = 0;\n    for (int c = 0; c < N; c++) {\n        if (cols >> c & 1 || d1 >> (row + c) & 1 || d2 >> (row - c + N) & 1) continue;\n        total += solve(row + 1, cols | 1 << c, d1 | 1 << (row + c), d2 | 1 << (row - c + N));\n    }\n    return total;\n}\n`), ans: `${A[n]}`, why: `Backtracking places one queen per row and tracks used columns and diagonals in bitmasks; ${n} queens have ${A[n]} solutions.` };
  } },
  { id: 'memo', ch: '09', make(r) {
    const n = r.rnd(10, 80);
    let a = 0n, b = 1n; for (let i = 0; i < n; i++) [a, b] = [b, a + b];
    return { q: Q, lang: 'cpp', code: prog(`std::cout << fib(${n}) << ' ' << calls << '\\n';`, '#include <vector>\nstd::vector<long long> memo(100, -1);\nint calls = 0;\nlong long fib(int n) {\n    calls++;\n    if (n < 2) return n;\n    if (memo[n] != -1) return memo[n];\n    return memo[n] = fib(n - 1) + fib(n - 2);\n}\n'), ans: `${a} ${2 * n - 1}`, why: `With the memo every n >= 2 is computed once and makes two calls, one of them a memo hit: 2n - 1 = ${2 * n - 1} calls instead of an exponential number.` };
  } },
  { id: 'gridpaths', ch: '09', make(r) {
    const n = r.rnd(2, 9), m = r.rnd(2, 9);
    const C = (a, b) => { let x = 1n; for (let i = 0n; i < BigInt(b); i++) x = x * (BigInt(a) - i) / (i + 1n); return x; };
    return { q: Q, lang: 'cpp', code: prog(`std::cout << paths(${n - 1}, ${m - 1}) << '\\n';`, '#include <map>\n#include <utility>\nstd::map<std::pair<int, int>, long long> memo;\nlong long paths(int r, int c) {\n    if (r == 0 || c == 0) return 1;\n    auto it = memo.find({r, c});\n    if (it != memo.end()) return it->second;\n    return memo[{r, c}] = paths(r - 1, c) + paths(r, c - 1);\n}\n'), ans: `${C(n + m - 2, n - 1)}`, why: `Paths in a ${n} x ${m} grid moving right or down: C(${n + m - 2}, ${n - 1}) = ${C(n + m - 2, n - 1)}.` };
  } },
  { id: 'treeheight', ch: '10', make(r) {
    const k = r.rnd(4, 9), keys = r.shuffle(range(1, 40)).slice(0, k);
    const ins = (t, v) => t ? (v < t.v ? { ...t, l: ins(t.l, v) } : { ...t, r: ins(t.r, v) }) : { v, l: null, r: null };
    let t = null; for (const v of keys) t = ins(t, v);
    const h = x => x ? 1 + Math.max(h(x.l), h(x.r)) : 0, post = x => x ? [...post(x.l), ...post(x.r), x.v] : [];
    return { q: Q, lang: 'cpp', code: `#include <algorithm>\n#include <iostream>\n#include <memory>\nstruct Node { int v; std::unique_ptr<Node> l, r; };\nvoid insert(std::unique_ptr<Node>& t, int v) {\n    if (!t) { t = std::make_unique<Node>(Node{v, nullptr, nullptr}); return; }\n    insert(v < t->v ? t->l : t->r, v);\n}\nint height(const Node* t) { return t ? 1 + std::max(height(t->l.get()), height(t->r.get())) : 0; }\nvoid post(const Node* t) { if (!t) return; post(t->l.get()); post(t->r.get()); std::cout << t->v << ' '; }\nint main() {\n    std::unique_ptr<Node> root;\n    for (int v : {${keys.join(', ')}}) insert(root, v);\n    post(root.get());\n    std::cout << height(root.get()) << '\\n';\n}`, ans: `${post(t).join(' ')} ${h(t)}`, why: `Insert into a binary search tree, then postorder prints left, right, node. The height is ${h(t)}.` };
  } },
  { id: 'parse', ch: '11', make(r) {
    const a = r.rnd(1, 9), b = r.rnd(1, 9), c = r.rnd(1, 9), d = r.rnd(1, 9);
    const e = r.pick([`${a}+${b}*${c}-${d}`, `(${a}+${b})*${c}-${d}`, `${a}*(${b}-${c})+${d}`, `-${a}+${b}*(${c}+${d})`]);
    return { q: Q, lang: 'cpp', code: `#include <cctype>\n#include <iostream>\n#include <string>\nstd::string s = "${e}";\nstd::size_t p = 0;\nlong expr();\nlong atom() {\n    if (s[p] == '-') { p++; return -atom(); }\n    if (s[p] == '(') { p++; long v = expr(); p++; return v; }\n    long v = 0;\n    while (p < s.size() && isdigit(s[p])) v = v * 10 + (s[p++] - '0');\n    return v;\n}\nlong term() {\n    long v = atom();\n    while (p < s.size() && s[p] == '*') { p++; v *= atom(); }\n    return v;\n}\nlong expr() {\n    long v = term();\n    while (p < s.size() && (s[p] == '+' || s[p] == '-')) { char o = s[p++]; long t = term(); v = o == '+' ? v + t : v - t; }\n    return v;\n}\nint main() { std::cout << expr() << '\\n'; }`, ans: `${Function(`return ${e}`)()}`, why: `One function per precedence level: expr handles + and -, term handles *, atom handles numbers, unary minus and parentheses. ${e} = ${Function(`return ${e}`)()}.` };
  } },
  { id: 'flood', ch: '12', make(r) {
    const h = 4, w = r.rnd(4, 6), g = Array.from({ length: h }, () => Array.from({ length: w }, () => r.pick(['.', '.', '#'])).join(''));
    const seen = g.map(row => row.split('').map(() => false)); let regions = 0, best = 0;
    const f = (i, j) => { if (i < 0 || j < 0 || i >= h || j >= w || g[i][j] === '#' || seen[i][j]) return 0; seen[i][j] = true; return 1 + f(i + 1, j) + f(i - 1, j) + f(i, j + 1) + f(i, j - 1); };
    for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) if (g[i][j] === '.' && !seen[i][j]) { regions++; best = Math.max(best, f(i, j)); }
    return { q: Q, lang: 'cpp', code: `#include <algorithm>\n#include <iostream>\n#include <string>\n#include <vector>\nstd::vector<std::string> g{${g.map(x => `"${x}"`).join(', ')}};\nint fill(int i, int j) {\n    if (i < 0 || j < 0 || i >= (int)g.size() || j >= (int)g[0].size() || g[i][j] != '.') return 0;\n    g[i][j] = 'x';\n    return 1 + fill(i + 1, j) + fill(i - 1, j) + fill(i, j + 1) + fill(i, j - 1);\n}\nint main() {\n    int regions = 0, best = 0;\n    for (int i = 0; i < (int)g.size(); i++)\n        for (int j = 0; j < (int)g[0].size(); j++)\n            if (g[i][j] == '.') { regions++; best = std::max(best, fill(i, j)); }\n    std::cout << regions << ' ' << best << '\\n';\n}`, ans: `${regions} ${best}`, why: `Flood fill marks each 4-connected region of '.' once: ${regions} regions, the largest has ${best} cells.` };
  } },
  { id: 'recurlambda', ch: '13', make(r) {
    const n = r.rnd(3, 12);
    let f = 1n; for (let i = 2n; i <= BigInt(n); i++) f *= i;
    return { q: Q, lang: 'cpp', code: prog(`auto fact = [](auto&& self, int n) -> long long { return n <= 1 ? 1 : n * self(self, n - 1); };\nstd::cout << fact(fact, ${n}) << '\\n';`), ans: `${f}`, why: `A lambda cannot name itself, so it receives itself as the self parameter. ${n}! = ${f}.` };
  } },
  { id: 'hanoi', ch: '14', make(r) {
    const n = r.rnd(2, 15);
    return { q: Q, lang: 'cpp', code: prog(`std::cout << hanoi(${n}, 'A', 'C', 'B') << '\\n';`, 'long long hanoi(int n, char from, char to, char via) {\n    if (n == 0) return 0;\n    return hanoi(n - 1, from, via, to) + 1 + hanoi(n - 1, via, to, from);\n}\n'), ans: `${2 ** n - 1}`, why: `M(n) = 2M(n-1) + 1 with M(0) = 0 gives 2^n - 1 = ${2 ** n - 1} moves.` };
  } },
];
