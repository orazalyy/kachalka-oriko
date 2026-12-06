# Recursion on lists and trees

## Recursive data, recursive code

A linked list is either empty or a node followed by a list. A binary tree is either empty or a node with two subtrees. When the data is defined recursively, the natural code is too: handle the empty case, handle one node, recurse into the parts.

In C++ a node owns its children through `std::unique_ptr`. Destroying the root destroys the whole structure, and there are no leaks or double frees.

```cpp run
#include <iostream>
#include <memory>

struct Node {
    int val;
    std::unique_ptr<Node> next;
};

int length(const Node* p) { return p ? 1 + length(p->next.get()) : 0; }
long long sum(const Node* p) { return p ? p->val + sum(p->next.get()) : 0; }

int main() {
    std::unique_ptr<Node> head;
    for (int v : {5, 4, 3, 2, 1}) head = std::make_unique<Node>(Node{v, std::move(head)});
    std::cout << length(head.get()) << ' ' << sum(head.get()) << '\n'; //> 5 15
}
```

The functions take a raw `const Node*`: they only look at the list and do not own it. Passing `const std::unique_ptr<Node>&` would also work, but a plain pointer is the conventional "observer" type and makes the empty case a simple `nullptr` check.

Each recursive call above is one node deep, so the depth equals the list length. For a list of a million nodes that is a million frames: recursion over long lists is a bad idea in C++. A loop does the same in O(1) stack.

## Binary trees: size, height, traversals

```cpp run
#include <algorithm>
#include <iostream>
#include <memory>

struct T {
    int key;
    std::unique_ptr<T> l, r;
    T(int k) : key(k) {}
};

int size(const T* t) { return t ? 1 + size(t->l.get()) + size(t->r.get()) : 0; }
int height(const T* t) { return t ? 1 + std::max(height(t->l.get()), height(t->r.get())) : 0; }

void pre(const T* t)  { if (!t) return; std::cout << t->key << ' '; pre(t->l.get()); pre(t->r.get()); }
void in(const T* t)   { if (!t) return; in(t->l.get()); std::cout << t->key << ' '; in(t->r.get()); }
void post(const T* t) { if (!t) return; post(t->l.get()); post(t->r.get()); std::cout << t->key << ' '; }

int main() {
    //        4
    //      2   6
    //     1 3   7
    auto root = std::make_unique<T>(4);
    root->l = std::make_unique<T>(2);
    root->r = std::make_unique<T>(6);
    root->l->l = std::make_unique<T>(1);
    root->l->r = std::make_unique<T>(3);
    root->r->r = std::make_unique<T>(7);
    std::cout << size(root.get()) << ' ' << height(root.get()) << '\n'; //> 6 3
    pre(root.get());  std::cout << '\n'; //> 4 2 1 3 6 7
    in(root.get());   std::cout << '\n'; //> 1 2 3 4 6 7
    post(root.get()); std::cout << '\n'; //> 1 3 2 7 6 4
}
```

The three traversals differ only in where the node itself is processed: before its children (preorder), between them (inorder), or after them (postorder). Inorder of a binary search tree visits keys in sorted order. Postorder is the order in which a node can be freed or evaluated after its children, as in an expression tree.

Every function visits each node once: O(n) time. The stack depth is the **height** of the tree: O(log n) for a balanced tree, but O(n) for a degenerate one that looks like a list.

## Returning two values: the diameter

The diameter is the longest path between any two nodes, counted in edges. At each node the longest path through it is `height(left) + height(right)`. Computing heights separately at every node costs O(n^2) on a chain. Instead, one function returns the height and updates the best diameter on the way.

```cpp run
#include <algorithm>
#include <iostream>
#include <memory>

struct T {
    std::unique_ptr<T> l, r;
};

int best = 0;
int depth(const T* t) {                      // height in nodes
    if (!t) return 0;
    int a = depth(t->l.get()), b = depth(t->r.get());
    best = std::max(best, a + b);            // path through t, in edges
    return 1 + std::max(a, b);
}

int main() {
    auto root = std::make_unique<T>();
    root->l = std::make_unique<T>();
    root->l->l = std::make_unique<T>();
    root->l->r = std::make_unique<T>();
    root->l->r->r = std::make_unique<T>();
    root->r = std::make_unique<T>();
    std::cout << depth(root.get()) << ' ' << best << '\n'; //> 4 4
}
```

