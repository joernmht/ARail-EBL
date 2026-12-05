# What regelkreis finds, and how

Every rule here is a rule on the syntax tree (parsed with acorn). Nothing is run. Each rule has its test in `test/extract.test.js`.

## States

A **state** is a property whose name matches one of `states` (globs: `mood`, `patience-*`). Its name comes from what is written:

| Written | The state is called | Rule |
|---|---|---|
| `p.mood = …`, `this.mood -= …` | `mood` | the last property name |
| `r.value = …` with `const r = this.resources.get(`goodwill-${ru}`)` | `goodwill-{ru}` | a *generic* property (`value`) is named by the getter call it comes from (`get`, `value`; see `generic`, `getters`) |
| `row[h] += …` with `const row = this.table[mode][kind]` | `table` | a computed member is named by its object |

A state belongs to its **file**: `passengers.js:mood` and `town.js:mood` are two states. The objects it is written on (`p`, `this`, `a`) are remembered as its *vias*. A read counts only through them, so `fx.mood` in the same file is something else.

## Writes

The right side of each write is classified. Saturation is taken off first: `Math.min(hi, …)`, `Math.max(lo, …)` and the functions named in `clamp` (`clamp(x, lo, hi)`, `clamp01(x)`), in any nesting.

| Form | Kind | What is kept |
|---|---|---|
| `x += r * dt`, `x -= (a + b) * dt`, `x = min(1, x + r * dt)` | **rate** | r (with its sign), as a formula; `dt` is any name in `time` |
| `x += k * dt / 60` | **rate** | k/60, as a number when k is a constant |
| `x += a * (r - x)`, `x += a * b * (r - x)` | **lag** (first-order) | the gain a·b and the reference r |
| `x = max(0, x - 0.15)`, `x -= MOOD.left` | **impulse** | Δ as a number when it is constant, else as a formula with the constants filled in |
| `x = x + a - b * p - c` | **impulse** | the terms besides x: a − b·p − c |
| `x += cond ? a : b` | **impulse**, a choice | both values, and what chooses (a random draw, if there is one) |
| `x = min(1, max(0, x))` | **limit** | the integrator's saturation |
| `x = min(x, 300)` under a condition | **limit** at an event | drawn as a reset with the impulses |
| `x = (x ?? 0.85) + Δ` | impulse | and the initial value 0.85 |
| `x = …` without x | **set** | in a constructor the initial value, elsewhere a reset |

## Accumulators

A function that adds one of its parameters to a state is an **accumulator**:

```js
_mood(who, by) { const r = this.resources.get(`mood-${who}`); r.value = Math.max(0, Math.min(100, r.value + by)); }
```

Each call is an impulse. Its value is the argument, resolved through the constants: `this._mood("ops", MOOD.late)` gives −12. A function that hands its own parameter to an accumulator is an accumulator too (`_hands(by) { this._mood("owner", by); }`), up to five steps deep. An argument with `dt` in it makes a rate. A call is matched to the accumulator by name, preferring the same file; `this.f()` only in the same file. A call that two accumulators could answer is left out, with a note.

## Conditions and chance

Each write keeps the conditions it is under inside its function: the tests of `if`/`else`, `?:`, the left side of `&&` (and of `||`, negated). A condition with a **random draw** makes the impulse a random one. A random draw is a call of a method in `randomMethods` (`next`, `chance`, `uniform` …) on something named in `random` (`rng`, `this.rng("key")`), or `Math.random()`. The probability is read where it is written:

- `rng.next() < p` gives p;
- `rng.chance(p)` gives p;
- `ACCEPT[fair]` with a constant object gives `{true: 0.85, false: 0.25}[fair]`.

A draw stored in a local name (`const taken = rng.next() < p`) is followed.

## Reads

A read of a state is one of:

- **a threshold**: a comparison `<`, `<=`, `>`, `>=` with something that is not the state. Its **actions** are the calls made when it holds: in the `if` branch, the right side of `&&`, or the value a `?:` gives. A **guard clause** (`if (x >= c || done) return;` followed by the action) is read as the threshold x < c. Its actions are the function itself and the calls after the guard.
- **a coupling**: a read inside the update of *another* state.
- **a use**: anything else, grouped by function (display, scores, records).

Reads through a local alias (`const g = this.value("goodwill"); if (g < 62) …`) and through a **getter** (a function that returns the state, or its rounding) count as reads of the state.

What is part of a state's own update is not listed as a read:

- a bound that guards a write directly (`if (x < 0.85) x = min(0.85, x + r·dt)`);
- reads in a function that updates the state.

## Decisions

A call of a function in `decide` (default `ask`) marks its function as a **decision**. The `options` (their `id`s), the `scale` (min, max, unit), the `fallback` and `within` are read from the object it is given.

## Links between them

- **action**: a threshold whose action is, or calls, a function in which a state gets an impulse. With a decision in between, the diagram puts a person block between the threshold and the impulses. A state that phones and gets back the answer of the person phoned is a loop closed by the code itself.
- **threshold**: a threshold without its own calls, in a function that gives another state an impulse. For example, counting the unhappy passengers, then complaining.
- **use**: a function that reads one state and gives another one an impulse.
- **coupling**: one state in the update of another.

"Calls" means the functions of the same file called as `this.f()` from the action, one step deep.

## Determinism

The files are read in sorted order, the states sorted by file and name, their writes by line and column, and the links by a key. The JSON has no times or random ids, so the same code gives the same `model.json` and `index.html`, byte for byte. `test/build.test.js` builds twice and compares, and runs the extraction on the files in reverse order.
