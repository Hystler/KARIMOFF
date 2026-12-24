import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const { bindValues } = loadTypeScript("src/lib/analytics/assistant-values.ts");
const bind = (text) => bindValues(text, "2026-12-24");

test("названия скрываются раньше периодов и чисел", () => {
  const result = bind('топ-3 «Май 2025» и "Вчера 50%" за 7 дней с 01.11.2026 по 03.11.2026');
  assert.equal(result.invalid, false);
  assert.equal(result.text, "топ-VALUE_A NAME_A и NAME_B PERIOD_A PERIOD_B");
  assert.deepEqual(result.names, { NAME_A: "Май 2025", NAME_B: "Вчера 50%" });
  assert.deepEqual(result.windows, [
    { from: "2026-12-17", to: "2026-12-23" },
    { from: "2026-11-01", to: "2026-11-03" }
  ]);
  assert.deepEqual(result.values, { VALUE_A: { value: 3, kind: "number", explicitSign: false } });
});

test("единицы видны планировщику, знаки и масштаб учитываются локально", () => {
  const result = bind("от 90,5 тыс рублей до 1.001 млн ₽, +2,5%, −12 процентов и -3 500,50 руб.");
  assert.equal(result.invalid, false);
  assert.equal(
    result.text,
    "от VALUE_A тыс рублей до VALUE_B млн ₽, VALUE_C%, VALUE_D процентов и VALUE_E руб."
  );
  assert.deepEqual(result.values, {
    VALUE_A: { value: 90500, kind: "money", explicitSign: false },
    VALUE_B: { value: 1001000, kind: "money", explicitSign: false },
    VALUE_C: { value: 2.5, kind: "percent", explicitSign: true },
    VALUE_D: { value: -12, kind: "percent", explicitSign: true },
    VALUE_E: { value: -3500.5, kind: "money", explicitSign: true }
  });
});

test("сокращения масштаба, пробелы и слова со знаком", () => {
  const result = bind("90к, 1,001 тысячи, 2 миллиона, минус 1 250, плюс 0,5 кг");
  assert.equal(result.invalid, false);
  assert.deepEqual(
    Object.values(result.values).map(({ value }) => value),
    [90000, 1001, 2000000, -1250, 0.5]
  );
  assert.match(result.text, /VALUE_E кг$/);
});

test("отказ при поддельных маркерах, ошибках периода и превышении лимитов", () => {
  const numbers = Array.from({ length: 12 }, (_, i) => i + 1).join(", ");
  const names = Array.from({ length: 6 }, (_, i) => "«Блюдо " + i + "»").join(", ");
  const periods = "вчера, сегодня, май";
  const valid = bind([numbers, names, periods].join(", "));
  assert.equal(valid.invalid, false);
  assert.equal(valid.values.VALUE_L.value, 12);
  assert.equal(valid.names.NAME_F, "Блюдо 5");
  assert.equal(valid.windows.length, 3);
  for (const phrase of [
    "VALUE_A",
    "name_z",
    "«PERIOD_A»",
    "period_d",
    "«без конца",
    '""',
    "за 400 дней",
    numbers + ", 13",
    names + ", «другое»",
    periods + ", июнь",
    "9".repeat(400)
  ]) {
    const result = bind(phrase);
    assert.equal(result.invalid, true, phrase);
    assert.equal(result.text, "");
  }
});
