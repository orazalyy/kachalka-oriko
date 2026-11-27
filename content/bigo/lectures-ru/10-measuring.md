# Измерения и оценки на практике

## Часы: std::chrono и clock_gettime

Нотация Big O скрывает константные множители и аппаратные эффекты. Чтобы проверить оценку сложности или сравнить реализации на x86-64 Linux, измеряйте прошедшее время (elapsed time), процессорное время (CPU time) и аппаратные счётчики напрямую.

Никогда не используйте `std::chrono::system_clock` для замеров производительности: корректировки NTP могут сдвинуть его назад. В libstdc++ из состава GCC `std::chrono::high_resolution_clock` является псевдонимом для `system_clock`, поэтому избегайте и его. Используйте `std::chrono::steady_clock` — эти часы монотонны и вызывают `clock_gettime(CLOCK_MONOTONIC, ...)` через механизм vDSO Linux в пространстве пользователя (~15–25 нс, без системного вызова).

Для явного выбора источника времени `<ctime>` предоставляет доступ к системному интерфейсу Linux `clock_gettime`:

| Часы | Типичные накладные расходы | Что измеряют | Когда использовать |
|---|---|---|---|
| `steady_clock` / `CLOCK_MONOTONIC` | ~15–25 нс (vDSO) | Монотонное реальное время с подстройкой NTP (NTP-slewed) | По умолчанию для прошедшего времени |
| `CLOCK_MONOTONIC_RAW` | ~20–40 нс (vDSO) | Сырой аппаратный таймер без подстройки NTP | Короткие плотные микробенчмарки |
| `CLOCK_THREAD_CPUTIME_ID` | ~150–300 нс (системный вызов) | Процессорное время вызывающего потока | Чтобы исключить сон и блокировки ОС |
| `system_clock` | ~15–25 нс (vDSO) | Календарное время, может скакнуть назад | Временные метки, но не интервалы |

```cpp run
#include <chrono>
#include <ctime>
#include <iostream>

int main() {
    using clock = std::chrono::steady_clock;
    volatile int n = 1000;
    long long sum = 0;

    auto t0 = clock::now();
    for (int i = 0; i < n; ++i) sum += i;
    auto t1 = clock::now();
    auto ns_chrono = std::chrono::duration_cast<std::chrono::nanoseconds>(t1 - t0).count();

    timespec ts0{}, ts1{};
    clock_gettime(CLOCK_MONOTONIC, &ts0);
    for (int i = 0; i < n; ++i) sum += i;
    clock_gettime(CLOCK_MONOTONIC, &ts1);
    long long ns_posix = (ts1.tv_sec - ts0.tv_sec) * 1'000'000'000LL
                       + (ts1.tv_nsec - ts0.tv_nsec);

    std::cout << (ns_chrono >= 0) << ' ' << (ns_posix >= 0) << ' ' << sum << '\n'; //> 1 1 999000
}
```

Всегда вычитайте целые секунды отдельно до наносекунд, потому что на границе секунды разность `ts1.tv_nsec - ts0.tv_nsec` будет отрицательной.

## Предотвращение удаления мёртвого кода

При `-O2` или `-O3` компилятор GCC удаляет вычисления, результаты которых нигде не используются (dead-code elimination), и сворачивает циклы с известной замкнутой формулой в одну константу.

```cpp
auto t0 = std::chrono::steady_clock::now();
long long sum = 0;
for (int i = 0; i < 1'000'000; ++i) sum += i;
auto t1 = std::chrono::steady_clock::now();
// At -O2, GCC deletes the loop because sum is unused: t1 - t0 measures ~0 ns.
```

Чтобы заставить GCC выполнить ту работу, которую вы хотите измерить:

- Передавайте входные данные времени выполнения (а не константы времени компиляции), чтобы GCC не смог свернуть вызов на этапе компиляции (constant folding).
- Потребляйте результат через пустой барьер `asm volatile` (`do_not_optimize`) — это заставляет GCC материализовать значение в регистре или памяти без генерации лишних инструкций.
- Используйте `asm volatile("" : : : "memory")` (`clobber_memory`) до или после изменения буфера, чтобы GCC не мог вынести чтения и записи за пределы интервала таймера.

> [cpp] Избегайте добавления `volatile` к переменным внутри горячего цикла (hot loop): запись в `volatile` добавляет ~1 нс обращений к памяти на каждую итерацию. Оставляйте цикл чистым и передавайте в барьер только итоговый результат один раз.

