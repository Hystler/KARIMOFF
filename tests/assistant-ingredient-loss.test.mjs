import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const owner = { role: "owner", locationIds: null };
const dependencies = {
  "server-only": {},
  "@/lib/format": loadTypeScript("src/lib/format.ts")
};
const ingredients = loadTypeScript("src/lib/ingredients.ts", {
  ...dependencies,
  "@/lib/database/errors": {},
  "@/lib/database/server": {}
});

function dish(name, menuPrice) {
  const shared = {
    ingredientName: "Говяжий фарш",
    ingredientPrice: 0.5,
    ingredientUnit: "g",
    productId: name,
    productName: name,
    menuPrice,
    componentUnit: "g",
    recipeUnit: "g",
    price: 0.5
  };
  return [
    { ...shared, componentId: "beef", quantity: 90, waste: 10 },
    { ...shared, componentId: "bread", quantity: 100, waste: 0 }
  ];
}

async function calculate(rows, percent = 10) {
  const { ingredientScenario } = loadTypeScript("src/lib/analytics/assistant-ingredient.ts", {
    ...dependencies,
    "@/lib/ingredients": ingredients,
    "@/lib/postgres/server": { getPostgresSql: () => () => rows }
  });
  return ingredientScenario(owner, "beef", percent, "loss");
}

test("compares menu price to the entire portion and distinguishes new and existing losses", async () => {
  const answer = await calculate([
    ...dish("Бургер", 102),
    ...dish("Котлета", 99),
    ...dish("Бифштекс", 100),
    ...dish("Пельмени", 105),
    ...dish("Суп", 130)
  ]);
  assert.match(answer.title, /в минусе после изменения цены — 3/);
  assert.match(answer.body, /Впервые уйдут в минус — 2.*уже были в минусе — 1/);
  assert.deepEqual(answer.rows, [
    { label: "Котлета · уже в минусе", value: "−1 ₽ → −6 ₽" },
    { label: "Бифштекс · уйдёт в минус", value: "0 ₽ → −5 ₽" },
    { label: "Бургер · уйдёт в минус", value: "+2 ₽ → −3 ₽" }
  ]);
  assert.match(answer.body, /Говяжий фарш.*\+10%.*в ноль — 1.*Валовая прибыль/);
  assert.match(answer.note, /отходов.*прямо в базовой техкарте/);
  assert.deepEqual(
    answer.links.map((link) => link.href),
    ["/admin/products", "/admin/ingredients/prices"]
  );
});

test("shows the three closest results when no dish loses money, including exact break-even", async () => {
  const answer = await calculate([
    ...dish("Суп", 120),
    ...dish("Бургер", 105),
    ...dish("Котлета", 105.001),
    ...dish("Пельмени", 106)
  ]);
  assert.match(answer.title, /убыточных нет/);
  assert.deepEqual(
    answer.rows.map((row) => row.value),
    ["+5 ₽ → 0 ₽", "+5 ₽ → прибыль < 0,01 ₽", "+6 ₽ → +1 ₽"]
  );
});

test("distinguishes sub-kopeck losses from arithmetic noise", async () => {
  const rows = dish("Суп", 0.3);
  rows[0] = { ...rows[0], quantity: 1, price: 0.1, waste: 0, ingredientPrice: 0.1 };
  rows[1] = { ...rows[1], quantity: 1, price: 0.2 };
  const answer = await calculate(rows, 1);
  assert.equal(answer.rows[0].value, "0 ₽ → убыток < 0,01 ₽");
  assert.match(answer.body, /уйдут в минус — 1/);
});

test("skips invalid prices and incomplete recipes without assuming they are profitable", async () => {
  const incomplete = dish("Суп", 130);
  incomplete[1].price = null;
  const invalid = [...incomplete, ...dish("Бургер", null), ...dish("Котлета", -1)];
  const partial = await calculate([...invalid, ...dish("Пельмени", 110)]);
  assert.match(partial.note, /Без расчёта — 3 из 4/);
  assert.equal(partial.rows.length, 1);
  const missing = await calculate(invalid);
  assert.match(missing.title, /не хватает данных/);
  assert.equal(missing.rows, undefined);
});
