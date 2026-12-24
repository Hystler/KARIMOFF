import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const { matchIngredients } = loadTypeScript("src/lib/analytics/assistant-match.ts");
const catalog = (...names) => names.map((name, id) => ({ name, id: String(id) }));

test("matches chicken as meat and respects the requested cut and species", () => {
  const items = catalog("Куриное филе", "Яйцо куриное С1", "Филе лосося", "Котлета куриная");
  for (const phrase of [
    "курица",
    "курицы",
    "мясо курицы",
    "куриного мяса",
    "курятину",
    "курицу",
    "куриного филе",
    "филе курицы",
    "курциа"
  ]) {
    assert.deepEqual(matchIngredients(phrase, items), [items[0]], phrase);
  }
  const thigh = { name: "Бедро куриное", id: "thigh" };
  const expanded = [...items, thigh];
  assert.deepEqual(matchIngredients("курица", expanded), [items[0], thigh]);
  assert.deepEqual(matchIngredients("бедра", expanded), [thigh]);
  assert.deepEqual(matchIngredients("куриное яйцо", expanded), [items[1]]);
  assert.deepEqual(matchIngredients("грудка утки", expanded), []);
  assert.deepEqual(matchIngredients("курица", items.slice(1)), []);
  assert.deepEqual(matchIngredients("курица", catalog("Корица")), []);
  assert.deepEqual(matchIngredients("корица", catalog("Курица")), []);
});

test("keeps meaningful alternatives and accepts a qualifying follow-up", () => {
  const items = catalog(
    "Сыр",
    "Сливочный сыр",
    "Соус сырный",
    "Лук красный",
    "Лук жареный",
    "Масло оливковое",
    "Масло для фритюра",
    "Масло сливочное 82,5%",
    "Сливки 20%"
  );
  assert.deepEqual(matchIngredients("сыра", items), items.slice(0, 2));
  assert.deepEqual(matchIngredients("лук", items), items.slice(3, 5));
  assert.deepEqual(matchIngredients("масла", items), items.slice(5, 8));
  assert.deepEqual(matchIngredients("оливковое", items), [items[5]]);
  assert.deepEqual(matchIngredients("сливочного масла", items), [items[7]]);
  assert.deepEqual(matchIngredients("сливки 30%", items), []);
});

test("matches vegetable names, plurals, synonyms and small spelling mistakes", () => {
  const items = catalog(
    "Картофель фри",
    "Картофель по-деревенски",
    "Огурец свежий",
    "Огурец маринованный",
    "Помидор"
  );
  assert.deepEqual(matchIngredients("картошку", items), items.slice(0, 2));
  assert.deepEqual(matchIngredients("картошки фри", items), [items[0]]);
  assert.deepEqual(matchIngredients("огурцы", items), items.slice(2, 4));
  assert.deepEqual(matchIngredients("свежих огурцов", items), [items[2]]);
  for (const phrase of ["помидоры", "томаты", "помидро", "памидор"]) {
    assert.deepEqual(matchIngredients(phrase, items), [items[4]], phrase);
  }
});

test("requires each modifier and avoids guessing from short prefixes", () => {
  const items = catalog("Фарш говяжий", "Куриная грудка", "Яйцо куриное", "Лук", "Сыр");
  assert.deepEqual(matchIngredients("мяса", items), items.slice(0, 2));
  assert.deepEqual(matchIngredients("говяжьего фарша", items), [items[0]]);
  for (const phrase of ["свиной фарш", "грудка утки", "красный лук", "лу", "сир", "", "?!"]) {
    assert.deepEqual(matchIngredients(phrase, items), [], phrase);
  }
});
