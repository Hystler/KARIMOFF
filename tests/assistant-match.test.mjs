import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const { matchIngredients } = loadTypeScript("src/lib/analytics/assistant-match.ts");
const catalog = (...names) => names.map((name, id) => ({ name, id: String(id) }));

test("uses the catalogue wording and leaves semantic inference to the model", () => {
  const items = catalog("Куриное филе", "Яйцо куриное С1", "Филе лосося");
  assert.deepEqual(matchIngredients("курицы", items), []);
  const expanded = [...items, { id: "new", name: "Курица" }];
  assert.deepEqual(matchIngredients("курицы", expanded), [expanded[3]]);
  assert.deepEqual(matchIngredients("куриного", items), items.slice(0, 2));
  assert.deepEqual(matchIngredients("куриного филе", items), [items[0]]);
  assert.deepEqual(matchIngredients("куриное яйцо", items), [items[1]]);
  assert.deepEqual(matchIngredients("курица", catalog("Корица")), []);
  assert.deepEqual(matchIngredients("корица", catalog("Курица")), []);
});

test("preserves duplicate records and prefers an exact multiword name", () => {
  const items = catalog("Кофе зёрна", "Кофе зерна", "Кофе зерна арабика");
  assert.deepEqual(matchIngredients("КОФЕ, зерна", items), items.slice(0, 2));
  assert.deepEqual(matchIngredients("кофе", items), items);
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

test("matches plurals and small spelling mistakes using only catalogue words", () => {
  const items = catalog(
    "Картофель фри",
    "Картофель по-деревенски",
    "Огурец свежий",
    "Огурец маринованный",
    "Помидор"
  );
  assert.deepEqual(matchIngredients("картофеля", items), items.slice(0, 2));
  assert.deepEqual(matchIngredients("картофеля фри", items), [items[0]]);
  assert.deepEqual(matchIngredients("огурцы", items), items.slice(2, 4));
  assert.deepEqual(matchIngredients("свежих огурцов", items), [items[2]]);
  for (const phrase of ["помидоры", "помидро", "памидор"]) {
    assert.deepEqual(matchIngredients(phrase, items), [items[4]], phrase);
  }
});

test("requires each modifier and avoids guessing from short prefixes", () => {
  const items = catalog("Фарш говяжий", "Куриная грудка", "Яйцо куриное", "Лук", "Сыр");
  assert.deepEqual(matchIngredients("мяса", items), []);
  assert.deepEqual(matchIngredients("говяжьего фарша", items), [items[0]]);
  for (const phrase of ["свиной фарш", "грудка утки", "красный лук", "лу", "сир", "", "?!"]) {
    assert.deepEqual(matchIngredients(phrase, items), [], phrase);
  }
});

test("returns all plausible corrections and respects known modifiers", () => {
  const items = catalog("Паприка копчёная", "Паприка сладкая", "Паприкаш", "Паприка");
  assert.deepEqual(matchIngredients("паприкас", items), items);
  assert.deepEqual(matchIngredients("паприкас сладкая", items), [items[1]]);
  assert.deepEqual(matchIngredients("паприкас сладкаа", items), []);
  assert.deepEqual(matchIngredients("паприкаш сладкая", items), []);
});
