import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { z } from "zod";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const fixture = (name) => JSON.parse(readFileSync(`data/demo/${name}.json`, "utf8"));
const ingredients = fixture("ingredients");
const pantry = new Map(ingredients.map(item => [item.code, item]));
const dishes = fixture("dishes");
const sources = fixture("sources");
const { ingredientPriceSchema, productIngredientFormSchema } = loadTypeScript("src/lib/ingredient-schema.ts", { zod: { z } });
const { calculateRecipeNutrition, getCustomizedNutrition } = loadTypeScript("src/lib/product-nutrition.ts");
const { getServingLabel } = loadTypeScript("src/lib/product-serving.ts");
const { normalizeProductCategory, isPublicMenuCategory } = loadTypeScript("src/lib/product-categories.ts");

function line(code, quantity) {
  const item = pantry.get(code);
  const [calories_kcal, proteins_g, fats_g, carbohydrates_g] = item.kbju;
  return {
    ingredient_id: item.id, name: item.name, unit: item.unit, quantity, sort_order: 0,
    nutrition_basis_quantity: item.basis, calories_kcal, proteins_g, fats_g, carbohydrates_g
  };
}

const composition = recipe => Object.entries(recipe).map(([code, quantity]) => line(code, quantity));
const cost = recipe => Object.entries(recipe).reduce((sum, [code, quantity]) => {
  const { pack, rub, loss } = pantry.get(code);
  return sum + (rub / pack) * quantity / (1 - loss / 100);
}, 0);

test("pantry has usable packages, editable IDs, source provenance and matching nutrition units", () => {
  assert.equal(ingredients.length, 104);
  assert.equal(pantry.size, ingredients.length);
  assert.equal(new Set(ingredients.map(item => item.id)).size, ingredients.length);
  const used = new Set([...dishes.flatMap(dish => Object.keys(dish.recipe)), "mayo", "yogurt", "clove", "herbs"]);
  for (const item of ingredients) {
    assert.ok(used.has(item.code), item.code);
    assert.ok(item.grams > 0 && item.pack > 0 && item.rub > 0, item.name);
    assert.ok(ingredientPriceSchema.safeParse({
      id: item.id, package_size: item.pack, package_price: item.rub, waste_percent: item.loss
    }).success, item.name);
    assert.equal(item.basis, item.unit === "pcs" ? 1 : 100);
    assert.equal(item.kbju.length, 4);
    assert.ok(item.kbju.every(n => Number.isFinite(n) && n >= 0));
    if (item.code === "garlic") continue;
    const source = /^([FA])\d+$/.exec(item.source)?.[1] ?? item.source;
    assert.match(sources.prices[source].url, /^https:\/\//);
    if (source === "F") assert.ok(Number.isInteger(item.page) && item.page > 0);
    if (typeof item.food === "number") assert.ok(Number.isInteger(item.food) && item.food > 0);
    else assert.match(sources.nutrition[item.food].url, /^https:\/\//);
  }
});

test("menu, photos, serving sizes, recipes and optional extras work together", () => {
  assert.equal(dishes.length, 72);
  assert.equal(new Set(dishes.map(dish => dish.sku)).size, dishes.length);
  const groups = new Set(dishes.map(dish => normalizeProductCategory(dish.category)));
  assert.equal(groups.size, 15);
  assert.equal(groups.has("other"), false);
  assert.equal(isPublicMenuCategory("Напитки"), false);
  const photos = new Set();
  const extras = new Set();
  let bindings = 0;
  for (const dish of dishes) {
    assert.ok(isPublicMenuCategory(dish.category, true));
    assert.ok(getServingLabel(dish), dish.name);
    assert.ok(dish.description && dish.price > 0);
    const photo = readFileSync(`public/assets/products/bistro/${dish.sku}.webp`);
    assert.equal(photo.toString("ascii", 8, 12), "WEBP");
    photos.add(createHash("sha256").update(photo).digest("hex"));
    assert.ok(cost(dish.recipe) > 0 && cost(dish.recipe) < dish.price, dish.name);
    assert.ok(calculateRecipeNutrition(composition(dish.recipe)).complete, dish.name);
    assert.equal(dish.extras.length, new Set(dish.extras).size);
    for (const code of dish.extras) {
      const item = pantry.get(code);
      assert.ok(item.extra[0] > 0 && item.extra[1] > 0);
      assert.ok(productIngredientFormSchema.safeParse({
        product_id: ingredients[0].id, ingredient_id: item.id, unit: item.unit, quantity: dish.recipe[code] ?? 0,
        is_extra_available: true, extra_quantity: item.extra[0], extra_price: item.extra[1]
      }).success, dish.name);
      extras.add(code);
      bindings++;
    }
  }
  assert.equal(photos.size, dishes.length);
  assert.equal(extras.size, 36);
  assert.equal(bindings, 171);
});

test("zero base quantity needs a real optional portion and must not affect the default recipe", () => {
  const soy = pantry.get("soy");
  const row = { product_id: ingredients[0].id, ingredient_id: soy.id, unit: soy.unit, quantity: 0 };
  assert.equal(productIngredientFormSchema.safeParse(row).success, false);
  assert.equal(productIngredientFormSchema.safeParse({ ...row, is_extra_available: true, extra_quantity: 0 }).success, false);
  const roll = dishes.find(dish => dish.name === "Филадельфия");
  const product = { ...roll, modifier_options: [{ ingredient_id: soy.id, unit: soy.unit, extra_quantity: soy.extra[0] }] };
  const calories = quantity => Math.round(getCustomizedNutrition(product, composition(roll.recipe), [line("soy", 0)], {
    removed: [], extras: [{ ingredient_id: soy.id, quantity }], modifierOptionIds: []
  }).items[0].value);
  assert.equal(calories(0), 510);
  assert.equal(calories(1), 522);
  assert.equal(roll.price + soy.extra[1], 668);
});

test("yield of the kitchen sauce and trim on a salad feed the same food cost as the admin catalog", () => {
  const batch = { mayo: 820, yogurt: 365, clove: 45, herbs: 25 };
  const sauce = pantry.get("garlic");
  assert.equal(sauce.pack, 1200);
  assert.equal(cost(batch).toFixed(2), sauce.rub.toFixed(2));
  const batchNutrition = calculateRecipeNutrition(composition(batch)).items;
  batchNutrition.forEach((item, i) => assert.ok(Math.abs(item.value / 12 - sauce.kbju[i]) < 0.0001));
  const salad = dishes.find(dish => dish.name === "Цезарь с курицей");
  assert.equal(cost(salad.recipe).toFixed(2), "152.86");
  assert.equal((100 * cost(salad.recipe) / salad.price).toFixed(1), "30.6");
});

test("public and cashier search can match several words across recipe ingredients without including optional extras", () => {
  const { menuSearch } = loadTypeScript("src/lib/menu-search.ts");
  const find = text => {
    const matches = menuSearch(text);
    return dishes.filter(dish => matches(dish, composition(dish.recipe)));
  };
  assert.equal(find("  НОРИ  ").length, 6);
  assert.ok(find("фарш чеддер").some(dish => dish.sku === 2));
  assert.equal(find("ролл картофель").length, 0);
  assert.ok(!find("соус соевый").some(dish => dish.name === "Филадельфия"));
});
