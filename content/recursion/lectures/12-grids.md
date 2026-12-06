# Recursion on grids

## Flood fill

A grid of characters is a graph: every cell is a vertex, and neighbouring cells are connected. **Flood fill** starts at a cell and visits every cell reachable from it through allowed cells, the way paint spreads in a drawing program. The recursive version is four lines:

```cpp run
#include <iostream>
#include <string>
#include <vector>

std::vector<std::string> g;

int fill(int r, int c) {
    if (r < 0 || c < 0 || r >= (int)g.size() || c >= (int)g[0].size()) return 0;
    if (g[r][c] != '.') return 0;      // wall or already visited
    g[r][c] = '*';                      // mark before recursing
    return 1 + fill(r + 1, c) + fill(r - 1, c) + fill(r, c + 1) + fill(r, c - 1);
}

int main() {
    g = {"..#..",
         ".##..",
         "#...#",
         "..#.."};
    std::cout << fill(0, 0) << '\n'; //> 3
    for (auto& row : g) std::cout << row << '\n';
    //> **#..
    //> *##..
    //> #...#
    //> ..#..
}
```

Two things make it terminate:

- **Bounds are checked first**, before `g[r][c]` is read. Swapping the two `if`s reads outside the vector.
- **The cell is marked before the recursive calls.** If it were marked after, two neighbours would keep calling each other forever.

Marking by overwriting the grid saves memory. When the grid must stay intact, use a separate `std::vector<std::vector<char>> seen` or a flat `std::vector<char>` of size n · m, indexed `r * m + c`.

## Counting regions

Calling flood fill from every unvisited free cell counts the connected regions and their sizes. Each cell is visited once in total, so the whole scan is O(nm).

```cpp run
#include <algorithm>
#include <iostream>
#include <string>
#include <vector>

std::vector<std::string> g;
const int dr[4] = {1, -1, 0, 0}, dc[4] = {0, 0, 1, -1};

int fill(int r, int c) {
    g[r][c] = '*';
    int size = 1;
    for (int k = 0; k < 4; k++) {
        int nr = r + dr[k], nc = c + dc[k];
        if (nr >= 0 && nc >= 0 && nr < (int)g.size() && nc < (int)g[0].size() && g[nr][nc] == '.')
            size += fill(nr, nc);
    }
    return size;
}

int main() {
    g = {"..#..#",
         "#.#.##",
         "..#...",
         "###.#."};
    std::vector<int> sizes;
    for (int r = 0; r < (int)g.size(); r++)
        for (int c = 0; c < (int)g[0].size(); c++)
            if (g[r][c] == '.') sizes.push_back(fill(r, c));
    std::sort(sizes.rbegin(), sizes.rend());
    std::cout << sizes.size() << ':';
    for (int x : sizes) std::cout << ' ' << x;
    std::cout << '\n'; //> 2: 8 5
}
```

The direction arrays `dr` and `dc` replace four copies of the same call. Checking the neighbour before calling saves a function call per wall cell; adding diagonals is a matter of extending the arrays to eight entries.

## Path search with backtracking

Flood fill answers "is there a path". To find an actual path, or the number of simple paths, the search must **unmark** cells on the way back, so that other paths may pass through them. That is backtracking, and it is exponential in general.

```cpp run
#include <iostream>
#include <string>
#include <vector>

std::vector<std::string> g;
int paths = 0;

void walk(int r, int c) {
    if (r < 0 || c < 0 || r >= (int)g.size() || c >= (int)g[0].size() || g[r][c] != '.') return;
    if (r == (int)g.size() - 1 && c == (int)g[0].size() - 1) { paths++; return; }
    g[r][c] = 'o';                        // on the current path
    walk(r + 1, c); walk(r - 1, c); walk(r, c + 1); walk(r, c - 1);
    g[r][c] = '.';                        // leave it for other paths
}

int main() {
    g = {"...",
         ".#.",
         "..."};
    walk(0, 0);
    std::cout << paths << '\n'; //> 2
    g = {"...",
         "...",
         "..."};
    paths = 0;
    walk(0, 0);
    std::cout << paths << '\n'; //> 12
}
```

The difference from flood fill is one line, `g[r][c] = '.'`, and it changes the cost from O(nm) to exponential. Counting simple paths in a 3 × 3 grid already gives 12; on a 7 × 7 grid there are over 575 million.

## The depth problem

Recursive flood fill on a 1000 × 1000 grid can be one million frames deep. A snake-shaped corridor that visits every free cell in one long chain forces it: each call recurses into the next cell before returning.

