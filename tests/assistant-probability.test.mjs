import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const today = "2026-10-08";
const scope = { role: "owner", locationIds: null, cacheKey: "owner:all" };
const sampleDays = [
  "2026-10-02",
  "2026-09-25",
  "2026-09-18",
  "2026-09-11",
  "2026-09-04",
  "2026-08-28",
  "2026-08-21",
  "2026-08-14",
  "2026-08-07",
  "2026-07-31",
  "2026-07-24",
  "2026-07-17",
  "2026-07-10"
];
const latestDay = { day: "2026-10-07", revenue: 900 };
const history = (revenueForIndex) =>
  sampleDays.map((day, index) => ({
    day,
    revenue: revenueForIndex(index)
  }));

function loadProbability(days) {
  const calls = [];
  const sql = {
    unsafe: async (text, values) => {
      calls.push({ text, values });
      return values ? days : [];
    }
  };
  const { revenueProbability } = loadTypeScript("src/lib/analytics/assistant-probability.ts", {
    "server-only": {},
    "@/lib/format": loadTypeScript("src/lib/format.ts"),
    "@/lib/postgres/server": { getPostgresSql: () => ({ begin: (run) => run(sql) }) }
  });

  return { revenueProbability, calls };
}

const values = (answer) => Object.fromEntries(answer.rows.map(({ label, value }) => [label, value]));

test("fixed threshold counts strict exceedances with an interval and uses the closed Moscow window", async () => {
  const { revenueProbability, calls } = loadProbability([
    latestDay,
    ...history((index) => (index < 6 ? 1_001 : index === 6 ? 1_000 : 999))
  ]);
  const answer = values(await revenueProbability(scope, today, 1_000));

  assert.deepEqual(calls.at(-1).values, ["2026-07-16T21:00:00.000Z", "2026-10-07T21:00:00.000Z"]);
  assert.match(calls.at(-1).text, /s\.analytics_at at time zone 'Europe\/Moscow'/);
  assert.match(calls.at(-1).text, /sum\(s\.net_revenue\)/);
  assert.match(calls.at(-1).text, /from public\.canonical_analytics_sales s/);
  assert.match(calls.at(-1).text, /where s\.analytics_included = true/);
  assert.equal(answer["Дата прогноза"], "09.10.2026");
  assert.equal(answer["Период выборки"], "17.07.2026 — 02.10.2026 (МСК)");
  assert.equal(answer["Дней выше порога"], "6 из 12");
  assert.equal(answer["Оценка по истории"], "50%");
  assert.equal(answer["95%-й интервал Уилсона"], "25,4% — 74,6%");
});

test("last week's value sets the threshold and leaves twelve earlier observations", async () => {
  const { revenueProbability, calls } = loadProbability([
    latestDay,
    ...history((index) => (index === 0 ? 20 : 21))
  ]);
  const result = await revenueProbability(scope, today, null);
  const answer = values(result);

  assert.equal(calls.at(-1).values[0], "2026-07-09T21:00:00.000Z");
  assert.match(result.body, /02\.10\.2026/);
  assert.equal(answer["Период выборки"], "10.07.2026 — 25.09.2026 (МСК)");
  assert.equal(answer["Порог чистой выручки"], "20 ₽");
  assert.equal(answer["Дней выше порога"], "12 из 12");
  assert.equal(answer["95%-й интервал Уилсона"], "75,8% — 100%");
});

test("zero exceedances retain an upper uncertainty bound", async () => {
  const { revenueProbability } = loadProbability([latestDay, ...history(() => 50)]);
  const answer = values(await revenueProbability(scope, today, 50));

  assert.equal(answer["Дней выше порога"], "0 из 12");
  assert.equal(answer["95%-й интервал Уилсона"], "0% — 24,2%");
});

test("a missing comparable day, a missing threshold, and stale records produce no probability", async () => {
  const complete = history(() => 50);
  for (const { rows, threshold, body } of [
    { rows: [latestDay, ...complete.filter((_, index) => index !== 3)], threshold: 25, body: /все 12/ },
    { rows: [latestDay, ...complete.slice(1)], threshold: null, body: /02\.10\.2026 нет выручки/ },
    { rows: complete, threshold: 25, body: /двух последних завершённых дней/ }
  ]) {
    const { revenueProbability } = loadProbability(rows);
    const answer = await revenueProbability(scope, today, threshold);
    assert.match(answer.body, body);
    assert.equal(values(answer)["Оценка по истории"], undefined);
    assert.equal(values(answer)["95%-й интервал Уилсона"], undefined);
  }
});

test("the server denies restricted roles and location scopes before querying", async () => {
  const { revenueProbability, calls } = loadProbability([]);
  await assert.rejects(revenueProbability({ ...scope, role: "manager" }, today, 50), /owner_briefing_denied/);
  await assert.rejects(revenueProbability({ ...scope, locationIds: [] }, today, 50), /owner_briefing_denied/);
  assert.deepEqual(calls, []);
});
