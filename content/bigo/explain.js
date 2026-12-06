// Rubrics for "explain it to a child", one per chapter.
// points: the ideas an explanation must state (idea is for the grader, hint is shown to the student when it is missing).
// traps: wrong beliefs that fail an explanation (right is shown to the student when one is found).
// good / bad: sample explanations; `npm run check-explain` sends them to Gemini: good must pass, bad must fail on a trap.
export default {
  '01': {
    points: [
      { id: 'steps', idea: 'Instead of timing in seconds, we count basic steps (operations) the program does, because seconds depend on the computer, the compiler and its settings.', hint: 'Why is "it took 2 seconds" a bad way to say how fast an algorithm is?' },
      { id: 'n', idea: 'The cost is described as a function of the input size n (how much data the program gets): more data, more steps.', hint: 'What do we compare the number of steps with?' },
      { id: 'loops', idea: 'Loops repeat steps: a loop over n elements does about n steps, and a loop inside such a loop does about n times n.', hint: 'How do you count the steps of a loop, and of a loop inside a loop?' },
      { id: 'growth', idea: 'For big inputs what matters is how fast the count grows with n, not the exact number or small constant details.', hint: 'When n is a million, which part of the step count decides everything?' },
    ],
    traps: [
      { id: 'seconds', wrong: 'An algorithm\'s speed is best described by the number of seconds it takes.', right: 'Seconds change with the computer, the compiler and the data. We count steps as a function of n.' },
      { id: 'lines', wrong: 'The cost of code equals the number of lines in it, so a shorter program is faster.', right: 'One line can run once or a billion times: a loop line runs as many times as the loop goes around.' },
    ],
    good: `Imagine two friends racing to sort cards. If one has a faster hand, he wins, but that says nothing about the method. So instead of seconds we count steps: how many simple actions the program does, like comparing two numbers or adding them. Seconds depend on the computer and on how the compiler builds the program, steps do not.
We always count steps for an input of size n, that is, how many things the program has to process: n cards, n numbers. A loop that looks at every card once does about n steps. If for every card you look at every other card, that is a loop inside a loop and it takes about n times n steps.
For a small pile everything is fast. For a huge pile only one thing matters: how quickly the number of steps grows when n gets bigger, not the exact count.`,
    bad: `We measure an algorithm in seconds: start a timer, run the program, stop the timer. The program that takes fewer seconds is the better algorithm, and that is the whole idea of complexity. We do it for an input of size n, the number of elements. A loop over n elements takes about n steps and a loop inside a loop takes n times n. For big n what matters is how fast the number grows, not the exact count.`,
  },
  '02': {
    points: [
      { id: 'upper', idea: 'f is O(g) means that from some size on, f is at most a constant times g: g is an upper bound on how fast f grows.', hint: 'What does "f is O(g)" promise about f, and from which n on?' },
      { id: 'drop', idea: 'Constant factors and smaller terms are dropped: 3n² + 10n + 5 is O(n²).', hint: 'What happens to 3n² + 10n + 5 in Big O, and why?' },
      { id: 'theta', idea: 'Omega is a lower bound, and Theta means the function grows exactly like g: both an upper and a lower bound.', hint: 'If O is "at most", what are Omega and Theta?' },
      { id: 'compare', idea: 'Classes are ordered by growth for large n: log n grows slower than n, n slower than n log n, which is slower than n², and powers of n slower than 2ⁿ.', hint: 'Put log n, n², 2ⁿ, n and n log n in order of growth.' },
    ],
    traps: [
      { id: 'o-worst', wrong: 'O means the worst case and Omega means the best case.', right: 'O, Omega and Theta are bounds on a function. Any case (worst, best, average) can be described with any of them.' },
      { id: 'o-exact', wrong: 'O(n²) means the program does exactly n² steps.', right: 'O(n²) is an upper bound up to a constant: 5n² steps or n steps are both O(n²).' },
    ],
    good: `Big O is a way to say "this grows no faster than that". When we say f is O(g), we mean that after some size n, f is always below g multiplied by some fixed number. Like a little brother who never gets taller than twice your height, once he grows up a bit.
Because of that we throw away numbers in front and small parts: 3n² + 10n + 5 is just O(n²), since for a huge n the n² part is so big that the rest does not matter.
O is the ceiling. Omega is the floor: it grows at least that fast. Theta means both at once, the function grows exactly like g.
And there is a ladder from slow to fast growth: log n, then n, then n log n, then n², then 2ⁿ, which explodes and beats any power of n.`,
    bad: `Big O tells how a function grows: f is O(g) if after some n, f is at most a constant times g. We drop constants and small terms, so 3n² + 10n + 5 is O(n²). O is the worst case of the algorithm and Omega is the best case, and Theta is when the worst and the best case are the same. From slow to fast growth: log n, n, n log n, n², 2ⁿ.`,
  },
  '03': {
    points: [
      { id: 'ladder', idea: 'The common classes are O(1), O(log n), O(√n), O(n), O(n log n), O(n²), O(n³), O(2ⁿ), O(n!), from slowest to fastest growth.', hint: 'Name the common complexity classes from the slowest-growing to the fastest.' },
      { id: 'budget', idea: 'A computer does roughly 10⁸ to 10⁹ simple operations per second, so you can estimate whether an algorithm fits a time limit.', hint: 'About how many simple operations does a computer do in one second?' },
      { id: 'limits', idea: 'From the input limits you can tell which complexity is needed: e.g. n up to 10⁵ or 10⁶ needs about n log n, n up to a few thousand allows n², n up to about 20 allows 2ⁿ.', hint: 'If n can be 100 000, can you afford n²? What about n = 20 and 2ⁿ?' },
      { id: 'constants', idea: 'Two algorithms of the same class can differ a lot in real speed because of constants such as memory access patterns or expensive operations.', hint: 'Can two O(n) programs run at very different speeds? Why?' },
    ],
    traps: [
      { id: 'same-class-same-speed', wrong: 'Two algorithms with the same Big O always run equally fast.', right: 'Big O hides constants: a cache-friendly O(n) loop can be ten times faster than another O(n) loop.' },
      { id: 'exp-fine', wrong: 'An O(2ⁿ) algorithm is fine for n = 100 if the computer is fast enough.', right: '2¹⁰⁰ is about 10³⁰ steps: no computer finishes it. 2ⁿ is only usable for n up to about 20 to 25.' },
    ],
    good: `Algorithms come in speed classes, like animals from a snail to a rocket, but here the order is how fast the work grows: O(1), O(log n), O(√n), O(n), O(n log n), O(n²), O(n³), O(2ⁿ) and O(n!). The further right, the faster the work piles up.
A computer does around 10⁸ to 10⁹ simple operations per second. So you can check before writing code: if n is 100 000, n² is 10¹⁰ operations, too slow, but n log n is about 2 million, easy. If n is only around 20, even 2ⁿ, about a million, is fine.
But the class is not everything. Two O(n) programs can be very different in real life: one reads memory in order and is fast, another jumps around memory or does slow divisions and is many times slower.`,
    bad: `Complexity classes from slow to fast growth: O(1), O(log n), O(√n), O(n), O(n log n), O(n²), O(n³), O(2ⁿ), O(n!). A computer does about 10⁸ to 10⁹ operations a second. From the limits: n up to 10⁵ needs n log n, a few thousand allows n², about 20 allows 2ⁿ. Two algorithms with the same Big O always run at the same speed, because Big O is exactly what decides speed.`,
  },
  '04': {
    points: [
      { id: 'nest', idea: 'Loops one after another add their costs; a loop inside a loop multiplies them (n·m, or n² for two loops of n).', hint: 'Two loops one after another, or one inside the other: how do their costs combine?' },
      { id: 'log', idea: 'A loop whose variable is multiplied or divided by a constant (like i *= 2 or n /= 2) runs about log n times.', hint: 'How many times does a loop run if i doubles every step until it reaches n?' },
      { id: 'harmonic', idea: 'A loop where the inner part runs n/i times sums to n(1 + 1/2 + ... + 1/n), which is about n log n (the harmonic sum).', hint: 'What is n/1 + n/2 + n/3 + ... + n/n roughly equal to?' },
      { id: 'pointers', idea: 'Nested loops are not always quadratic: if an inner pointer only moves forward and never goes back (two pointers), the total work is O(n).', hint: 'If the inner while loop never moves its pointer back, how many steps does it make over the whole run?' },
      { id: 'hidden', idea: 'A function call inside a loop can hide a loop, like strlen, erase at the front of a vector or s = s + c, making the code slower than it looks.', hint: 'Which innocent-looking calls inside a loop can secretly be a loop themselves?' },
    ],
    traps: [
      { id: 'nested-square', wrong: 'Any loop inside a loop is O(n²).', right: 'Count the inner steps over the whole run: a pointer that only moves forward gives O(n) in total, and an inner loop of n/i steps gives n log n.' },
      { id: 'one-line-const', wrong: 'A single call like strlen(s) or v.erase(v.begin()) inside a loop always costs O(1).', right: 'These calls walk over the data: strlen reads the whole string, erase at the front shifts every element.' },
    ],
    good: `Count loops like boxes inside boxes. Two loops one after another: you add their work. A loop inside a loop: for every step outside, the whole inside runs, so you multiply, n times n is n².
If the loop counter doubles each time, i = 1, 2, 4, 8, it reaches n very fast, in about log n steps. Same if you halve something until it is 1.
Sometimes the inner loop gets shorter: for i the inside runs n/i times. Then the total is n/1 + n/2 + n/3 + ... + n/n, which is about n log n, much less than n².
And a loop inside a loop is not always n². In two pointers the inner pointer only moves forward and never goes back, so over the whole run it moves at most n times: O(n) in total.
Watch out for loops hiding inside calls: strlen counts the whole string every time, erasing the first element of a vector shifts all the others, and s = s + c copies the whole string.`,
    bad: `Loops one after another add, a loop inside a loop multiplies. If the counter doubles, the loop runs about log n times. If the inside runs n/i times, the total n/1 + n/2 + ... + n/n is about n log n. Two pointers are also a loop inside a loop, and any loop inside a loop is O(n²), so two pointers are O(n²) too. Calls like strlen inside a loop can secretly be loops and make code slower.`,
  },
  '05': {
    points: [
      { id: 'recurrence', idea: 'The running time of recursive code is written as a recurrence, e.g. T(n) = 2T(n/2) + n: the cost of the calls on smaller parts plus the work done in the call itself.', hint: 'How do you write the time of a function that calls itself on smaller inputs?' },
      { id: 'tree', idea: 'A recursion tree sums the work level by level: for merge sort each of the log n levels does n work, so n log n.', hint: 'Draw the calls as a tree: how much work is on each level, and how many levels are there?' },
      { id: 'master', idea: 'The master theorem compares the work at the top f(n) with the number of leaves n^(log_b a): whichever grows faster wins, and if they are equal you get an extra log n.', hint: 'In T(n) = aT(n/b) + f(n), what two things does the master theorem compare?' },
      { id: 'memo', idea: 'Recursion that recomputes the same subproblems (naive Fibonacci) is exponential; remembering answers (memoization) makes it linear.', hint: 'Why is naive recursive Fibonacci so slow, and how do you fix it?' },
    ],
    traps: [
      { id: 'halves-log', wrong: 'Any recursion that splits the input in halves runs in O(log n) time.', right: 'Splitting gives log n levels, but the total depends on the work per level: merge sort does n per level, so n log n.' },
      { id: 'calls-depth', wrong: 'The running time of a recursion equals its depth.', right: 'Time is the total work of all calls; depth only tells how much stack is used.' },
    ],
    good: `When a function calls itself on smaller pieces, we write its time as a formula about itself. Merge sort calls itself on two halves and then merges them in n steps, so T(n) = 2T(n/2) + n.
To solve it, draw a tree of calls. On top there is one call with n work. Below, two calls with n/2 each, together n again. Every level does n work, and there are about log n levels because halving reaches 1 quickly. So merge sort takes n log n.
The master theorem is a shortcut for T(n) = aT(n/b) + f(n): compare the work at the top, f(n), with the number of leaves, n^(log_b a). If the leaves grow faster, they win; if the top grows faster, it wins; if they are equal, you multiply by log n.
Naive Fibonacci calls fib(n-1) and fib(n-2) and recomputes the same numbers again and again, so it is exponential. If you write down every answer once you know it (memoization), it becomes linear.`,
    bad: `Recursive time is a formula like T(n) = 2T(n/2) + n. Merge sort splits the array in halves, and any recursion that splits in halves runs in O(log n) time because halving reaches 1 in log n steps. The master theorem compares f(n) with n^(log_b a); the bigger wins and equal gives an extra log n. Naive Fibonacci recomputes the same values and is exponential, memoization makes it linear.`,
  },
  '06': {
    points: [
      { id: 'sequence', idea: 'Amortized cost looks at the total cost of a whole sequence of operations divided by their number, not at a single operation.', hint: 'What exactly is averaged in "amortized O(1)"?' },
      { id: 'doubling', idea: 'A vector that doubles its capacity copies 1 + 2 + 4 + ... < 2n elements over n push_backs, so each push_back is O(1) amortized, even though one push can copy everything.', hint: 'Why is push_back O(1) on average if sometimes it copies the whole vector?' },
      { id: 'fixed-step', idea: 'Growing by a fixed number of slots instead of doubling makes n pushes cost O(n²).', hint: 'What if the vector grows by +1000 slots each time instead of doubling?' },
      { id: 'once', idea: 'Arguments like "each element is moved at most once" (stack with multipop, monotonic stack, queue from two stacks) bound the total work, even when one step does a lot.', hint: 'In a queue made of two stacks, how many times can one element be moved?' },
    ],
    traps: [
      { id: 'every-op', wrong: 'Amortized O(1) means every single operation takes O(1) time.', right: 'A single operation can still take O(n); only the total over the sequence is guaranteed to be O(n).' },
      { id: 'average-random', wrong: 'Amortized cost is the average over random inputs, so a bad input can still make it slow.', right: 'Amortized bounds hold for every sequence, even one chosen by an adversary; no randomness is involved.' },
    ],
    good: `Amortized means we look at the whole series of operations, add up their cost and divide by how many there were. Like a piggy bank: one day you spend a lot, but over a month it averages out.
A vector doubles its size when it is full. That moment is expensive, it copies everything. But it happens rarely: the copies are 1 + 2 + 4 + 8 + ... and all of them together are less than 2n for n push_backs. So each push_back costs O(1) amortized, although one of them may copy the whole vector.
If instead the vector grew by a fixed +1000 slots, it would copy everything every 1000 pushes, and n pushes would cost about n², quadratic.
Another trick: count how many times each element can be touched. In a queue built from two stacks, every element moves from one stack to the other at most once, so all the moving together is O(n), even when one dequeue moves many elements at once.`,
    bad: `Amortized O(1) means every single operation takes O(1), so a vector push_back is always instant. The vector doubles its capacity, copies add up to 1 + 2 + 4 + ... less than 2n. Growing by a fixed +1000 instead makes n pushes cost n². In a queue of two stacks each element moves at most once, so the total is O(n).`,
  },
  '07': {
    points: [
      { id: 'cases', idea: 'The same algorithm can take different time on different inputs of the same size: worst case is the slowest input, best case the fastest, average case the expected time over inputs.', hint: 'Do all inputs of size n take the same time? What are worst, best and average case?' },
      { id: 'example', idea: 'A concrete example of the difference, e.g. insertion sort is O(n) on sorted input and O(n²) on reversed input, or linear search finds the key first or never.', hint: 'Give an algorithm whose time depends a lot on what the input looks like.' },
      { id: 'random', idea: 'Randomized algorithms (like quicksort with a random pivot) have an expected time that holds for every input, because the randomness is in the algorithm, not in the input.', hint: 'Why does a random pivot make quicksort fast on every input, even a sorted one?' },
      { id: 'hash', idea: 'Hash tables are O(1) on average, but can degrade to O(n) when many keys collide, which an attacker can cause.', hint: 'When can an unordered_map become slow?' },
    ],
    traps: [
      { id: 'worst-always', wrong: 'The time of an algorithm is always its worst case, so best and average case do not matter.', right: 'Which case to quote depends on the situation: insertion sort on nearly sorted data is fast, quicksort is fast on average.' },
      { id: 'hash-always', wrong: 'An unordered_map lookup is O(1) in every case.', right: 'It is O(1) on average; with many collisions a lookup scans a long bucket and can take O(n).' },
    ],
    good: `The same program can be fast on one input and slow on another of the same size. The worst case is the slowest possible input, the best case the luckiest one, and the average case is what you get on a typical input.
Look for a lost toy in a row of boxes: if it is in the first box, one step, that is the best case; if it is not there at all, you open every box, that is the worst case. Insertion sort is the same: on an already sorted list it is O(n), on a reversed list it is O(n²).
Quicksort with a random pivot is fast on any list, because the luck is inside the algorithm, not in the input: for every input the expected time is n log n.
A hash table finds things in O(1) on average, but if many keys land in the same bucket it becomes O(n), and a bad person can pick keys that collide on purpose.`,
    bad: `The worst case is the slowest input, the best case the fastest, the average a typical one. Linear search is fast if the key is first and slow if it is missing; insertion sort is O(n) on sorted input and O(n²) on reversed. Quicksort with a random pivot is n log n expected on any input. A hash table lookup is O(1) in every case, no matter which keys you put in.`,
  },
  '08': {
    points: [
      { id: 'space', idea: 'Space complexity measures extra memory as a function of n; auxiliary space does not count the input itself.', hint: 'What does space complexity count, and is the input included in "extra" space?' },
      { id: 'stack', idea: 'Recursion uses stack memory proportional to its depth, and the stack is small (about 8 MB), so very deep recursion crashes.', hint: 'Where does a recursive function keep its calls, and what happens when they get too deep?' },
      { id: 'tradeoff', idea: 'You can often trade memory for time: storing precomputed results (prefix sums, memoization) makes the program faster at the cost of memory.', hint: 'How can using more memory make a program faster? Give an example.' },
      { id: 'cache', idea: 'Memory layout affects speed: reading contiguous memory in order is much faster than jumping around (linked lists, column order) because of caches.', hint: 'Why is walking a vector in order faster than walking a linked list of the same size?' },
    ],
    traps: [
      { id: 'recursion-free', wrong: 'Recursion uses no extra memory, only time.', right: 'Every active call keeps a stack frame: depth n means O(n) stack memory.' },
      { id: 'memory-no-speed', wrong: 'How data is placed in memory does not affect speed, only the number of operations does.', right: 'Cache misses cost about a hundred times more than a cache hit, so access order can change speed by an order of magnitude.' },
    ],
    good: `Besides time, a program needs memory. Space complexity says how much extra memory it needs depending on n, and usually we do not count the input itself, only what the algorithm adds.
Recursion is not free: every call that has not finished yet keeps a little note on the stack. If the recursion goes n levels deep, that is n notes, and the stack is small, about 8 megabytes, so a very deep recursion crashes the program.
Memory can buy time. If you write down all the prefix sums once, each range sum is one subtraction instead of a loop. Memoization is the same trick: remember answers instead of recomputing them.
How data lies in memory also changes speed. A vector sits in one piece, so reading it in order is very fast thanks to the cache. A linked list is scattered around, every step is a jump, and it can be ten times slower with the same Big O.`,
    bad: `Space complexity is the extra memory an algorithm needs depending on n, not counting the input. Recursion is a nice way to save memory, because calls use no memory at all, only time. Precomputed prefix sums or memoization trade memory for speed. A vector read in order is faster than a scattered linked list because of the cache.`,
  },
  '09': {
    points: [
      { id: 'vector', idea: 'std::vector: index access and push_back at the end are O(1) (push_back amortized), but inserting or erasing at the front or in the middle is O(n) because elements shift.', hint: 'Which vector operations are fast, and why is erasing the first element slow?' },
      { id: 'tree', idea: 'std::map and std::set are balanced trees: insert, find and erase are O(log n), and they keep keys sorted.', hint: 'How fast are std::set operations, and what do you get from them that a hash table does not give?' },
      { id: 'hash', idea: 'std::unordered_map / unordered_set are hash tables: O(1) on average per operation, O(n) in the worst case, and unordered.', hint: 'How fast is unordered_map, and what is the catch?' },
      { id: 'algos', idea: 'std::sort is O(n log n), std::find is a linear O(n) scan, and std::lower_bound is a binary search in O(log n) on sorted random-access data.', hint: 'What do std::sort, std::find and std::lower_bound cost?' },
    ],
    traps: [
      { id: 'list-index', wrong: 'Every container gives fast access by index or position, so it does not matter which one you choose.', right: 'A std::list or std::set has no O(1) access by position: getting to the k-th element walks k steps.' },
      { id: 'string-plus', wrong: 's = s + c and s += c cost the same.', right: 's + c builds a whole new string, copying s, so in a loop it is O(n²); += appends in place, O(n) in total.' },
    ],
    good: `The standard library has ready tools, and each has a price.
A vector is a row of boxes: you jump to box number i at once, O(1), and adding at the end is O(1) on average. But taking out the first box means moving all the others one step, O(n).
A set or a map is a balanced tree, like a family tree that stays even: finding, adding or removing takes O(log n), and the keys stay sorted, so you can walk them in order.
An unordered_map is a hash table: on average O(1), very fast, but there is no order, and with many collisions it can fall to O(n).
Algorithms too: sort takes O(n log n), find looks at the elements one by one, O(n), and lower_bound does a binary search on a sorted vector in O(log n).`,
    bad: `vector gives O(1) access by index and amortized O(1) push_back, but erasing at the front is O(n). map and set are balanced trees with O(log n) operations and sorted keys. unordered_map is O(1) on average and O(n) in the worst case. sort is n log n, find is O(n), lower_bound is O(log n). For strings, s = s + c and s += c are the same thing and cost the same.`,
  },
  '10': {
    points: [
      { id: 'clock', idea: 'Measure intervals with a monotonic clock such as std::chrono::steady_clock, not the wall clock (system_clock), which can jump.', hint: 'Which clock should you use to time code, and why not the normal wall clock?' },
      { id: 'dce', idea: 'The compiler can delete code whose result is never used, so a benchmark must use the result or it measures nothing.', hint: 'Why can an optimized benchmark report almost zero time?' },
      { id: 'noise', idea: 'Timings are noisy: do a warmup run, repeat the measurement and take the minimum or the median rather than a single run.', hint: 'Why is one run not enough, and which number of many runs do you report?' },
      { id: 'doubling', idea: 'A doubling experiment estimates the complexity: when n doubles, time ×2 means O(n), ×4 means O(n²), ×8 means O(n³); on a log-log plot the slope is the exponent.', hint: 'You double n and the time grows 4 times. What does that tell you?' },
    ],
    traps: [
      { id: 'one-run', wrong: 'One run of the program is enough to know how fast it is.', right: 'Caches, page faults and CPU frequency change from run to run: repeat and take the minimum or the median.' },
      { id: 'zero-fast', wrong: 'If the optimized benchmark shows almost zero time, the code is just extremely fast.', right: 'Usually the compiler removed the work because its result was unused: use the result to keep the code.' },
    ],
    good: `To time code, use a stopwatch that only goes forward, std::chrono::steady_clock. The normal wall clock can be moved by the system and then your time is nonsense.
The compiler is clever and lazy: if you compute something and never use the result, it simply deletes that code. Then the benchmark says zero and you think the code is super fast. Always use the result, for example print it.
One measurement lies: the first run is slow because nothing is in the cache yet, and the computer may be busy. Run a warmup, repeat many times and take the minimum or the median.
And a nice trick to find the complexity: double n and look at the time. Twice the time means O(n), four times means O(n²), eight times means O(n³). On a log-log plot the line is straight and its slope is the power of n.`,
    bad: `Use steady_clock, not system_clock, because the wall clock can jump. The compiler deletes code whose result is unused, so use the result. One run of the program is enough to know how fast it is, repeating is a waste of time. Doubling n: time ×2 is O(n), ×4 is O(n²), ×8 is O(n³), and the slope on a log-log plot is the exponent.`,
  },
  '11': {
    points: [
      { id: 'meaning', idea: 'A lower bound says that no algorithm of a given kind can solve the problem faster than some amount, however clever it is.', hint: 'What does a lower bound say, compared with the running time of one algorithm?' },
      { id: 'sorting', idea: 'Any sorting algorithm that only compares elements needs Ω(n log n) comparisons, because there are n! possible orders and each comparison gives one yes/no answer (decision tree).', hint: 'Why must any comparison sort make about n log n comparisons?' },
      { id: 'escape', idea: 'The bound holds only inside its model: algorithms that do not just compare (counting sort, hashing) can beat it, e.g. sort small integers in O(n).', hint: 'How can counting sort be O(n) if sorting needs n log n?' },
      { id: 'hard', idea: 'Some problems have no known polynomial algorithm (NP-complete ones like subset sum); brute force is exponential, and faster hardware barely helps.', hint: 'Why does a 1000 times faster computer help O(n²) a lot but O(2ⁿ) almost not at all?' },
    ],
    traps: [
      { id: 'all-sorts', wrong: 'No sorting algorithm of any kind can ever be faster than n log n.', right: 'The n log n bound is for comparison sorts. Counting or radix sort on small integers runs in O(n).' },
      { id: 'hardware', wrong: 'Any exponential problem becomes easy with a fast enough computer.', right: 'A 1000 times faster machine adds only about 10 to the n you can handle for 2ⁿ.' },
    ],
    good: `A lower bound is a promise about the problem, not about one program: nobody, however smart, can solve it faster than this with the allowed tools.
Sorting by comparing is the famous example. Every comparison is a yes/no question, like in a guessing game. There are n! ways to order n cards, and with yes/no questions you need about log of n! questions to tell them apart, which is n log n. So every comparison sort needs Ω(n log n) comparisons.
But the rule only holds when you can only compare. If the numbers are small, counting sort just counts how many of each there are, never compares, and sorts in O(n).
And some problems seem to have no fast solution at all, like checking every subset in subset sum, 2ⁿ of them. A computer 1000 times faster lets you go from n = 40 only to about n = 50, while for n² it would handle about 30 times bigger inputs.`,
    bad: `A lower bound says no algorithm can solve a problem faster than some amount. Comparison sorting needs Ω(n log n) comparisons because there are n! orders and each comparison is a yes or no. No sorting algorithm of any kind, including counting sort, can ever beat n log n. Some problems like subset sum have only exponential algorithms, and a faster computer barely helps them.`,
  },
  '12': {
    points: [
      { id: 'prefix', idea: 'Precomputation such as prefix sums turns repeated range sums from O(n) each into O(1) each after O(n) preparation.', hint: 'How do you answer many "sum from l to r" questions quickly?' },
      { id: 'sort-hash', idea: 'Sorting first (then scanning or binary searching) or using a hash table often turns an O(n²) pairwise check into O(n log n) or O(n).', hint: 'How can sorting or a hash set avoid comparing every pair?' },
      { id: 'window', idea: 'Two pointers / sliding window work when the window can only move forward (a monotonic condition), giving O(n).', hint: 'When does a sliding window work, and what does it cost?' },
      { id: 'answer-bs', idea: 'Binary search on the answer: if "the answer is at most x" is monotonic in x, you can binary search x with a check, O(check · log range).', hint: 'How can you binary search for an answer instead of in an array?' },
      { id: 'limits', idea: 'The input limits tell you which technique to aim for: e.g. n = 10⁵ needs n log n or better, n ≤ 40 suggests meet in the middle.', hint: 'How do the limits in a problem statement help you pick a technique?' },
    ],
    traps: [
      { id: 'window-always', wrong: 'A sliding window works on any array and any condition.', right: 'It needs a monotonic condition: shrinking the window must never make a bad window good again (for example, it fails with negative numbers for sums).' },
      { id: 'bs-unsorted', wrong: 'Binary search works on any array, sorted or not.', right: 'Binary search needs order or a monotonic yes/no condition; on unsorted data it gives wrong answers.' },
    ],
    good: `There are tricks that turn a slow solution into a fast one.
Prefix sums: write down the running total once, in O(n). Then any sum from l to r is just one subtraction, O(1), instead of a loop for every question.
Sorting or hashing: instead of comparing every pair, which is n², sort the numbers, then equal or close ones sit next to each other, n log n; or put them in a hash set and check each one in O(1) on average.
Sliding window: two pointers move only forward, the window grows on the right and shrinks on the left, so all of it is O(n). It works when the condition is monotonic, when shrinking a bad window can only make it better.
Binary search on the answer: if "can I do it with x" is yes for big x and no for small x, you binary search x and check each guess.
And read the limits first: n up to 10⁵ means you need n log n or better; n up to 40 hints at meet in the middle, splitting into two halves of 2²⁰.`,
    bad: `Prefix sums make every range sum O(1) after O(n) preparation. Sorting or a hash set avoids checking all pairs. A sliding window works on any array and any condition, and binary search works on any array too, sorted or not, so you can always use them. Binary search on the answer checks a guess and halves the range. The limits tell you the technique: n = 10⁵ needs n log n, n ≤ 40 suggests meet in the middle.`,
  },
};