```cpp run ub
#include <string>
#include <vector>

std::vector<std::string> g;

int fill(int r, int c) {
    if (r < 0 || c < 0 || r >= (int)g.size() || c >= (int)g[0].size() || g[r][c] != '.') return 0;
    g[r][c] = '*';
    return 1 + fill(r + 1, c) + fill(r - 1, c) + fill(r, c + 1) + fill(r, c - 1);
}

int main() {
    g.assign(1000, std::string(1000, '.'));
    return fill(0, 0) > 0 ? 0 : 1;   // goes down column 0, then zigzags: ~1e6 frames
}
```

Each frame here is around 48 bytes in an optimized build, so the uninstrumented program needs about 48 MB of stack against the default 8 MB. Under ASan frames are larger still. The result is a segmentation fault, or `AddressSanitizer: stack-overflow`.

## Flood fill with an explicit stack

The fix is to keep the pending cells in a `std::vector` used as a stack. The heap holds millions of entries without trouble.

```cpp run
#include <iostream>
#include <string>
#include <utility>
#include <vector>

int main() {
    int n = 1000, m = 1000;
    std::vector<std::string> g(n, std::string(m, '.'));
    for (int r = 1; r < n; r += 2)                 // a snake: walls with a gap
        for (int c = 0; c < m; c++) g[r][c] = '#';
    for (int r = 1; r < n; r += 2) g[r][(r / 2) % 2 ? 0 : m - 1] = '.';

    std::vector<std::pair<int, int>> st{{0, 0}};
    g[0][0] = '*';
    long long size = 0;
    const int dr[4] = {1, -1, 0, 0}, dc[4] = {0, 0, 1, -1};
    while (!st.empty()) {
        auto [r, c] = st.back();
        st.pop_back();
        size++;
        for (int k = 0; k < 4; k++) {
            int nr = r + dr[k], nc = c + dc[k];
            if (nr < 0 || nc < 0 || nr >= n || nc >= m || g[nr][nc] != '.') continue;
            g[nr][nc] = '*';                      // mark when pushed, not when popped
            st.push_back({nr, nc});
        }
    }
    std::cout << size << '\n'; //> 500500
}
```

Marking when a cell is **pushed** guarantees each cell enters the stack once, so the stack never holds more than nm entries. Marking when popped also gives the right answer, but the same cell can be pushed up to four times. Replacing the stack with a `std::queue` turns this into BFS; for counting a region the order does not matter.

## Recursive fractals

Some grids are not stored at all: they are defined by a recursive rule, and the size is 2^n × 2^n with n up to 60. To get one cell, recurse into the quadrant that contains it and transform the coordinates.

Example rule: level 0 is a single `#`. Level k is four copies of level k-1, except that the top-right copy has its colors inverted. To decide cell (r, c) of level k: let h = 2^(k-1). If r < h and c ≥ h, the answer is the inverse of cell (r, c - h) of level k-1; in the other quadrants it is the cell (r mod h, c mod h) of level k-1.

```cpp run
#include <iostream>

bool black(int k, unsigned long long r, unsigned long long c) {
    if (k == 0) return true;
    unsigned long long h = 1ULL << (k - 1);
    bool top = r < h, right = c >= h;
    bool inner = black(k - 1, r % h, c % h);
    return top && right ? !inner : inner;
}

int main() {
    for (unsigned long long r = 0; r < 4; r++) {
        for (unsigned long long c = 0; c < 8; c++) std::cout << (black(3, r, c) ? '#' : '.');
        std::cout << '\n';
    }
    //> #..#.##.
    //> ##....##
    //> #.#..#.#
    //> ####....
    std::cout << black(60, 123456789012345ULL, 987654321098765ULL) << '\n'; //> 1
}
```

Each query costs O(k) and depth k ≤ 60. Rotations and reflections work the same way: map (r, c) in the quadrant to the coordinates in the original copy, for example a 90-degree clockwise rotation of an h × h block maps (r, c) to (h - 1 - c, r) in the unrotated block.

## What to put in your notes

- Flood fill: check bounds first, then the cell, mark before recursing; O(nm) over all regions.
- Direction arrays `dr`, `dc` for 4 or 8 neighbours.
- Path enumeration unmarks on return: backtracking, exponential.
- Recursive flood fill on 10^6 cells can be 10^6 frames deep and overflow the 8 MB stack.
- Explicit `std::vector` stack; mark cells when pushed so each is pushed once; a queue gives BFS.
- Fractal cells: recurse into the quadrant with `h = 1ULL << (k-1)`, transform coordinates, O(k) per query.
