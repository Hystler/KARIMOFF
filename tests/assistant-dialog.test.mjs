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
function fixture(steps = null, revenue = 12000) {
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
          values:
            table === "finance"
              ? { revenue, averageCheck: 500, rent: 1200, payroll: 1800 }
              : { writeOffs: 300 }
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
    "./assistant-breakdowns": { breakdowns: {} },
    "./assistant-openai": {
      withAssistantModel: async (text, actor, plan) => ({ route: "openai", plan: await plan("stub", text) })
    },
    "./assistant-router": {
      assistantModel: "test",
      requestStructured: async (_, guide, input) => {
        calls.push(JSON.parse(input));
        return { lookups: [], steps: typeof steps === "function" ? steps(calls.length - 1) : steps };
      }
    }
  });
  return {
    calls,
    reads,
    ask: (question, context = null, as = scope) =>
      answerDialog(as, { question, context, useAI: steps !== null }, now),
    local: (question, context = null) => answerDialog(scope, { question, context, useAI: false }, now)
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
  const { ask, local, calls, reads } = fixture(steps);
  const start = await local(q);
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
  const changed = await local("А за 14 дней?", context);
  assert.match(changed.answer.title, /2,5%/);
  assert.deepEqual(reads.at(-1), ["finance", "2026-12-10", "2026-12-24"]);
  const comparison = await local("Сравни с прошлым периодом", context);
  assert.equal(comparison.answer.parts.length, 2);
  assert.match(comparison.answer.parts[1].links[1].href, /from=2026-12-10&to=2026-12-16$/);
  const zero = await fixture(steps, 0).ask(question);
  assert.doesNotMatch(zero.answer.parts[0].title, /%|Infinity/);
  assert.match(zero.answer.parts[0].body, /положительное/);
});
test("неподтверждённые параметры и неизвестная позиция не дают выдуманного ответа", async () => {
  const { ask, local, calls, reads } = fixture([
    simpleStep("menu.revenue", { selection: "named", entity: "Паста" })
  ]);
  await assert.rejects(ask(q, null, { ...scope, locationIds: ["some"] }), /denied/);
  const tampered = JSON.parse((await local(q)).context);
  tampered.refs[0].profit = 999;
  for (const context of [null, JSON.stringify(tampered), "{"]) {
    assert.match((await local("А в процентах?", context)).answer.title, /уточнение/);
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

test("при включённой модели весь диалог планируется до локального разбора, данные остаются на сервере", async () => {
  const { ask, calls, reads } = fixture(
    (i) =>
      [
        [simpleStep("menu.profit", { selection: "highest" })],
        [{ repeat: "value", period: "A" }],
        [simpleStep("menu.margin", { selection: "focus" })],
        [simpleStep("menu.revenue", { selection: "named", entity: "NAME_A" })],
        [{ unavailable: "missing_data" }]
      ][i]
  );
  let first = await ask(q);
  const long = await ask("ок, а за 3 месяца последних?", first.context);
  assert.match(long.answer.links[0].href, /from=2026-09-24&to=2026-12-23/);
  const rate = await ask("А в процентах?", long.context);
  assert.match(rate.answer.title, /Паста.*50%/);
  assert.equal(rate.answer.model, "test");
  const named = await ask("Выручка с «Ролл»?", rate.context);
  assert.match(named.answer.title, /Ролл.*1.000/);
  // This phrase also matches a local report. The server must never overwrite the planner's refusal.
  const unknown = await ask(q, named.context);
  assert.match(unknown.answer.title, /уточнение/);
  assert.equal(calls.length, 5);
  assert.deepEqual(
    reads.map((r) => r[0]),
    Array(4).fill("menu")
  );
  assert.doesNotMatch(JSON.stringify(calls), /Паста|Ролл|dish-|2026|1500|3 месяца/);
});
test("формула из разных отчётов воспроизводится за другой период по контексту без чисел", async () => {
  const tokens = [
    "finance.payroll",
    "finance.rent",
    "add",
    "losses.writeOffs",
    "add",
    "finance.revenue",
    "share"
  ];
  const { ask, calls, reads } = fixture(
    (i) =>
      [
        [{ tokens, selection: "all", entity: "", period: "A" }],
        [{ repeat: "value", period: "A" }],
        [{ repeat: "compare", period: "default" }]
      ][i]
  );
  const first = await ask("Доля зарплат, аренды и списаний в обороте за 7 дней?");
  assert.match(first.answer.title, /27,5%/);
  assert.equal(first.answer.links.length, 2);
  assert.equal(reads.length, 2);
  const changed = await ask("А в ноябре?", first.context);
  assert.match(changed.answer.title, /27,5%/);
  assert.match(changed.answer.links[1].href, /from=2026-11-01&to=2026-11-30/);
  const compared = await ask("Сравни с прошлым периодом", changed.context);
  assert.match(compared.answer.parts[1].links[0].href, /from=2026-10-01&to=2026-10-31/);
  assert.doesNotMatch(JSON.stringify(calls), /1800|1200|2026|27,5|12000/);
});
test("числовой фильтр применяется до сортировки и не теряется при смене периода", async () => {
  const filtered = {
    ...simpleStep("menu.profit", { selection: "highest" }),
    where: { field: "menu.margin", op: "gt", value: "VALUE_A" }
  };
  const { ask, calls } = fixture((i) => (i === 0 ? [filtered] : [{ repeat: "value", period: "A" }]));
  const first = await ask("Кто дал больше прибыли среди позиций с маржей выше 77%?");
  assert.match(first.answer.title, /Ролл.*900/);
  assert.match(first.answer.note, /Маржа > 77%/);
  assert.match((await ask("А за месяц?", first.context)).answer.title, /Ролл.*900/);
  assert.doesNotMatch(JSON.stringify(calls), /77|Ролл/);
  assert.match(
    (await fixture([filtered]).ask("Кто дал больше прибыли при пороге в 500 рублей?")).answer.title,
    /уточнение/
  );
  const invalid = fixture([{ ...filtered, where: { ...filtered.where, value: "VALUE_Z" } }]);
  await assert.rejects(invalid.ask("Маржа от 30%?"));
  assert.deepEqual(invalid.reads, []);
});

test("процент из вопроса участвует в формуле, повтор использует его без отправки суммы модели", async () => {
  const tokens = ["finance.revenue", "finance.rent", "VALUE_A", "multiply", "subtract"];
  const { ask, local, calls } = fixture((i) =>
    i ? [{ repeat: "value", period: "A" }] : [{ tokens, period: "default", selection: "all", entity: "" }]
  );
  const first = await ask("Вычти из выручки 17% аренды");
  assert.match(first.answer.title, /17%.*11.796/);
  assert.doesNotMatch(first.answer.title, /17% \/ 100/);
  const changed = await ask("А за июнь?", first.context);
  assert.match(changed.answer.title, /17%.*11.796/);
  assert.match((await local("А за 7 дней?", first.context)).answer.title, /17%.*11.796/);
  assert.doesNotMatch(JSON.stringify(calls), /17|12000|1200/);
});
