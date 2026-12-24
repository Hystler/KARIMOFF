import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const now = new Date("2026-12-24T08:00:00Z");
const scope = { role: "owner", locationIds: null, cacheKey: "owner:test" };
const load = (name, deps = {}) =>
  loadTypeScript("src/lib/analytics/" + name + ".ts", { "server-only": {}, zod: { z }, ...deps });
const format = loadTypeScript("src/lib/format.ts");
const { commerce } = load("assistant-commerce", { "./trade": {}, "./menu-report": {} });
const { operations } = load("assistant-operations", {
  "@/lib/inventory": {},
  "./hall": {},
  "./losses": {},
  "./retention": {}
});
const { marginAnswer } = load("assistant-margin", { "@/lib/format": format });
const { simpleStep } = load("assistant-plan");
const q = "На какой позиции мы зарабатываем больше всего маржи?";
function fixture(steps = [], revenue = 12000) {
  const rows = [
    { key: "dish-1", name: "Паста", sold: 20, profit: 1500, revenue: 3000, unitProfit: 75, margin: 50 },
    { key: "dish-2", name: "Ролл", sold: 10, profit: 900, revenue: 1000, unitProfit: 90, margin: 90 }
  ];
  const calls = [],
    reads = [];
  async function read(table, { range }) {
    reads.push([table, range.fromDateKey, range.toDateKeyExclusive]);
    if (table === "menu") return { rows: rows.map((r) => ({ key: r.key, name: r.name, values: r })) };
    return {
      rows: [
        {
          key: "all",
          name: "Все точки",
          values: table === "finance" ? { revenue, averageCheck: 500 } : { writeOffs: 300 }
        }
      ]
    };
  }
  const { answerDialog } = load("assistant-dialog", {
    "@/lib/format": format,
    "./assistant-commerce": { commerce, loadCommerce: read },
    "./assistant-operations": { operations, loadOperation: read },
    "./owner-briefing": {
      assistantIngredients: async () => [],
      answerOwner: async (_, request) => marginAnswer(rows, request.metric, "28 дней")
    },
    "./assistant-openai": {
      withAssistantModel: async (text, actor, plan) => ({ route: "openai", plan: await plan("stub", text) })
    },
    "./assistant-router": {
      assistantModel: "test",
      requestStructured: async (_, guide, input) => {
        calls.push(JSON.parse(input));
        return { steps };
      }
    }
  });
  return {
    calls,
    reads,
    ask: (question, context = null, as = scope) => answerDialog(as, { question, context, useAI: true }, now)
  };
}
test("уточнения сохраняют победителя в рублях, даже если по проценту лидирует другое блюдо", async () => {
  const { ask, calls, reads } = fixture();
  const start = await ask(q);
  const follow = await ask("А в процентах?", start.context);
  assert.match(follow.answer.title, /Паста.*50%/);
  assert.deepEqual(follow.answer.rows.at(-1), { label: "Лидер по проценту · Ролл", value: "90%" });
  assert.match((await ask("Сколько продали?", follow.context)).answer.title, /Паста.*20/);
  assert.match((await ask(q + " А в процентах?")).answer.parts[1].title, /Паста.*50%/);
  await ask("А за 7 дней?", follow.context);
  assert.deepEqual(reads.at(-1), ["menu", "2026-12-17", "2026-12-24"]);
  assert.deepEqual(calls, []);
});
test("несколько показателей за один запрос, источники обеих сумм и тот же расчёт за другой период", async () => {
  const steps = [
    simpleStep("losses.writeOffs", { operation: "share", base: "finance.revenue", period: "A" }),
    simpleStep("finance.averageCheck", { period: "A" })
  ];
  const { ask, calls, reads } = fixture(steps);
  const start = await ask(q);
  const question = "Какая доля списаний в выручке за 7 дней и какой средний чек?";
  const { answer, context } = await ask(question, start.context);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].previous, ["menu.profit:highest:focus"]);
  assert.match(calls[0].question, /PERIOD_A/);
  assert.doesNotMatch(JSON.stringify(calls), /Паста|dish-1|1500/);
  const [share, check] = answer.parts;
  assert.match(share.title, /2,5%/);
  assert.match(check.title, /500/);
  assert.equal(share.links.length, 2);
  assert.equal(reads.length, 2);
  for (const link of share.links) assert.match(link.href, /period=custom&from=2026-12-17&to=2026-12-23$/);
  const changed = await ask("А за 14 дней?", context);
  assert.match(changed.answer.title, /2,5%/);
  assert.deepEqual(reads.at(-1), ["finance", "2026-12-10", "2026-12-24"]);
  const comparison = await ask("Сравни с прошлым периодом", context);
  assert.equal(comparison.answer.parts.length, 2);
  assert.match(comparison.answer.parts[1].links[1].href, /from=2026-12-10&to=2026-12-16$/);
  const zero = await fixture(steps, 0).ask(question);
  assert.doesNotMatch(zero.answer.parts[0].title, /%|Infinity/);
  assert.match(zero.answer.parts[0].body, /положительное/);
});
test("неподтверждённые параметры и неизвестная позиция не дают выдуманного ответа", async () => {
  const { ask, calls, reads } = fixture([
    simpleStep("menu.revenue", { selection: "named", entity: "Паста" })
  ]);
  await assert.rejects(ask(q, null, { ...scope, locationIds: ["some"] }), /denied/);
  const tampered = JSON.parse((await ask(q)).context);
  tampered.refs[0].profit = 999;
  for (const context of [null, JSON.stringify(tampered), "{"]) {
    assert.match((await ask("А в процентах?", context)).answer.title, /уточнение/);
  }
  for (const phrase of [
    "Выручка с 1 по 31 февраля",
    "Выручка за 400 дней",
    "Выручка за январь 2027",
    "Выручка PERIOD_A"
  ]) {
    assert.match((await ask(phrase)).answer.title, /уточнение/);
  }
  assert.deepEqual([calls, reads], [[], []]);
  assert.match((await ask("Сколько принесло блюдо «Ролл»?")).answer.title, /уточнение/);
  for (const step of [
    simpleStep("finance.__proto__"),
    simpleStep("finance.revenue", { period: "C" }),
    simpleStep("finance.revenue", { operation: "share" }),
    { ...simpleStep("finance.revenue"), amount: 999 }
  ]) {
    const invalid = fixture([step]);
    await assert.rejects(invalid.ask("Какой был оборот?"));
    assert.deepEqual(invalid.reads, []);
  }
});