```cpp run
#include <iostream>
#include <numeric>
#include <vector>

template <class T>
void do_not_optimize(T &val) {
    asm volatile("" : "+r,m"(val) : : "memory");
}

void clobber_memory() {
    asm volatile("" : : : "memory");
}

int main() {
    std::vector<int> v(100);
    std::iota(v.begin(), v.end(), 1);
    clobber_memory();                  // compiler cannot assume v is unchanged across the call
    long long sum = std::accumulate(v.begin(), v.end(), 0LL);
    do_not_optimize(sum);              // forces GCC to compute and materialize sum
    std::cout << sum << '\n'; //> 5050
}
```

## Прогрев, шум и устойчивые сводные метрики

Первый запуск функции систематически медленнее установившегося режима:

- Кэш инструкций, кэш данных и буфер ассоциативной трансляции (TLB) изначально холодные.
- Linux лениво обнуляет вновь выделенные страницы кучи по требованию при первой записи, добавляя ~1–2 мкс на мелкую ошибку страницы (minor page fault) для каждой страницы в 4 КиБ.
- Регуляторы частоты процессора (CPU frequency governors) разгоняются от частоты простоя (~800 МГц) до турбо-частот (4+ ГГц) за десятки миллисекунд.
- Без `LD_BIND_NOW=1` вызовы динамических библиотек разрешаются лениво через таблицу связывания процедур (PLT) при первом обращении (~1–5 мкс).

Даже после прогрева вытеснение планировщиком ОС или прерывания вносят всплески длительностью 10–500 мкс. Один такой всплеск портит среднее арифметическое. Приводите **минимум** (значение, ближайшее к возможностям оборудования без вмешательства ОС) вместе с **медианой** и хвостовым процентилем, например p95. Привязка процесса к ядру с помощью `taskset -c 0 ./bench` предотвращает миграцию между ядрами и потерю кэшей L1/L2.

```cpp run
#include <algorithm>
#include <chrono>
#include <iostream>
#include <numeric>
#include <vector>

int main() {
    using clock = std::chrono::steady_clock;
    std::vector<int> v(10'000, 3);
    long long check = 0;

    for (int w = 0; w < 2; ++w) {      // warmup: touches pages and warms caches
        check = std::accumulate(v.begin(), v.end(), 0LL);
    }

    std::vector<long long> samples;
    for (int trial = 0; trial < 9; ++trial) {
        auto t0 = clock::now();
        long long s = std::accumulate(v.begin(), v.end(), 0LL);
        asm volatile("" : "+r,m"(s) : : "memory");
        auto t1 = clock::now();
        samples.push_back(std::chrono::duration_cast<std::chrono::nanoseconds>(t1 - t0).count());
        check = s;
    }

    std::sort(samples.begin(), samples.end());
    long long min_ns = samples.front();
    long long med_ns = samples[samples.size() / 2];
    std::cout << (min_ns <= med_ns) << ' ' << check << '\n'; //> 1 30000
}
```

## Эксперименты с удвоением размера и графики в двойном логарифмическом масштабе

Когда эмпирический показатель степени алгоритма неизвестен, удваивайте размер входа `n, 2n, 4n, 8n, ...` и вычисляйте отношение `r = T(2n) / T(n)`:

| Отношение при удвоении `r = T(2n)/T(n)` | Локальный показатель `log_2 r` | Класс сложности |
|---|---|---|
| `~ 1.0` | `~ 0` | `O(1)` или `O(log n)` |
| `~ 2.0` | `~ 1` | `O(n)` |
| `~ 2.0 + 2 / log_2 n` (например, `2.12` при `n = 10^5`) | `~ 1.08` | `O(n log n)` |
| `~ 4.0` | `~ 2` | `O(n^2)` |
| `~ 8.0` | `~ 3` | `O(n^3)` |

Если `T(n) ~ c * n^k`, взятие двоичного логарифма даёт прямую линию:

`log_2 T(n) = k * log_2 n + log_2 c`

На **графике в двойном логарифмическом масштабе (log-log plot)** (`log_2 n` по горизонтальной оси, `log_2 T(n)` по вертикальной оси) наклон прямой равен показателю степени `k`, а точка пересечения с осью задаёт константный множитель `c`. Отклонения от прямой информативны: плоский левый хвост показывает фиксированные накладные расходы на запуск (~50–500 нс), доминирующие при малых `n`, а резкий изгиб вверх справа отмечает момент, когда рабочий набор (working set) перестаёт помещаться в кэш L1, L2 или L3 и вытесняется в оперативную память.

