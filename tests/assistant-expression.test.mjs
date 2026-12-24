import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const { calculateExpression } = loadTypeScript("src/lib/analytics/assistant-expression.ts", {
  zod: { z },
  "./assistant-router": {},
  "@/lib/format": loadTypeScript("src/lib/format.ts")
});
const span = { from: "2026-11-01", to: "2026-11-30" };
const rub = (label) => ({ label, unit: "rub" });
const catalog = {
  finance: {
    label: "Сеть",
    measures: {
      revenue: rub("Выручка"),
      payroll: rub("ФОТ"),
      rent: rub("Аренда"),
      profit: rub("Прибыль"),
      orders: { label: "Заказы", unit: "count" },
      margin: { label: "Маржа", unit: "percent" }
    }
  },
  menu: { label: "Меню", measures: { profit: rub("Прибыль"), sold: { label: "Порции", unit: "count" } } },
  channels: { label: "Каналы", measures: { profit: rub("Прибыль") } },
  stock: { label: "Склад", period: "current", measures: { value: rub("Остаток") } }
};
const row = (key, name, values) => ({ key, name, values });
const total = row("all", "Сеть", {
  revenue: 500,
  payroll: 80,
  rent: 20,
  profit: 200,
  orders: 10,
  margin: 40
});
const menu = [
  row("a", "Уха", { profit: 90, sold: 9 }),
  { ...row("b", "Суп с ёршом", { profit: 30, sold: 1 }), estimated: true },
  row("c", "Суп с рисом", { profit: null, sold: 2 })
];
function run(tokens, options = {}, data = {}) {
  const tables = { finance: [total], menu, channels: [row("a", "Зал", { profit: 20 })], ...data };
  return calculateExpression(
    catalog,
    async (table, window) => {
      assert.deepEqual(window, span);
      return { rows: tables[table], link: { label: table, href: "/" + table }, period: "Ноябрь" };
    },
    { tokens, selection: "all", entity: "", limit: 1, ...options },
    span
  );
}

test("сложная формула раскрывает действия, источники, период и исходные значения", async () => {
  const { answer } = await run(["finance.payroll", "finance.rent", "add", "finance.revenue", "share"]);
  assert.match(answer.title, /ФОТ .*Аренда.*Выручка × 100.*20%/);
  assert.equal(answer.body, "Ноябрь");
  assert.deepEqual(
    answer.rows.map((r) => r.value),
    ["80 ₽", "20 ₽", "500 ₽"]
  );
  assert.equal(answer.links.length, 1);
});

test("рейтинг считается после деления, пропуски и оценки видны", async () => {
  const tokens = ["menu.profit", "menu.sold", "divide"];
  const best = await run(tokens, { selection: "highest" });
  assert.equal(best.reference.key, "b");
  assert.match(best.answer.title, /Суп с ёршом .*≈ 30 ₽/);
  assert.match(best.answer.note, /2 из 3/);
  assert.equal((await run(tokens, { selection: "lowest" })).reference.key, "a");
  const list = await run(["finance.profit", "menu.profit", "subtract"], { selection: "highest", limit: 2 });
  assert.equal(list.reference.metric, "menu.profit");
  assert.equal(list.answer.rows[0].label, "Суп с ёршом");
  assert.equal(list.answer.links.length, 2);
  assert.match(list.answer.rows[0].value, /170 ₽.*200 ₽.*30 ₽/);
});

test("уточняет неоднозначное название, учитывает полные слова, ё и фокус", async () => {
  const tokens = ["menu.profit", "finance.profit", "share"];
  const named = (entity) => run(tokens, { selection: "named", entity });
  assert.equal((await named("суп")).answer.title, "Нужно уточнение");
  assert.equal((await named("ерш")).answer.title, "Нужно уточнение");
  assert.match((await named("ЕРШОМ")).answer.title, /15%/);
  assert.match((await run(tokens, { selection: "focus", focusKey: "a" })).answer.title, /45%/);
  assert.equal((await run(tokens, { selection: "focus" })).answer.title, "Нужно уточнение");
});

test("деление на ноль, отрицательное основание, пропуск и переполнение не дают числа", async () => {
  for (const orders of [null, 0, -1, Infinity, NaN, Number.MIN_VALUE]) {
    const { answer } = await run(
      ["finance.revenue", "finance.orders", "divide"],
      {},
      {
        finance: [row("all", "Сеть", { revenue: 100, orders })]
      }
    );
    assert.equal(answer.title, "Нужно уточнение");
  }
});

test("проверяет стек, каталог, единицы и период до чтения", async () => {
  const revenue = "finance.revenue";
  for (const tokens of [
    [revenue],
    [revenue, "42", "add"],
    [revenue, "constructor", "multiply"],
    ["add", revenue, revenue],
    [revenue, revenue, revenue],
    [revenue, revenue, "eval"],
    [revenue, "finance.orders", "share"],
    [revenue, "finance.margin", "subtract"],
    [revenue, revenue, "multiply"],
    ["finance.orders", revenue, "divide"],
    ["stock.value", revenue, "add"],
    Array(7).fill(revenue).concat(Array(6).fill("add"))
  ]) {
    const result = await calculateExpression(
      catalog,
      async () => assert.fail("Лишнее чтение"),
      {
        tokens,
        selection: "all",
        entity: "",
        limit: 1
      },
      span
    );
    assert.equal(result.answer.title, "Нужно уточнение");
  }
  assert.equal((await run(["menu.profit", "channels.profit", "add"])).answer.title, "Нужно уточнение");
});

test("проценты масштабируются, отношение одинаковых величин безразмерно", async () => {
  assert.match((await run(["finance.revenue", "finance.margin", "multiply"])).answer.title, /200 ₽/);
  assert.match((await run(["finance.orders", "finance.rent", "multiply"])).answer.title, /200 ₽/);
  assert.match((await run(["finance.revenue", "finance.profit", "divide"])).answer.title, /2,5 раза/);
});

test("вывод ограничен десятью позициями", async () => {
  const rows = Array.from({ length: 15 }, (_, i) => row(String(i), "Блюдо " + i, { sold: 1, profit: i }));
  const result = await run(
    ["menu.profit", "finance.profit", "share"],
    { selection: "highest", limit: 99 },
    { menu: rows }
  );
  assert.equal(result.answer.rows.length, 10);
  assert.equal(result.answer.rows[0].label, "Блюдо 14");
  assert.match(result.answer.note, /10 из 15/);
});
