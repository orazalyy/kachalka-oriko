// Question generators: the answer is computed here and verified against a real run by tools/check-quiz.js.
const prog = (body, pre = '') => `#include <iostream>\n${pre}int main() {\n${body.split('\n').map(l => '    ' + l).join('\n')}\n}`;
const Q = 'What does the program print?';
const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);

export default [
  { id: 'pairs', ch: '01', make(r) {
    const n = r.rnd(5, 40);
    return { q: Q, lang: 'cpp', code: prog(`int n = ${n}, c = 0;\nfor (int i = 0; i < n; i++)\n    for (int j = i + 1; j < n; j++) c++;\nstd::cout << c << '\\n';`), ans: `${n * (n - 1) / 2}`, why: `The inner body runs once per pair i < j: n(n-1)/2 = ${n * (n - 1) / 2}.` };
  } },
  { id: 'triangle', ch: '02', make(r) {
    const n = r.rnd(4, 20);
    let c = 0; for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) for (let k = 0; k <= j; k++) c++;
    return { q: Q, lang: 'cpp', code: prog(`int n = ${n};\nlong long c = 0;\nfor (int i = 0; i < n; i++)\n    for (int j = 0; j <= i; j++)\n        for (int k = 0; k <= j; k++) c++;\nstd::cout << c << '\\n';`), ans: `${c}`, why: `The count is n(n+1)(n+2)/6 = ${c}: Theta(n^3) with constant 1/6.` };
  } },
  { id: 'halving', ch: '03', make(r) {
    const n = r.rnd(50, 100000), d = r.pick([2, 3, 10]);
    let c = 0; for (let x = n; x > 0; x = Math.floor(x / d)) c++;
    return { q: Q, lang: 'cpp', code: prog(`int c = 0;\nfor (int x = ${n}; x > 0; x /= ${d}) c++;\nstd::cout << c << '\\n';`), ans: `${c}`, why: `Each step divides by ${d}: floor(log_${d} ${n}) + 1 = ${c} iterations.` };
  } },
  { id: 'harmonic', ch: '04', make(r) {
    const n = r.rnd(8, 60);
    let c = 0; for (let i = 1; i <= n; i++) c += Math.floor(n / i);
    return { q: Q, lang: 'cpp', code: prog(`int n = ${n}, steps = 0;\nfor (int i = 1; i <= n; i++)\n    for (int j = i; j <= n; j += i) steps++;\nstd::cout << steps << '\\n';`), ans: `${c}`, why: `The sum of floor(n / i) for i = 1..n is ${c}, about n ln n: the harmonic loop is Theta(n log n).` };
  } },
  { id: 'sqrtloop', ch: '04', make(r) {
    const n = r.rnd(30, 5000);
    const c = Math.floor(Math.sqrt(n));
    return { q: Q, lang: 'cpp', code: prog(`int n = ${n}, c = 0;\nfor (int i = 1; i <= n / i; i++) c++;\nstd::cout << c << '\\n';`), ans: `${c}`, why: `The loop runs while i * i <= n: floor(sqrt(${n})) = ${c} times.` };
  } },
  { id: 'twopointers', ch: '04', make(r) {
    const n = r.rnd(6, 12), a = r.shuffle(range(1, 30)).slice(0, n).sort((x, y) => x - y), s = a[r.rnd(0, n - 1)] + a[r.rnd(0, n - 1)];
    let c = 0; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (a[i] + a[j] === s) c++;
    return { q: Q, lang: 'cpp', code: `#include <iostream>\n#include <vector>\nint main() {\n    std::vector<int> a{${a.join(', ')}};\n    int s = ${s}, l = 0, r = (int)a.size() - 1, c = 0;\n    while (l < r) {\n        int t = a[l] + a[r];\n        if (t == s) { c++; l++; r--; }\n        else if (t < s) l++;\n        else r--;\n    }\n    std::cout << c << '\\n';\n}`, ans: `${c}`, why: 'With distinct sorted values two pointers find every pair with the given sum in O(n): each step moves at least one pointer inward.' };
  } },
  { id: 'fibcalls', ch: '05', make(r) {
    const n = r.rnd(5, 18);
    const F = [0, 1]; for (let i = 2; i <= n + 1; i++) F.push(F[i - 1] + F[i - 2]);
    return { q: Q, lang: 'cpp', code: prog(`std::cout << fib(${n}) << ' ' << calls << '\\n';`, 'long long calls = 0;\nint fib(int n) { calls++; return n < 2 ? n : fib(n - 1) + fib(n - 2); }\n'), ans: `${F[n]} ${2 * F[n + 1] - 1}`, why: `Naive Fibonacci makes 2F(n+1) - 1 = ${2 * F[n + 1] - 1} calls: exponential in n.` };
  } },
  { id: 'msdepth', ch: '05', make(r) {
    const n = r.rnd(3, 3000);
    const d = x => x > 1 ? 1 + Math.max(d(Math.floor(x / 2)), d(x - Math.floor(x / 2))) : 1;
    return { q: Q, lang: 'cpp', code: prog(`std::cout << depth(${n}) << '\\n';`, '#include <algorithm>\nint depth(int n) { return n > 1 ? 1 + std::max(depth(n / 2), depth(n - n / 2)) : 1; }\n'), ans: `${d(n)}`, why: `Halving until size 1 gives ceil(log2 ${n}) + 1 = ${d(n)} levels.` };
  } },
  { id: 'realloc', ch: '06', make(r) {
    const n = r.rnd(3, 5000);
    let caps = 0, cap = 0; for (let i = 0; i < n; i++) if (i + 1 > cap) { cap = cap ? cap * 2 : 1; caps++; }
    return { q: Q, lang: 'cpp', code: `#include <iostream>\n#include <vector>\nint main() {\n    std::vector<int> v;\n    int changes = 0;\n    std::size_t cap = v.capacity();\n    for (int i = 0; i < ${n}; i++) {\n        v.push_back(i);\n        if (v.capacity() != cap) { changes++; cap = v.capacity(); }\n    }\n    std::cout << changes << ' ' << cap << '\\n';\n}`, ans: `${caps} ${cap}`, why: `libstdc++ doubles the capacity: ${caps} reallocations up to ${cap}. The copies sum to less than 2n.` };
  } },
  { id: 'counter', ch: '06', make(r) {
    const n = r.rnd(5, 200);
    let flips = 0; for (let x = 0; x < n; x++) { let y = x; while (y & 1) { flips++; y >>= 1; } flips++; }
    return { q: Q, lang: 'cpp', code: prog(`unsigned x = 0;\nint flips = 0;\nfor (int k = 0; k < ${n}; k++) {\n    unsigned b = 1;\n    while (x & b) { x ^= b; b <<= 1; flips++; }\n    x |= b; flips++;\n}\nstd::cout << x << ' ' << flips << '\\n';`), ans: `${n} ${flips}`, why: `${n} increments flip ${flips} bits in total, less than 2n: amortized O(1) per increment.` };
  } },
  { id: 'inversions', ch: '07', make(r) {
    const n = r.rnd(4, 8), a = r.shuffle(range(1, n + 1));
    let inv = 0; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (a[i] > a[j]) inv++;
    return { q: Q, lang: 'cpp', code: `#include <iostream>\n#include <utility>\n#include <vector>\nint main() {\n    std::vector<int> a{${a.join(', ')}};\n    int shifts = 0;\n    for (std::size_t i = 1; i < a.size(); i++)\n        for (std::size_t j = i; j > 0 && a[j - 1] > a[j]; j--) { std::swap(a[j - 1], a[j]); shifts++; }\n    std::cout << shifts << '\\n';\n}`, ans: `${inv}`, why: `Insertion sort swaps exactly once per inversion; this input has ${inv}.` };
  } },
  { id: 'sizeofs', ch: '08', make(r) {
    const k = r.rnd(2, 50), t = r.pick([['char', 1], ['short', 2], ['int', 4], ['long long', 8], ['double', 8]]);
    return { q: Q, lang: 'cpp', code: `#include <array>\n#include <iostream>\nint main() {\n    std::array<${t[0]}, ${k}> a{};\n    std::cout << sizeof(a) << '\\n';\n}`, ans: `${k * t[1]}`, why: `std::array stores its elements inline: ${k} * ${t[1]} bytes.` };
  } },
  { id: 'listwalk', ch: '09', make(r) {
    const n = r.rnd(5, 30), k = r.rnd(1, n - 1);
    return { q: Q, lang: 'cpp', code: `#include <iostream>\n#include <list>\nint main() {\n    std::list<int> l;\n    for (int i = 0; i < ${n}; i++) l.push_back(i * i);\n    auto it = l.begin();\n    int steps = 0;\n    while (steps < ${k}) { ++it; steps++; }\n    std::cout << *it << ' ' << steps << '\\n';\n}`, ans: `${k * k} ${k}`, why: `A list iterator moves one node per step: reaching position ${k} takes ${k} steps, O(k), unlike a vector.` };
  } },
  { id: 'binsearch', ch: '11', make(r) {
    const n = r.rnd(10, 1000), x = r.rnd(0, n - 1);
    let lo = 0, hi = n, c = 0; while (lo < hi) { const m = (lo + hi) >> 1; c++; if (m < x) lo = m + 1; else hi = m; }
    return { q: Q, lang: 'cpp', code: prog(`int lo = 0, hi = ${n}, x = ${x}, c = 0;\nwhile (lo < hi) {\n    int m = lo + (hi - lo) / 2;\n    c++;\n    if (m < x) lo = m + 1; else hi = m;\n}\nstd::cout << lo << ' ' << c << '\\n';`), ans: `${lo} ${c}`, why: `Each probe halves [lo, hi): ${c} probes, at most ceil(log2 ${n}) + 1.` };
  } },
  { id: 'prefix', ch: '12', make(r) {
    const n = r.rnd(6, 10), a = Array.from({ length: n }, () => r.rnd(1, 20)), l = r.rnd(0, n - 2), rr = r.rnd(l + 1, n);
    const s = a.slice(l, rr).reduce((x, y) => x + y, 0);
    return { q: Q, lang: 'cpp', code: `#include <iostream>\n#include <vector>\nint main() {\n    std::vector<int> a{${a.join(', ')}};\n    std::vector<long long> p(a.size() + 1, 0);\n    for (std::size_t i = 0; i < a.size(); i++) p[i + 1] = p[i] + a[i];\n    std::cout << p[${rr}] - p[${l}] << '\\n';\n}`, ans: `${s}`, why: `p[r] - p[l] is the sum of a[l..r): O(1) per query after an O(n) pass.` };
  } },
  { id: 'nextgreater', ch: '12', make(r) {
    const n = r.rnd(5, 9), a = Array.from({ length: n }, () => r.rnd(1, 20));
    const nx = a.map((v, i) => { for (let j = i + 1; j < n; j++) if (a[j] > v) return j; return -1; });
    return { q: Q, lang: 'cpp', code: `#include <iostream>\n#include <vector>\nint main() {\n    std::vector<int> a{${a.join(', ')}};\n    std::vector<int> st, nxt(a.size(), -1);\n    for (int i = 0; i < (int)a.size(); i++) {\n        while (!st.empty() && a[st.back()] < a[i]) { nxt[st.back()] = i; st.pop_back(); }\n        st.push_back(i);\n    }\n    for (int x : nxt) std::cout << x << ' ';\n    std::cout << '\\n';\n}`, ans: nx.join(' '), why: 'A monotonic stack: each index is pushed and popped once, O(n) total, and gets the first strictly larger element to its right.' };
  } },
];