```cpp run
#include <cmath>
#include <cstddef>
#include <iomanip>
#include <iostream>
#include <vector>

int main() {
    struct Point { double n, ns; };
    std::vector<Point> data{{1000, 120}, {2000, 490}, {4000, 1950}, {8000, 7820}};

    std::cout << std::fixed << std::setprecision(2);
    for (std::size_t i = 1; i < data.size(); ++i) {
        double ratio = data[i].ns / data[i - 1].ns;
        std::cout << ratio << ' ';
    }
    double sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (auto [n, ns] : data) {
        double x = std::log2(n), y = std::log2(ns);
        sx += x; sy += y; sxx += x * x; sxy += x * y;
    }
    double m = static_cast<double>(data.size());
    double slope = (m * sxy - sx * sy) / (m * sxx - sx * sx);
    std::cout << slope << '\n'; //> 4.08 3.98 4.01 2.01
}
```

## Чтение аппаратных счётчиков с помощью perf stat

Одно лишь реальное время не объясняет, почему линейный проход работает медленно. В Linux утилита `perf stat ./prog` считывает показания блока мониторинга производительности (PMU) процессора через `perf_event_open`:

- `cycles` и `instructions`: их отношение — это **IPC** (инструкций за такт, instructions per cycle). Современные ядра x86-64 завершают до 4–6 инструкций за такт; IPC ниже 1.0 обычно указывает на кэш-промахи или ошибки предсказания переходов.
- `branches` и `branch-misses`: доля ошибок предсказания переходов выше ~2–5% резко снижает пропускную способность конвейера.
- `cache-misses`: промахи кэша последнего уровня (L3), вызвавшие медленное обращение к оперативной памяти (DRAM).
- `context-switches`: подтверждает, вытесняла ли ОС ваш процесс во время замера.

```text
$ perf stat -e cycles,instructions,branches,branch-misses,cache-misses ./scan
     1,240,812,410  cycles
     3,102,044,900  instructions              # 2.50 insn per cycle
       510,112,004  branches
           180,221  branch-misses             # 0.04% of all branches
            42,310  cache-misses
       0.312418920 seconds time elapsed
```

IPC равный 2.50 при 0.04% ошибок предсказания переходов указывает на потоковую обработку, ограниченную вычислениями или пропускной способностью памяти; если IPC падает до 0.30, а `cache-misses` подскакивает в 100 раз, узким местом становится задержка доступа к памяти.

## Честное сравнение двух алгоритмов

Сравнительные замеры теряют смысл, когда два сравниваемых алгоритма выполняют разный объём скрытой работы:

- **Компилируйте с `-O2 -DNDEBUG`**: при `-O0` операции над `std::vector::operator[]` и итераторами порождают настоящие вызовы функций вместо одиночных инструкций, увеличивая накладные расходы в 5–20 раз.
- **Передавайте одинаковые свежие входные данные**: никогда не сортируйте вторым алгоритмом уже отсортированный `std::vector`. Копируйте сгенерированный исходный набор данных перед запуском каждого таймера.
- **Исключайте подготовку из замера**: выносите генерацию случайных чисел, ввод-вывод и выделение буферов за пределы измеряемого участка, если только вы не сравниваете стоимость самого выделения памяти.
- **Проверяйте совпадение результатов**: проверяйте корректность (`a == b`) до того, как анализировать время выполнения.
- **Тестируйте диапазон размеров**: сортировка вставками со сложностью `O(n^2)` обгоняет `std::sort` при `n <= 32`, так как не имеет накладных расходов на рекурсию и разбиение; один размер `n` скрывает точку пересечения графиков.
- **Чередуйте запуски**: при длительных прогонах троттлинг (thermal throttling) от перегрева замедляет тот алгоритм, который запускается вторым.

```cpp run
#include <algorithm>
#include <cstddef>
#include <iostream>
#include <random>
#include <vector>

void insertion_sort(std::vector<int> &a) {
    for (std::size_t i = 1; i < a.size(); ++i) {
        int x = a[i];
        std::size_t j = i;
        while (j > 0 && a[j - 1] > x) { a[j] = a[j - 1]; --j; }
        a[j] = x;
    }
}

int main() {
    std::mt19937 rng(42);
    std::vector<int> base(200);
    for (int &x : base) x = static_cast<int>(rng() % 1000);

    std::vector<int> a = base, b = base;   // identical copies; time only the sort
    std::sort(a.begin(), a.end());
    insertion_sort(b);

    std::cout << (a == b) << ' ' << std::is_sorted(a.begin(), a.end()) << '\n'; //> 1 1
}
```

## Когда теория расходится с измерениями

Теоретический анализ сложности предполагает модель RAM с единой стоимостью (uniform-cost RAM model), где каждое чтение из памяти занимает одинаковое время. На реальном оборудовании x86-64 задержки доступа различаются на два порядка:

| Уровень | Типичный размер | Задержка |
|---|---|---|
| Кэш данных L1 | 32–48 КиБ на ядро | ~4 такта (~1 нс) |
| Кэш L2 | 256 КиБ–1 МиБ на ядро | ~12–14 тактов (~3–4 нс) |
| Кэш L3 | 8–32 МиБ общий | ~40–50 тактов (~12–15 нс) |
| Оперативная память (DRAM) | ГиБ | ~200–300 тактов (~60–100 нс) |

Память передаётся 64-байтными **кэш-линиями** (16 значений `int` на линию). Последовательный проход по `std::vector<int>` задействует аппаратный предвыборщик (hardware prefetcher), обеспечивая поток 40+ ГиБ/с (~0.3 нс на `int`). Переходы по указателям через узлы в куче (`std::list`, `std::map` или массив случайных индексов) нарушают предвыборку: каждый шаг зависит от предыдущего чтения, что обходится в ~60–100 нс на каждый промах DRAM. Два цикла со сложностью `O(n)` могут различаться по реальному времени в 100 раз, как только рабочий набор превышает размер L3.

```mem
0x1000 | v[0..15]    | 1..16        | one 64-byte cache line (~1 ns hit, prefetched)
0x1040 | v[16..31]   | 17..32       | next contiguous line (~0.3 ns/int stream)
0x4820 | node_0      | val=1, next* | scattered heap block (~70 ns on L3 miss)
0x9f40 | node_1      | val=2, next* | dependent load breaks hardware prefetcher
```

```cpp run
#include <algorithm>
#include <iostream>
#include <numeric>
#include <random>
#include <vector>

int main() {
    const int n = 1000;
    std::vector<int> a(n), order(n), next(n);
    std::iota(a.begin(), a.end(), 1);
    std::iota(order.begin(), order.end(), 0);
    std::shuffle(order.begin(), order.end(), std::mt19937(7));
    for (int i = 0; i < n; ++i) next[order[i]] = order[(i + 1) % n];

    long long seq = 0, chased = 0;
    for (int i = 0; i < n; ++i) seq += a[i];
    for (int cur = order[0], k = 0; k < n; ++k, cur = next[cur]) chased += a[cur];

    std::cout << (seq == chased) << ' ' << seq << '\n'; //> 1 500500
}
```

**Предсказание переходов (branch prediction)** создаёт второй разрыв между оценкой Big O и измеренным временем. Современные конвейеры x86-64 имеют глубину 14–19 стадий, поэтому каждый неверно предсказанный переход сбрасывает спекулятивно выполненную работу и стоит ~15–20 тактов (~5 нс). Фильтрация неотсортированного `std::vector` с помощью `if (x >= 128)` приводит к ошибке предсказания примерно в ~50% случаев; предварительная сортировка вектора делает переход предсказуемым на ~99.9% и ускоряет точно такой же цикл `O(n)` в 3–5 раз. Замена ветвления арифметикой или условной пересылкой (`cmov`) устраняет штраф за ошибку предсказания и на неотсортированных данных.

```cpp run
#include <cstdint>
#include <iostream>
#include <random>
#include <vector>

int main() {
    std::mt19937 rng(123);
    std::vector<std::uint8_t> a(1000);
    for (auto &x : a) x = static_cast<std::uint8_t>(rng() & 255);

    long long s1 = 0, s2 = 0;
    for (std::uint8_t x : a) {
        if (x >= 128) s1 += x;         // ~50% mispredicted on random bytes (~5 ns/miss)
    }
    for (std::uint8_t x : a) {
        s2 += (x >= 128) * x;          // branchless: GCC emits cmov/setae at -O2
    }

    std::cout << (s1 == s2) << '\n'; //> 1
}
```

## Что записать в конспект

- Какие часы использовать (`steady_clock`, `CLOCK_MONOTONIC_RAW`, `CLOCK_THREAD_CPUTIME_ID`) и почему `system_clock` и `high_resolution_clock` в GCC не подходят для измерения интервалов.
- Как `do_not_optimize` и `clobber_memory` предотвращают удаление мёртвого кода без использования `volatile` внутри горячих циклов.
- Зачем нужен прогрев (холодные кэши, ленивые ошибки страниц, разгон частоты ЦП) и почему минимум и медиана лучше среднего.
- Отношения при удвоении (`2`, `4`, `8`) и определение наклона и кэш-порогов (cache cliffs) по графику в двойном логарифмическом масштабе.
- Что показывают IPC, `branch-misses` и `cache-misses` в отчёте `perf stat`.
- Правила честного сравнения (`-O2 -DNDEBUG`, свежие идентичные копии, проверка корректности, диапазон значений `n`).
- Порядок задержек для L1/L2/L3/DRAM (~1, 3–4, 12–15, 60–100 нс) и ошибки предсказания перехода (~5 нс).