test("при ранжировании долей лидирует максимальное отношение, даже если сумма меньше", async () => {
  const { ask } = fixture([
    simpleStep("menu.profit", { selection: "highest", operation: "share", base: "menu.revenue" })
  ]);
  const { answer } = await ask("У какой позиции выше доля валовой прибыли в выручке?");
  assert.match(answer.title, /Ролл.*90%/);
});

test("валовая прибыль и уточнение маржи одного блюда используют общую таблицу только за один период", async () => {
  const profit = simpleStep("menu.profit", { selection: "highest" });
  const rate = simpleStep("menu.margin", { selection: "focus" });
  const { answer } = await fixture([profit, rate]).ask("У какого блюда самый большой вал, а маржа в %?");
  assert.match(answer.title, /Паста.*1.500/);
  assert.equal(answer.parts, undefined);
  assert.equal(answer.rows.filter((row) => row.label === "Выручка").length, 1);
  assert.equal(answer.rows.find((row) => row.label === "Маржа").value, "50%");
  assert.match(answer.rows.at(-1).label, /Лидер по проценту.*Ролл/);
  assert.equal(answer.links.length, 1);
  const both = await fixture([
    { ...profit, period: "A" },
    { ...rate, period: "B" }
  ]).ask("Какой лидер по валу за 7 дней, а его маржа за 14 дней?");
  assert.equal(both.answer.parts.length, 2);
  assert.notEqual(both.answer.parts[0].links[0].href, both.answer.parts[1].links[0].href);
});
