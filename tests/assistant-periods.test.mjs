import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const { extractWindows, previousWindow, validWindow } = loadTypeScript(
  "src/lib/analytics/assistant-periods.ts"
);
const today = "2026-12-24";
function parse(phrase, date = today) {
  const result = extractWindows(phrase, date);
  assert.equal(result.invalid, false, phrase);
  assert.equal(result.text, "PERIOD_A", phrase);
  return result.windows[0];
}

test("разный порядок слов и падежи дают один и тот же период до вчера", () => {
  const result = extractWindows("Ок, а за 3 месяца последних?", today);
  assert.equal(result.text, "Ок, а PERIOD_A?");
  assert.equal(result.invalid, false);
  for (const phrase of [
    "за 3 последних месяца",
    "за последние три месяца",
    "последних трёх месяцев",
    "за 3 месяца",
    "за три месяца последних",
    "за квартал"
  ]) {
    assert.deepEqual(parse(phrase), { from: "2026-09-24", to: "2026-12-23", months: 3 });
  }
  assert.deepEqual(parse("за 28 дней последних"), { from: "2026-11-26", to: "2026-12-23" });
  assert.deepEqual(parse("за 2 последние недели"), parse("за последние две недели"));
  assert.deepEqual(parse("за две недели последних"), { from: "2026-12-10", to: "2026-12-23" });
});

test("прошлые полные периоды начинаются на календарной границе", () => {
  for (const phrase of [
    "прошлые 3 полных месяца",
    "за три прошлых месяца",
    "за последние 3 календарных месяца"
  ]) {
    assert.deepEqual(parse(phrase), { from: "2026-09-01", to: "2026-11-30", months: 3 });
  }
  assert.deepEqual(parse("в прошлом квартале"), { from: "2026-07-01", to: "2026-09-30", months: 3 });
  assert.deepEqual(parse("за прошлый год"), { from: "2025-01-01", to: "2025-12-31", months: 12 });
  assert.deepEqual(parse("за полгода"), { from: "2026-06-24", to: "2026-12-23", months: 6 });
  assert.deepEqual(parse("за год"), { from: "2025-12-24", to: "2026-12-23", months: 12 });
  assert.deepEqual(parse("за прошлую неделю"), { from: "2026-12-14", to: "2026-12-20" });
  assert.deepEqual(parse("с начала квартала"), { from: "2026-10-01", to: today });
  assert.deepEqual(parse("за этот год"), { from: "2026-01-01", to: today });
  assert.deepEqual(parse("в этом месяце"), { from: "2026-12-01", to: today });
});

test("сопоставимый период сохраняет единицы времени при совпадении дат", () => {
  const months = parse("за 3 месяца", "2024-04-16");
  const days = parse("за 91 день", "2024-04-16");
  assert.deepEqual(days, { from: months.from, to: months.to });
  assert.deepEqual(previousWindow(months), { from: "2023-10-16", to: "2024-01-15" });
  assert.deepEqual(previousWindow(days), { from: "2023-10-17", to: "2024-01-15" });
  assert.deepEqual(previousWindow(parse("за прошлый квартал")), { from: "2026-04-01", to: "2026-06-30" });
  assert.deepEqual(parse("за месяц", "2024-03-31"), { from: "2024-02-29", to: "2024-03-30", months: 1 });
  assert.deepEqual(previousWindow(parse("февраль 2024")), { from: "2024-01-01", to: "2024-01-31" });
  assert.equal(validWindow({ ...months, months: 2 }, today), false);
});

test("смешанные диапазоны сохраняют порядок и проверку дат", () => {
  const result = extractWindows("Сравни за год, с 1 по 3 мая и вчера", today);
  assert.equal(result.invalid, false);
  assert.equal(result.text, "Сравни PERIOD_A, PERIOD_B и PERIOD_C");
  assert.deepEqual(result.windows[1], { from: "2026-05-01", to: "2026-05-03" });
  assert.deepEqual(parse("29 февраля 2024"), { from: "2024-02-29", to: "2024-02-29" });
  assert.deepEqual(parse("за 366 дней"), { from: "2025-12-23", to: "2026-12-23" });
  for (const phrase of [
    "за 0 месяцев",
    "за 13 месяцев последних",
    "за два года",
    "за 5 кварталов",
    "за 367 дней",
    "за 53 недели",
    "за -3 месяца",
    "за 1,5 месяца",
    "в следующем месяце",
    "за январь 2027",
    "за 29.02.2026",
    "за 25.12.2026",
    "31 февраля",
    "25 декабря",
    "с 31 по 1 мая",
    "с 2024-01-01 по 2025-01-01",
    "сегодня, вчера, позавчера и за год",
    "PERIOD_A"
  ]) {
    assert.equal(extractWindows(phrase, today).invalid, true, phrase);
  }
});
