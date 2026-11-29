/**
 * ARail as a test bed for software (issue #298): run a program in a slot against the simulated
 * railway on reproducible mornings, and compare it with ARail's own.
 *
 * A trial is one morning: a world with a program in its slot, stepped to its end; a program that
 * is elsewhere (outside the browser, behind tools/testbed.mjs) is waited for between the steps, so
 * that the same seed gives the same morning however long it takes to answer. A comparison plays
 * the same seeds with each program and puts the numbers side by side.
 *
 * The harness knows no railway: the world is handed in (a game of arail/game, made by the caller),
 * and says what it counted in `account()`.
 * @module arail/software/testbed
 */

/**
 * What is compared, by the key of a world's account: its label, its unit, and whether less is
 * better.
 */
export const METRICS = [
  { key: "through", label: "Trains through", unit: "", less: false },
  { key: "added_min", label: "Delay added", unit: "min", less: true },
  { key: "kept", label: "Connections kept", unit: "", less: false },
  { key: "across", label: "Trains at the other platform", unit: "", less: true },
  { key: "routes_program", label: "Routes set by the program", unit: "", less: false },
  { key: "refused", label: "Commands the interlocking refused", unit: "", less: true },
  { key: "erred", label: "Routes taken by another train, or set too early", unit: "", less: true },
  { key: "errors", label: "Errors and silences of the program", unit: "", less: true },
  { key: "answer_ms", label: "Time to answer", unit: "ms", less: true },
];

/**
 * One morning with a program in the slot.
 * @param {{t: number, over: unknown, step: (dt: number) => void, sync?: () => Promise<void>, leave?: () => Promise<void>, account: () => object, score?: () => {total: number}, result?: () => object}} world
 * @param {{tick?: number, limit_s?: number, hands?: ((world: object) => void) | null}} [options] `tick`: the step (s);
 *   `limit_s`: the latest end; `hands`: what a signaller does before every step (default: nothing, hands off)
 * @returns {Promise<object>} the world's account, with the program's errors, its mean time to answer, and the result where the world has one
 */
export async function trial(world, { tick = 0.5, limit_s = 3600, hands = null } = {}) {
  while (!world.over && world.t < limit_s) {
    hands?.(world);
    world.step(tick);
    await world.sync?.();
  }
  const a = world.account(), res = world.result?.() ?? null;
  await world.leave?.();
  return {
    ...a, errors: (a.slot?.errors ?? 0) + (a.slot?.problems ?? 0), answer_ms: a.slot?.calls ? Math.round((a.slot.ms / a.slot.calls) * 100) / 100 : 0,
    score: res?.score ?? world.score?.().total ?? null, passed: res?.passed ?? null, stuck: res?.stuck ?? [], t: world.t,
  };
}

/**
 * The same mornings with each program.
 * @param {{programs: Array<{id: string, title?: string, world: (seed: number) => object | Promise<object>}>, seeds: number[], tick?: number, hands?: ((world: object) => void) | null,
 *   onTrial?: (row: object) => void}} spec `world`: makes the world of a seed with that program in its slot
 * @returns {Promise<{seeds: number[], programs: Array<{id: string, title: string, rows: object[], mean: Record<string, number>, stuck: number}>}>}
 */
export async function compare({ programs, seeds, tick = 0.5, hands = null, onTrial = null }) {
  const out = [];
  for (const p of programs) {
    const rows = [];
    for (const seed of seeds) {
      const row = { seed, ...(await trial(await p.world(seed), { tick, hands })) };
      rows.push(row);
      onTrial?.({ program: p.id, ...row });
    }
    const mean = Object.fromEntries(METRICS.map((m) => [m.key, Math.round((rows.reduce((s, r) => s + (Number(r[m.key]) || 0), 0) / Math.max(1, rows.length)) * 100) / 100]));
    out.push({ id: p.id, title: p.title ?? p.id, rows, mean, stuck: rows.filter((r) => r.stuck?.length).length });
  }
  return { seeds, programs: out };
}

/**
 * A comparison as text (Markdown): the means side by side, the mornings on which the programs
 * differed most, and what went wrong with a program.
 * @param {Awaited<ReturnType<typeof compare>>} result
 * @returns {string}
 */
export function report(result) {
  const { programs, seeds } = result, lines = [];
  lines.push(`# Test bed: ${programs.map((p) => p.title).join(" against ")}`, "");
  // a run of seeds is said as its ends, a list as itself
  const run = seeds.every((x, i) => i === 0 || x === seeds[i - 1] + 1), named = seeds.length === 1 ? `seed ${seeds[0]}` : run ? `seeds ${seeds[0]} to ${seeds.at(-1)}` : `seeds ${seeds.join(", ")}`;
  lines.push(`${seeds.length === 1 ? "1 morning" : `${seeds.length} mornings`} (${named}), the same for each program.`, "");
  lines.push(`| | ${programs.map((p) => p.title).join(" | ")} |`, `| --- | ${programs.map(() => "---:").join(" | ")} |`);
  for (const m of METRICS) lines.push(`| ${m.label}${m.unit ? ` (${m.unit})` : ""}, mean | ${programs.map((p) => p.mean[m.key]).join(" | ")} |`);
  lines.push(`| Mornings with a train that did not get through | ${programs.map((p) => p.stuck).join(" | ")} |`, "");
  // every other program against the first, which is the reference
  const a = programs[0];
  for (const b of programs.slice(1)) {
    const diff = seeds.map((seed, i) => ({ seed, i, d: (b.rows[i]?.added_min ?? 0) - (a.rows[i]?.added_min ?? 0) }));
    const better = diff.filter((x) => x.d < -0.25).length, worse = diff.filter((x) => x.d > 0.25).length;
    lines.push(`By the delay added, ${b.title} was better than ${a.title} on ${better} mornings, worse on ${worse}, and within a quarter of a minute on ${seeds.length - better - worse}.`, "");
    const far = [...diff].sort((x, y) => Math.abs(y.d) - Math.abs(x.d)).slice(0, 5).filter((x) => Math.abs(x.d) > 0.25);
    if (far.length) {
      lines.push("The mornings they differed most on:", "");
      for (const x of far) lines.push(`- seed ${x.seed}: ${a.title} ${a.rows[x.i].added_min} min, ${b.title} ${b.rows[x.i].added_min} min`);
      lines.push("");
    }
  }
  for (const p of programs) {
    const bad = p.rows.filter((r) => r.errors || r.stuck?.length);
    if (!bad.length) continue;
    lines.push(`${p.title}: ${bad.map((r) => `seed ${r.seed}${r.stuck?.length ? ` (stuck: ${r.stuck.join(", ")})` : ""}${r.errors ? ` (${r.errors} errors)` : ""}`).join("; ")}.`, "");
  }
  return lines.join("\n");
}
