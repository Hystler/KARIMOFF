import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const { marginAnswer } = loadTypeScript("src/lib/analytics/assistant-margin.ts", {
  "@/lib/format": loadTypeScript("src/lib/format.ts")
});

test("menu contribution, portion profit and margin rate are ranked independently", () => {
  const rows = [
    { name: "Суп", revenue: 1000, profit: 500, sold: 10, unitProfit: 50, estimated: true },
    { name: "Стейк", revenue: 500, profit: 300, sold: 1, unitProfit: 325 },
    { name: "Чай", revenue: 100, profit: 80, sold: 2, unitProfit: 40 },
    { name: "Без техкарты", revenue: 1900, profit: null, sold: 20, unitProfit: null },
    { name: "Без продаж", revenue: 900, profit: 900, sold: 0, unitProfit: 900 }
  ];
  const result = marginAnswer(rows, "total", "Неделя");
  assert.match(result.title, /Суп.*≈ 500/);
  assert.match(result.rows[1].label, /Стейк/);
  assert.match(result.rows[1].value, /325/);
  assert.match(result.rows[2].label, /Чай/);
  assert.equal(result.rows[2].value, "80%");
  assert.match(marginAnswer(rows, "rate", "Неделя").title, /Чай.*80%/);
  assert.match(marginAnswer(rows, "unit", "Неделя").title, /Стейк.*325/);
});

test("absent revenue does not produce a margin rate and tied losses have no invented winner", () => {
  const tied = ["Борщ", "Салат"].map((name) => ({
    name,
    sold: 2,
    revenue: 0,
    profit: -75,
    unitProfit: -37.5
  }));
  const result = marginAnswer(tied, "total", "Вчера");
  assert.match(result.title, /Борщ.*Салат.*-75/);
  assert.equal(result.rows[2].value, "Нет данных");
  assert.match(marginAnswer(tied, "rate", "Вчера").title, /Недостаточно данных/);
  assert.match(marginAnswer([], "unit", "Вчера").title, /Недостаточно данных/);
});
