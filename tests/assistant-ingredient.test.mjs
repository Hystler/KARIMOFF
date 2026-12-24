import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const owner = { role: "owner", locationIds: null, cacheKey: "owner:all" };
const admin = { ...owner, role: "admin" };
const manager = { ...owner, role: "manager", locationIds: ["location"] };
const selected = {
  ingredientName: "Сыр",
  ingredientPrice: 0.5,
  ingredientUnit: "g",
  productId: "dish",
  productName: "Блюдо",
  componentId: "cheese",
  componentUnit: "g",
  recipeUnit: "g",
  quantity: 90,
  price: 0.5,
  waste: 10
};
const otherComponent = {
  ...selected,
  componentId: "flour",
  quantity: 100,
  waste: 0
};

const dependencies = {
  "server-only": {},
  "@/lib/format": loadTypeScript("src/lib/format.ts")
};
const ingredients = loadTypeScript("src/lib/ingredients.ts", {
  ...dependencies,
  "@/lib/database/errors": {},
  "@/lib/database/server": {}
});

function setup(rows) {
  const queries = [];
  const { ingredientScenario } = loadTypeScript("src/lib/analytics/assistant-ingredient.ts", {
    ...dependencies,
    "@/lib/ingredients": ingredients,
    "@/lib/postgres/server": {
      getPostgresSql: () => (sql, id) => {
        queries.push({ sql, id });
        return Promise.resolve(rows);
      }
    }
  });
  return { ingredientScenario, queries };
}

test("prices one unchanged portion using full recipe cost and applies decimal change only to the ingredient, including waste", async () => {
  const { ingredientScenario, queries } = setup([selected, otherComponent]);
  const answer = await ingredientScenario(admin, "cheese", 12.5);
  assert.deepEqual(answer.rows, [{ label: "Блюдо", value: "100 ₽ → 106,25 ₽ (+6,25 ₽, +6,25%)" }]);
  assert.match(answer.body, /\+12,5%.*Количеств.*отходы.*остальные закупочные цены остаются прежними/);
  assert.deepEqual(
    answer.links.map((link) => link.href),
    ["/admin/ingredients/prices", "/admin/products"]
  );
  assert.equal(queries.length, 1);
  assert.equal(queries[0].id, "cheese");
});

test("handles a price decrease, zero, range bounds, and repeated ingredient lines", async () => {
  const { ingredientScenario } = setup([selected, { ...selected, quantity: 45 }, otherComponent]);
  const down = await ingredientScenario(owner, "cheese", -90);
  assert.equal(down.rows[0].value, "125 ₽ → 57,5 ₽ (−67,5 ₽, −54%)");
  const flat = await ingredientScenario(owner, "cheese", 0);
  assert.equal(flat.rows[0].value, "125 ₽ → 125 ₽ (0 ₽, 0%)");
  const up = await ingredientScenario(owner, "cheese", 500);
  assert.equal(up.rows[0].value, "125 ₽ → 500 ₽ (+375 ₽, +300%)");
});

test("skips a whole dish when any nonzero line is missing, mispriced or invalid", async () => {
  const problems = [
    { componentId: null, componentUnit: null, price: null, waste: null },
    { price: 0 },
    { price: Infinity },
    { recipeUnit: "ml" },
    { recipeUnit: "unknown", componentUnit: "unknown" },
    { waste: 100 },
    { quantity: null },
    { quantity: -1 }
  ];
  const invalid = problems.flatMap((values, index) => {
    const product = { productId: `bad-${index}`, productName: `Неполная карта ${index}` };
    return [
      { ...selected, ...product },
      { ...otherComponent, ...product, ...values }
    ];
  });
  const { ingredientScenario } = setup([selected, ...invalid]);
  const answer = await ingredientScenario(owner, "cheese", 20);
  assert.deepEqual(answer.rows, [{ label: "Блюдо", value: "50 ₽ → 60 ₽ (+10 ₽, +20%)" }]);
  assert.match(answer.note, /без расчёта — 8/);
});

test("returns guidance for an unknown ingredient, missing price, no recipe, or no complete recipe", async () => {
  for (const [rows, title] of [
    [[], /не найден/],
    [[{ ...selected, ingredientPrice: null }], /Не хватает данных по ингредиенту/],
    [[{ ...selected, productId: null }], /не входит в базовые техкарты/],
    [[selected, { ...otherComponent, price: NaN }], /не хватает данных/]
  ]) {
    const { ingredientScenario } = setup(rows);
    const answer = await ingredientScenario(owner, "cheese", 10);
    assert.match(answer.title, title);
    assert.equal(answer.rows, undefined);
  }
});

test("validates permissions and percentage before querying network data", async () => {
  const { ingredientScenario, queries } = setup([]);
  for (const scope of [manager, { ...manager, locationIds: null }, { ...admin, locationIds: [] }]) {
    assert.match((await ingredientScenario(scope, "cheese", 10)).title, /доступ ко всей сети/);
  }
  for (const value of [-90.1, 500.1, NaN, Infinity]) {
    assert.match((await ingredientScenario(owner, "cheese", value)).title, /Уточните изменение цены/);
  }
  assert.deepEqual(queries, []);
});
