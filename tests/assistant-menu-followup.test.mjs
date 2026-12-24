import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

test("оба уточнения о фудкосте относятся к первому кандидату на пересмотр меню", async (t) => {
  const rows = [
    { key: "burger", name: "Классический бургер", sold: 40, revenue: 20000, unitProfit: 400 },
    { key: "soup", name: "Суп", sold: 3, revenue: 600, unitProfit: 100 },
    { key: "teriyaki", name: "Терияки с кунжутом", sold: 2, revenue: 500, unitProfit: 90 }
  ].map((row) => ({ ...row, profit: row.sold * row.unitProfit, saleRevenue: row.revenue, pairs: [] }));
  const withAssistantModel = t.mock.fn(async () => null);
  const { answerDialog } = loadTypeScript("src/lib/analytics/assistant-dialog.ts", {
    "server-only": {},
    zod: { z },
    "@/lib/format": loadTypeScript("src/lib/format.ts"),
    "@/lib/reservations/model": {},
    "@/lib/postgres/server": {},
    "./assistant-probability": {},
    "./assistant-ingredient": {},
    "./forecast": {},
    "./planning": {},
    "./trade": {},
    "./menu-report": { loadMenu: async () => ({ rows }) },
    "./assistant-operations": { operations: {} },
    "./assistant-breakdowns": { breakdowns: {} },
    "./assistant-openai": { withAssistantModel },
    "./assistant-router": {}
  });
  const scope = { role: "owner", locationIds: null, cacheKey: "owner:test" };
  const ask = (question, context = null) =>
    answerDialog(scope, { question, context, useAI: false }, new Date("2026-12-24T08:00:00Z"));
  const leader = await ask("На какой позиции мы зарабатываем больше всего маржи за 7 дней?");
  assert.match(leader.answer.title, /Классический бургер/);
  const review = await ask("Что лучше убрать из меню?", leader.context);
  assert.match(review.answer.title, /Терияки с кунжутом/);
  assert.match(review.answer.rows[1].label, /Суп/);
  let context = review.context;
  for (const question of ["Какой там фудкост получается?", "себестоимость в процентах там какая"]) {
    const reply = await ask(question, context);
    assert.equal(withAssistantModel.mock.callCount(), 0, question);
    assert.match(reply.answer.title, /Терияки с кунжутом.*фудкост.*64%/i);
    assert.equal(
      reply.answer.links[0].href,
      "/admin/analytics/menu?period=custom&from=2026-11-26&to=2026-12-23"
    );
    assert.equal(reply.answer.rows.find((r) => r.label === "Себестоимость").value, "320 ₽");
    assert.equal(reply.answer.rows.find((r) => r.label === "Выручка").value, "500 ₽");
    context = reply.context;
  }
  const total = await ask("А в рублях?", context);
  assert.match(total.answer.title, /Терияки с кунжутом.*себестоимость.*320 ₽/);
  const portion = await ask("Себестоимость порции?", total.context);
  assert.match(portion.answer.title, /Терияки с кунжутом.*160 ₽/);
  const week = await ask("А за 7 дней?", portion.context);
  assert.match(week.answer.links[0].href, /from=2026-12-17&to=2026-12-23/);
  assert.equal(withAssistantModel.mock.callCount(), 0);
});