A global `best` is the simplest way to return the second value. Alternatives without globals: return a `std::pair<int,int>` or a small struct `{height, diameter}`, or pass `int& best` as a parameter.

## Building a tree from two traversals

Preorder alone does not determine a tree, but preorder plus inorder (with distinct keys) does. The first key in preorder is the root; its position in inorder splits the inorder sequence into the left and right subtrees; their sizes split the rest of the preorder the same way.

```cpp run
#include <iostream>
#include <unordered_map>
#include <vector>

std::vector<int> pre, in, out;
std::unordered_map<int, int> where;   // key -> position in inorder

// subtree whose preorder starts at p and whose inorder is in[lo, hi)
void build(int p, int lo, int hi) {
    if (lo >= hi) return;
    int root = pre[p], m = where[root], leftSize = m - lo;
    build(p + 1, lo, m);
    build(p + 1 + leftSize, m + 1, hi);
    out.push_back(root);              // postorder
}

int main() {
    pre = {4, 2, 1, 3, 6, 7};
    in = {1, 2, 3, 4, 6, 7};
    for (int i = 0; i < (int)in.size(); i++) where[in[i]] = i;
    build(0, 0, (int)in.size());
    for (int x : out) std::cout << x << ' ';
    std::cout << '\n'; //> 1 3 2 7 6 4
}
```

The map from key to inorder position is what makes this O(n). Searching for the root linearly in `in[lo, hi)` gives O(n^2) on a chain-shaped tree: 2 · 10^5 nodes would take 2 · 10^10 steps.

## The recursive destructor trap

`std::unique_ptr` destroys its object, whose member `next` destroys the next object, and so on. For a list this is a recursion as deep as the list, hidden in the compiler-generated destructor.

```cpp run ub
#include <memory>

struct Node {
    std::unique_ptr<Node> next;
};

int main() {
    std::unique_ptr<Node> head;
    for (int i = 0; i < 1000000; i++) {
        auto n = std::make_unique<Node>();
        n->next = std::move(head);
        head = std::move(n);
    }
}   // head goes out of scope: one million nested destructor calls
```

Under ASan this program crashes with a stack overflow at the closing brace, although it contains no visible recursion. The fix is a destructor that unlinks nodes in a loop, so each node is destroyed when its `next` is already empty:

```cpp run
#include <iostream>
#include <memory>

struct Node {
    std::unique_ptr<Node> next;
};

struct List {
    std::unique_ptr<Node> head;
    ~List() {
        while (head) head = std::move(head->next);  // destroys one node per step
    }
};

int main() {
    List l;
    for (int i = 0; i < 1000000; i++) {
        auto n = std::make_unique<Node>();
        n->next = std::move(l.head);
        l.head = std::move(n);
    }
    std::cout << "built\n"; //> built
}
```

`head = std::move(head->next)` first moves the tail out of the old node, then destroys the old node, whose `next` is now null. The same problem exists for degenerate trees; the iterative fix there uses an explicit stack, or rotates the tree into a list while destroying it.

## Depth on degenerate inputs

A binary search tree built from sorted keys is a chain. Every recursive operation on it is n frames deep.

| Tree shape | n = 10^3 | n = 10^5 | n = 10^6 |
|---|---|---|---|
| Balanced (height ≈ log2 n) | 10 | 17 | 20 |
| Random insertion order (height ≈ 3 log2 n on average) | about 25 | about 40 | about 50 |
| Sorted insertion (chain) | 1 000 | 100 000 | 1 000 000 |

With frames of 50 to 100 bytes, 10^5 is fine in an 8 MB stack and 10^6 is not. Under ASan frames are several times larger. If the problem statement does not bound the height, assume the worst and use iteration or an explicit stack.

## What to put in your notes

- Recursive data (list, tree) gives recursive code: empty case, one node, recurse into the parts.
- Children owned by `std::unique_ptr`; functions observe through `const Node*`.
- Pre, in and post order differ in where the node is processed; inorder of a BST is sorted.
- O(n) time; stack depth equals height, which is n for a chain.
- Diameter in one pass: return height, update `best = max(best, hl + hr)`.
- Build from preorder + inorder with a key-to-position map: O(n); linear search is O(n^2).
- A long `unique_ptr` chain overflows the stack in the destructor; unlink in a loop: `while (head) head = std::move(head->next);`.
