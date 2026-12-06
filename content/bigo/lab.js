// Lab items: code whose complexity the student guesses before it is timed for growing n.
// Fields: id, ch (chapter), code (shown), prep (hidden, builds `in` from n outside the timer),
// prepNote (what prep builds, shown), call (expression over `in`, timed), ns (sizes, each run once),
// ok (right class), no (three wrong classes), why. Classes are the keys of CLASSES in lib/lab.js.
// The call must not change `in` in a way that changes its own cost: it is repeated in a batch.
// npm run check times every item and verifies that the growth matches `ok`.

const RANDOM = `static vector<int> prep(long long n) {
    vector<int> a(n);
    unsigned x = 12345;
    for (auto &v : a) { x = x * 1103515245u + 12345u; v = (x >> 8) % 1000000000; }
    return a;
}`;
const SORTED = `static vector<int> prep(long long n) {
    vector<int> a(n);
    for (long long i = 0; i < n; i++) a[i] = 3 * i;
    return a;
}`;
const STRING = `static string prep(long long n) {
    string s(n, 'a');
    for (long long i = 0; i < n; i += 3) s[i] = 'b';
    return s;
}`;

export default [
  // ---------- 02 notation
  {
    id: 'const-inner', ch: '02',
    code: `long long checksum(const vector<int> &a) {
    long long s = 0;
    for (size_t i = 0; i < a.size(); i++)
        for (int k = 0; k < 64; k++)
            s += (a[i] >> (k % 31)) & 1;
    return s;
}`,
    prep: RANDOM, prepNote: 'a vector of n random ints', call: 'checksum(in)',
    ns: [50000, 100000, 200000, 400000], ok: 'n', no: ['n^2', 'n log n', '1'],
    why: 'The inner loop always runs 64 times, whatever n is. 64 is a constant, so the total is 64·n = O(n). A nested loop is quadratic only when both bounds grow with n.',
  },
  {
    id: 'two-sizes', ch: '02',
    code: `long long work(long long n) {
    long long s = 0;
    for (long long i = 0; i < n; i++) s += i % 7;
    for (long long i = 0; i < n * n / 1000; i++) s += i % 5;
    return s;
}`,
    call: 'work(in)',
    ns: [20000, 40000, 80000, 160000], ok: 'n^2', no: ['n', 'n log n', 'n sqrt n'],
    why: 'The second loop runs n²/1000 times. Dividing by 1000 is a constant factor, and for large n it beats the first loop anyway: n + n²/1000 = O(n²). Doubling n multiplies the time by about 4.',
  },
  // ---------- 03 classes
  {
    id: 'triple', ch: '03',
    code: `long long triples(long long n) {
    long long c = 0;
    for (long long i = 0; i < n; i++)
        for (long long j = 0; j < n; j++)
            for (long long k = 0; k < n; k++)
                c += ((i ^ j ^ k) & 3) == 1;
    return c;
}`,
    call: 'triples(in)',
    ns: [80, 160, 320, 640], ok: 'n^3', no: ['n^2', 'n log n', '2^n'],
    why: 'Three independent loops of n each: n·n·n iterations. Doubling n multiplies the time by 8.',
  },
  {
    id: 'subsets', ch: '03',
    code: `int count_subsets(const vector<int> &w) {
    int n = w.size(), good = 0;
    for (int mask = 0; mask < (1 << n); mask++) {
        long long sum = 0;
        for (int i = 0; i < n; i++)
            if (mask >> i & 1) sum += w[i];
        good += sum % 3 == 0;
    }
    return good;
}`,
    prep: `static vector<int> prep(long long n) {
    vector<int> w(n);
    for (long long i = 0; i < n; i++) w[i] = i * 7 + 1;
    return w;
}`, prepNote: 'a vector of n small ints', call: 'count_subsets(in)',
    ns: [14, 16, 18, 20], ok: 'n 2^n', no: ['n^2', '2^n', 'n^3'],
    why: 'There are 2ⁿ masks and each one is summed over n bits: n·2ⁿ. Every +1 to n doubles the time (and a bit more): 14 to 20 is about 2⁶·20/14 ≈ 90 times slower.',
  },
  {
    id: 'divisors', ch: '03',
    code: `int count_divisors(long long n) {
    int c = 0;
    for (long long i = 1; i <= n / i; i++)
        if (n % i == 0) c += (i == n / i) ? 1 : 2;
    return c;
}`,
    call: 'count_divisors(in)',
    ns: [1000000000, 4000000000, 16000000000, 64000000000], ok: 'sqrt n', no: ['n', 'log n', 'n log n'],
    why: 'The loop stops when i > n / i, that is when i > √n. Divisors come in pairs (i, n/i), so √n steps are enough. n grows 64 times, the time only 8 times.',
  },
  // ---------- 04 loops
  {
    id: 'harmonic', ch: '04',
    code: `long long multiples(long long n) {
    long long c = 0;
    for (long long i = 1; i <= n; i++)
        for (long long j = i; j <= n; j += i)
            c += j & 1;
    return c;
}`,
    call: 'multiples(in)',
    ns: [250000, 500000, 1000000, 2000000], ok: 'n log n', no: ['n^2', 'n', 'n sqrt n'],
    why: 'For a given i the inner loop makes n/i steps. n/1 + n/2 + ... + n/n = n·(1 + 1/2 + ... + 1/n) ≈ n·ln n. The harmonic sum, not n².',
  },
  {
    id: 'halving', ch: '04',
    code: `long long halves(long long n) {
    long long c = 0;
    for (long long len = n; len > 0; len /= 2)
        for (long long j = 0; j < len; j++)
            c += j & 1;
    return c;
}`,
    call: 'halves(in)',
    ns: [1000000, 2000000, 4000000, 8000000], ok: 'n', no: ['n log n', 'log n', 'n^2'],
    why: 'The outer loop runs log n times, but the inner one gets shorter each time: n + n/2 + n/4 + ... < 2n. A geometric series is dominated by its first term, so the total is O(n), not O(n log n).',
  },
  {
    id: 'doubling-inner', ch: '04',
    code: `long long powers(long long n) {
    long long c = 0;
    for (long long i = 0; i < n; i++)
        for (long long j = 1; j < n; j *= 2)
            c += (i ^ j) & 1;
    return c;
}`,
    call: 'powers(in)',
    ns: [250000, 500000, 1000000, 2000000], ok: 'n log n', no: ['n^2', 'n', 'log n'],
    why: 'j doubles, so the inner loop runs about log₂ n times, for every one of the n values of i: n·log n.',
  },
  {
    id: 'triangle', ch: '04',
    code: `long long close_pairs(const vector<int> &a) {
    long long c = 0;
    for (size_t i = 0; i < a.size(); i++)
        for (size_t j = i + 1; j < a.size(); j++)
            c += abs(a[i] - a[j]) < 1000;
    return c;
}`,
    prep: RANDOM, prepNote: 'a vector of n random ints', call: 'close_pairs(in)',
    ns: [2500, 5000, 10000, 20000], ok: 'n^2', no: ['n log n', 'n', 'n^3'],
    why: 'j starts at i + 1, so there are n(n-1)/2 pairs. Halving is a constant factor: still O(n²), and doubling n still makes it 4 times slower.',
  },
  {
    id: 'two-pointers', ch: '04',
    code: `// a is sorted. Counts pairs i < j with a[i] + a[j] <= k.
long long pairs_le(const vector<int> &a, long long k) {
    long long cnt = 0;
    long long j = (long long)a.size() - 1;
    for (long long i = 0; i < (long long)a.size(); i++) {
        while (j > i && a[i] + a[j] > k) j--;
        if (j <= i) break;
        cnt += j - i;
    }
    return cnt;
}`,
    prep: SORTED, prepNote: 'a sorted vector of n ints', call: 'pairs_le(in, 3 * (long long)in.size())',
    ns: [500000, 1000000, 2000000, 4000000], ok: 'n', no: ['n^2', 'n log n', 'log n'],
    why: 'It looks like a loop inside a loop, but j only moves left and never comes back. Over the whole call, j-- runs at most n times and i++ at most n times: O(n) in total.',
  },
  {
    id: 'strlen-loop', ch: '04',
    code: `// Turns lowercase letters into uppercase, in place.
void upper(char *s) {
    for (size_t i = 0; i < strlen(s); i++)
        if (s[i] >= 'a' && s[i] <= 'z') s[i] -= 32;
}`,
    prep: STRING, prepNote: 'a string of n letters', call: '(upper(in.data()), in[0])',
    ns: [8000, 16000, 32000, 64000], ok: 'n^2', no: ['n', 'n log n', 'log n'],
    why: 'strlen walks the whole string on every check of the loop condition, and it cannot be moved out of the loop because the body writes to the same string. n checks of n characters: O(n²). Save the length in a variable first.',
  },
  // ---------- 05 recurrences
  {
    id: 'mergesort', ch: '05',
    code: `void msort(vector<int> &a, vector<int> &tmp, int lo, int hi) {
    if (hi - lo < 2) return;
    int mid = (lo + hi) / 2;
    msort(a, tmp, lo, mid);
    msort(a, tmp, mid, hi);
    merge(a.begin() + lo, a.begin() + mid, a.begin() + mid, a.begin() + hi, tmp.begin() + lo);
    copy(tmp.begin() + lo, tmp.begin() + hi, a.begin() + lo);
}
int sorted_copy(vector<int> a) {
    vector<int> tmp(a.size());
    msort(a, tmp, 0, a.size());
    return a[a.size() / 2];
}`,
    prep: RANDOM, prepNote: 'a vector of n random ints', call: 'sorted_copy(in)',
    ns: [125000, 250000, 500000, 1000000], ok: 'n log n', no: ['n^2', 'n', 'log n'],
    why: 'T(n) = 2T(n/2) + n: two halves plus a linear merge. Each of the log n levels of the recursion does n work in total, so n log n.',
  },
  {
    id: 'split-max', ch: '05',
    code: `int max_of(const int *a, int n) {
    if (n == 1) return a[0];
    int h = n / 2;
    return max(max_of(a, h), max_of(a + h, n - h));
}`,
    prep: RANDOM, prepNote: 'a vector of n random ints', call: 'max_of(in.data(), in.size())',
    ns: [250000, 500000, 1000000, 2000000], ok: 'n', no: ['n log n', 'log n', 'n^2'],
    why: 'T(n) = 2T(n/2) + O(1). The work per call is constant and the recursion tree has about 2n nodes: O(n). It splits like merge sort, but without the linear merge there is no extra log n.',
  },
  {
    id: 'shrinking-sum', ch: '05',
    code: `long long prefix_sums(const int *a, int n) {
    if (n == 0) return 0;
    long long s = 0;
    for (int i = 0; i < n; i++) s += a[i];
    return s + prefix_sums(a, n / 2);
}`,
    prep: RANDOM, prepNote: 'a vector of n random ints', call: 'prefix_sums(in.data(), in.size())',
    ns: [1000000, 2000000, 4000000, 8000000], ok: 'n', no: ['n log n', 'log n', 'n^2'],
    why: 'T(n) = T(n/2) + n. Only one recursive call, on half the size: n + n/2 + n/4 + ... < 2n. O(n).',
  },
  {
    id: 'three-halves', ch: '05',
    code: `long long f(const int *a, int n) {
    if (n <= 1) return n ? a[0] : 0;
    long long s = 0;
    for (int i = 0; i < n; i++) s += a[i] & 1;
    int h = n / 2;
    return s + f(a, h) + f(a + h / 2, h) + f(a + n - h, h);
}`,
    prep: RANDOM, prepNote: 'a vector of n random ints', call: 'f(in.data(), in.size())',
    ns: [8192, 16384, 32768, 65536], ok: 'n^1.58', no: ['n log n', 'n^2', 'n'],
    why: 'T(n) = 3T(n/2) + n. The master theorem: n^(log₂ 3) ≈ n^1.58 grows faster than the work n at the root, so the leaves win. Doubling n multiplies the time by 3. This is Karatsuba\'s recurrence.',
  },
  {
    id: 'fib', ch: '05',
    code: `long long fib(int n) {
    return n < 2 ? n : fib(n - 1) + fib(n - 2);
}`,
    call: 'fib(in)',
    ns: [22, 25, 28, 31], ok: 'phi^n', no: ['n', 'n^2', 'n log n'],
    why: 'Every call makes two calls, and the same values are recomputed again and again: the call tree has about 1.62ⁿ nodes (1.62 is the golden ratio). Each +1 to n multiplies the time by 1.62. With memoization it would be O(n).',
  },
  // ---------- 06 amortized
  {
    id: 'push-back', ch: '06',
    code: `size_t build(long long n) {
    vector<int> v;
    for (long long i = 0; i < n; i++) v.push_back(i);
    return v.size();
}`,
    call: 'build(in)',
    ns: [1000000, 2000000, 4000000, 8000000], ok: 'n', no: ['n log n', 'n^2', 'log n'],
    why: 'A single push_back can copy the whole vector, but the capacity doubles each time, so all the copies add up to 1 + 2 + 4 + ... < 2n. n pushes cost O(n) in total, amortized O(1) each.',
  },
  {
    id: 'grow-by-100', ch: '06',
    code: `size_t build(long long n) {
    vector<int> v;
    for (long long i = 0; i < n; i++) {
        if (v.size() == v.capacity()) v.reserve(v.capacity() + 100);
        v.push_back(i);
    }
    return v.size();
}`,
    call: 'build(in)',
    ns: [20000, 40000, 80000, 160000], ok: 'n^2', no: ['n', 'n log n', 'n sqrt n'],
    why: 'reserve gives exactly the capacity asked for, so the vector grows by 100 and copies everything every 100 pushes: 100 + 200 + 300 + ... ≈ n²/200. A fixed step makes it quadratic, only geometric growth keeps it linear.',
  },
  {
    id: 'next-greater', ch: '06',
    code: `long long next_greater_sum(const vector<int> &a) {
    vector<int> st;
    long long s = 0;
    for (int i = (int)a.size() - 1; i >= 0; i--) {
        while (!st.empty() && st.back() <= a[i]) st.pop_back();
        s += st.empty() ? -1 : st.back();
        st.push_back(a[i]);
    }
    return s;
}`,
    prep: RANDOM, prepNote: 'a vector of n random ints', call: 'next_greater_sum(in)',
    ns: [500000, 1000000, 2000000, 4000000], ok: 'n', no: ['n^2', 'n log n', 'log n'],
    why: 'One while loop can pop many elements, but each element is pushed once and popped at most once. n pushes and at most n pops: O(n) for the whole loop.',
  },
  // ---------- 07 cases
  {
    id: 'isort-sorted', ch: '07',
    code: `// a is already sorted.
int insertion_sort(vector<int> a) {
    for (size_t i = 1; i < a.size(); i++) {
        int x = a[i];
        size_t j = i;
        while (j > 0 && a[j - 1] > x) { a[j] = a[j - 1]; j--; }
        a[j] = x;
    }
    return a[a.size() / 2];
}`,
    prep: SORTED, prepNote: 'a sorted vector of n ints', call: 'insertion_sort(in)',
    ns: [1000000, 2000000, 4000000, 8000000], ok: 'n', no: ['n^2', 'n log n', 'log n'],
    why: 'Insertion sort is O(n + inversions). On sorted input the while loop stops at once every time: the best case, O(n). The worst case O(n²) comes from reversed input.',
  },
  {
    id: 'isort-reversed', ch: '07',
    code: `// a is sorted in decreasing order.
int insertion_sort(vector<int> a) {
    for (size_t i = 1; i < a.size(); i++) {
        int x = a[i];
        size_t j = i;
        while (j > 0 && a[j - 1] > x) { a[j] = a[j - 1]; j--; }
        a[j] = x;
    }
    return a[a.size() / 2];
}`,
    prep: `static vector<int> prep(long long n) {
    vector<int> a(n);
    for (long long i = 0; i < n; i++) a[i] = n - i;
    return a;
}`, prepNote: 'a vector of n ints in decreasing order', call: 'insertion_sort(in)',
    ns: [4000, 8000, 16000, 32000], ok: 'n^2', no: ['n', 'n log n', 'n^3'],
    why: 'Every new element has to travel to the very front: 1 + 2 + ... + (n-1) shifts. Reversed input has the most inversions, n(n-1)/2, which is the worst case.',
  },
  // ---------- 08 space
  {
    id: 'matrix-total', ch: '08',
    code: `// m is an n x n matrix stored row by row in one vector.
long long total(const vector<int> &m) {
    long long s = 0;
    for (int x : m) s += x & 7;
    return s;
}`,
    prep: `static vector<int> prep(long long n) {
    vector<int> m(n * n);
    for (long long i = 0; i < n * n; i++) m[i] = i % 13;
    return m;
}`, prepNote: 'an n x n matrix: one vector of n² ints', call: 'total(in)',
    ns: [80, 160, 320, 640], ok: 'n^2', no: ['n', 'n log n', 'n^3'],
    why: 'One loop, but over n² elements: here n is the side of the matrix, not the number of elements. Always ask what n is. Doubling the side makes four times as many cells.',
  },
  // ---------- 09 library
  {
    id: 'string-plus', ch: '09',
    code: `size_t build(long long n) {
    string s;
    for (long long i = 0; i < n; i++) s = s + 'x';
    return s.size();
}`,
    call: 'build(in)',
    ns: [10000, 20000, 40000, 80000], ok: 'n^2', no: ['n', 'n log n', '1'],
    why: 's + \'x\' builds a brand new string, copying all of s, and then it is assigned back. The copy grows with i: 1 + 2 + ... + n = O(n²). s += \'x\' appends in place and is O(n) in total.',
  },
  {
    id: 'string-append', ch: '09',
    code: `size_t build(long long n) {
    string s;
    for (long long i = 0; i < n; i++) s += 'x';
    return s.size();
}`,
    call: 'build(in)',
    ns: [1000000, 2000000, 4000000, 8000000], ok: 'n', no: ['n^2', 'n log n', '1'],
    why: '+= appends in place, and the string grows its capacity geometrically, like a vector: amortized O(1) per character, O(n) in total.',
  },
  {
    id: 'erase-front', ch: '09',
    code: `long long drain(long long n) {
    vector<int> v(n, 1);
    long long s = 0;
    while (!v.empty()) { s += v.front(); v.erase(v.begin()); }
    return s;
}`,
    call: 'drain(in)',
    ns: [1500, 3000, 6000, 12000], ok: 'n^2', no: ['n', 'n log n', 'log n'],
    why: 'erase(begin()) shifts all the remaining elements one step left: n-1, n-2, ... moves, O(n²). std::deque::pop_front, or reading with an index, does it in O(n).',
  },
  {
    id: 'deque-front', ch: '09',
    code: `long long drain(long long n) {
    deque<int> d(n, 1);
    long long s = 0;
    while (!d.empty()) { s += d.front(); d.pop_front(); }
    return s;
}`,
    call: 'drain(in)',
    ns: [100000, 200000, 400000, 800000], ok: 'n', no: ['n^2', 'n log n', 'log n'],
    why: 'A deque removes from the front in O(1): no element moves. n pops cost O(n).',
  },
  {
    id: 'set-insert', ch: '09',
    code: `size_t distinct(const vector<int> &a) {
    set<int> s;
    for (int x : a) s.insert(x);
    return s.size();
}`,
    prep: RANDOM, prepNote: 'a vector of n random ints', call: 'distinct(in)',
    ns: [62500, 125000, 250000, 500000], ok: 'n log n', no: ['n', 'n^2', 'log n'],
    why: 'std::set is a balanced tree: each insert is O(log n), and there are n of them.',
  },
  {
    id: 'find-dedup', ch: '09',
    code: `size_t distinct(const vector<int> &a) {
    vector<int> seen;
    for (int x : a)
        if (find(seen.begin(), seen.end(), x) == seen.end()) seen.push_back(x);
    return seen.size();
}`,
    prep: SORTED, prepNote: 'a vector of n different ints', call: 'distinct(in)',
    ns: [5000, 10000, 20000, 40000], ok: 'n^2', no: ['n', 'n log n', 'log n'],
    why: 'std::find is a linear scan of everything seen so far. With all values different, the k-th scan reads k elements: O(n²). An unordered_set makes each check O(1) on average.',
  },
  {
    id: 'lower-bound', ch: '09',
    code: `// a is sorted. 64 searches with different keys.
long long lookups(const vector<int> &a) {
    long long hits = 0;
    unsigned x = 1;
    for (int q = 0; q < 64; q++) {
        x = x * 1103515245u + 12345u;
        int key = x % (3 * a.size());
        hits += *lower_bound(a.begin(), a.end(), key) == key;
    }
    return hits;
}`,
    prep: `static vector<int> prep(long long n) {
    vector<int> a(n + 1);
    for (long long i = 0; i < n; i++) a[i] = 3 * i;
    a[n] = INT_MAX;
    return a;
}`, prepNote: 'a sorted vector of n ints', call: 'lookups(in)',
    ns: [1000, 10000, 100000, 1000000], ok: 'log n', no: ['n', '1', 'sqrt n'],
    why: 'lower_bound is a binary search: it halves the range each step, log₂ n steps. n grows 1000 times, the time only about 2 times (log 10⁶ / log 10³ = 2).',
  },
  // ---------- 11 lower bounds
  {
    id: 'counting-sort', ch: '11',
    code: `// Every value is in [0, 1000).
int median(const vector<int> &a) {
    vector<int> cnt(1000, 0);
    for (int x : a) cnt[x]++;
    long long seen = 0;
    for (int v = 0; v < 1000; v++) {
        seen += cnt[v];
        if (2 * seen > (long long)a.size()) return v;
    }
    return -1;
}`,
    prep: `static vector<int> prep(long long n) {
    vector<int> a(n);
    unsigned x = 7;
    for (auto &v : a) { x = x * 1103515245u + 12345u; v = (x >> 8) % 1000; }
    return a;
}`, prepNote: 'a vector of n random ints below 1000', call: 'median(in)',
    ns: [1000000, 2000000, 4000000, 8000000], ok: 'n', no: ['n log n', 'n^2', 'log n'],
    why: 'The Ω(n log n) bound is for sorting by comparisons. Counting does not compare: one pass over the data plus 1000 counters, O(n + 1000) = O(n).',
  },
  // ---------- 12 techniques
  {
    id: 'sieve', ch: '12',
    code: `int count_primes(long long n) {
    vector<char> comp(n + 1, 0);
    int c = 0;
    for (long long i = 2; i <= n; i++) {
        if (comp[i]) continue;
        c++;
        for (long long j = i * i; j <= n; j += i) comp[j] = 1;
    }
    return c;
}`,
    call: 'count_primes(in)',
    ns: [1000000, 2000000, 4000000, 8000000], ok: 'n log log n', no: ['n^2', 'n sqrt n', 'log n'],
    why: 'Each prime p crosses out n/p numbers, and only primes do it: n·(1/2 + 1/3 + 1/5 + ...) = n log log n. In practice it grows almost like n.',
  },
  {
    id: 'window-naive', ch: '12',
    code: `// The largest sum of a window of n/2 consecutive elements.
long long best_window(const vector<int> &a) {
    long long n = a.size(), k = n / 2, best = LLONG_MIN;
    for (long long l = 0; l + k <= n; l++) {
        long long s = 0;
        for (long long i = l; i < l + k; i++) s += a[i];
        best = max(best, s);
    }
    return best;
}`,
    prep: RANDOM, prepNote: 'a vector of n random ints', call: 'best_window(in)',
    ns: [4000, 8000, 16000, 32000], ok: 'n^2', no: ['n', 'n log n', 'n^3'],
    why: 'About n/2 windows, each summed from scratch over n/2 elements: n²/4 = O(n²). Prefix sums or a sliding window give O(n).',
  },
];
