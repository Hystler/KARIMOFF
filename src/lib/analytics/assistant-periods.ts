import { addCalendarDays, addCalendarMonths, getAnalyticsRange } from "./periods";

export type Window = { from: string; to: string; months?: number };

export function trailing(today: string, count: number): Window {
  return { from: addCalendarDays(today, -count), to: addCalendarDays(today, -1) };
}

function dayCount(range: Window) {
  return (Date.parse(range.to) - Date.parse(range.from)) / 86400000 + 1;
}

export function validWindow(range: Window, today: string) {
  return (
    [range.from, range.to].every(
      (key) => /^20\d\d-\d\d-\d\d$/.test(key) && key <= today && addCalendarDays(key, 0) === key
    ) &&
    dayCount(range) > 0 &&
    dayCount(range) <= 366 &&
    (range.months === undefined ||
      (Number.isInteger(range.months) &&
        range.months >= 1 &&
        range.months <= 12 &&
        addCalendarMonths(addCalendarDays(range.to, 1), -range.months) === range.from))
  );
}

export function previousWindow(range: Window): Window {
  const fullMonth =
    range.from.endsWith("-01") && addCalendarMonths(range.from, 1) === addCalendarDays(range.to, 1);
  if (range.months || fullMonth) {
    return { from: addCalendarMonths(range.from, -(range.months ?? 1)), to: addCalendarDays(range.from, -1) };
  }
  return trailing(range.from, dayCount(range));
}

const months = [
  "январ",
  "феврал",
  "март",
  "апрел",
  "ма",
  "июн",
  "июл",
  "август",
  "сентябр",
  "октябр",
  "ноябр",
  "декабр"
];
const monthPattern =
  /(?:январ[яье]|феврал[яье]|марта?|марте|апрел[яье]|ма[йяе]|июн[яье]|июл[яье]|август[ае]?|сентябр[яье]|октябр[яье]|ноябр[яье]|декабр[яье])(?: 20\d\d)?/;
function monthStart(name: string, today: string) {
  const month = months.findIndex((stem) => name.startsWith(stem)) + 1;
  const year = name.match(/20\d\d/)?.[0] ?? String(+today.slice(0, 4) - (month > +today.slice(5, 7) ? 1 : 0));
  return year + "-" + String(month).padStart(2, "0") + "-01";
}
function numericDate(text: string) {
  if (!text.includes(".")) return text;
  const [day, month, year] = text.split(".");
  return year + "-" + month.padStart(2, "0") + "-" + day.padStart(2, "0");
}

const counts = new Map<string, number>();
[
  "один одну одна одного одной",
  "два две двух",
  "три трех",
  "четыре четырех",
  "пять пяти",
  "шесть шести",
  "семь семи",
  "восемь восьми",
  "девять девяти",
  "десять десяти",
  "одиннадцать одиннадцати",
  "двенадцать двенадцати"
].forEach((forms, index) => {
  for (const word of forms.split(" ")) counts.set(word, index + 1);
});
const quantity = "(?:\\d+|" + [...counts.keys(), "трёх", "четырёх"].join("|") + ")";
const modifier = /(?:последн|прошл|предыдущ|полн|календарн|заверш[её]нн)[а-яё]+/;
const unit =
  /(?:день|дня|дней|дни|недел[яюиеь]|месяц(?:а|ев|ы|е)?|квартал(?:а|ов|ы|е)?|полгода|полугоди[еяи]|год[ауе]?|лет)/;
const modifiers = "(?:" + modifier.source + " ){0,2}";
const duration = [
  modifiers + quantity + " " + modifiers + unit.source + "(?: " + modifier.source + ")?",
  "(?:с начала|текущ[а-яё]+|эт[а-яё]+|" + modifier.source + ") " + unit.source,
  "за (?:день|неделю|месяц|квартал|полгода|полугодие|год)",
  "полгода"
].join("|");

function relativeWindow(value: string, today: string): Window | null {
  const words = value.replaceAll("ё", "е").split(" ");
  const number = words.find((word) => /^\d+$/.test(word) || counts.has(word));
  const count = number ? (counts.get(number) ?? Number(number)) : 1;
  const current = /текущ|начал|^эт/.test(value);
  const complete = /прошл|предыдущ|полн|календарн|заверш/.test(value);
  if (count < 1 || count > 366) return null;
  if (words.some((word) => ["день", "дня", "дней", "дни"].includes(word))) {
    return current ? { from: today, to: today } : trailing(today, count);
  }
  if (value.includes("недел")) {
    if (count > 52) return null;
    if (!current && !complete) return trailing(today, 7 * count);
    const monday = getAnalyticsRange({
      period: "this_week",
      now: new Date(today + "T12:00:00Z")
    }).fromDateKey;
    return current ? { from: monday, to: today } : trailing(monday, 7 * count);
  }
  let size = 12;
  if (value.includes("месяц")) size = 1;
  else if (value.includes("квартал")) size = 3;
  else if (/полгод|полугод/.test(value)) size = 6;
  const total = size * count;
  if (total > 12) return null;
  const start = addCalendarMonths(today.slice(0, 8) + "01", -((+today.slice(5, 7) - 1) % size));
  if (current) return { from: start, to: today };
  const end = complete ? start : today;
  return { from: addCalendarMonths(end, -total), to: addCalendarDays(end, -1), months: total };
}

// The model sees A/B/C, never invents dates or day counts.
export function extractWindows(raw: string, today: string, planning = false) {
  const windows: Window[] = [];
  let invalid = false;
  const date = /(?:20\d\d-\d\d-\d\d|\d{1,2}\.\d{1,2}\.20\d\d)/;
  const pattern = new RegExp(
    "(?<![а-яёa-z0-9])(?:" +
      "(?:с )?" +
      date.source +
      "(?:\\s*(?:по|до|[-–—])\\s*" +
      date.source +
      ")?" +
      "|(?:с \\d{1,2} по )?\\d{1,2} " +
      monthPattern.source +
      "|" +
      "(?:поза)?вчера|сегодня|(?:за |в |на )?(?:" +
      duration +
      ")|" +
      monthPattern.source +
      ")(?![а-яёa-z0-9])",
    "gi"
  );
  const normalized = raw.replace(/\s+/g, " ");
  if (
    /PERIOD_[ABC]/i.test(normalized) ||
    /(?:следующ|будущ|предстоящ)[а-яё]+ (?:\d+ )?(?:день|дн|недел|месяц|квартал|полгод|полугод|год)/i.test(
      normalized
    ) ||
    /[-−.,]\d+ (?:дн|ден|недел|месяц|квартал|год|лет)/i.test(normalized)
  )
    invalid = true;
  const text = normalized.replace(pattern, (token) => {
    const value = token.toLowerCase();
    // A forward purchasing horizon has no elapsed sales interval.
    if (planning && /^на \d+ (?:день|дня|дней)$/.test(value)) return token;
    const dates = value.match(new RegExp(date.source, "g"));
    const month = value.match(monthPattern)?.[0];
    const digits = value.match(/\d+/g);
    let span: Window;
    if (dates?.length) span = { from: numericDate(dates[0]), to: numericDate(dates.at(-1)!) };
    else if (month) {
      const from = monthStart(month, today);
      if (digits && /^(?:с )?\d/.test(value)) {
        const prefix = from.slice(0, 8);
        const last = value.startsWith("с ") ? digits[1] : digits[0];
        span = { from: prefix + digits[0].padStart(2, "0"), to: prefix + last.padStart(2, "0") };
      } else {
        const end = addCalendarDays(addCalendarMonths(from, 1), -1);
        span = { from, to: end > today ? today : end };
      }
    } else if (value === "сегодня" || value.endsWith("вчера")) {
      const day = addCalendarDays(today, value === "сегодня" ? 0 : value === "вчера" ? -1 : -2);
      span = { from: day, to: day };
    } else {
      const range = relativeWindow(value.replace(/^(?:за|в|на) /, ""), today);
      if (!range) invalid = true;
      span = range ?? trailing(today, 1);
    }
    if (!validWindow(span, today) || windows.length >= 3) invalid = true;
    windows.push(span);
    return "PERIOD_" + String.fromCharCode(64 + windows.length);
  });
  if (
    /PERIOD_[ABC] (?:20\d\d|назад)|20\d\d-\d{1,2}-\d{1,2}/i.test(text) ||
    (!planning && /завтра/i.test(text)) ||
    /(?:позавчера|квартал|(?:за|прошлый|этот) год|(?:в|за|во) (?:понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье)|(?:за|в) 20\d\d|(?:за|последние|последних) \d+ (?:месяц|год|лет)|(?:за|с|по) \d{1,2}\.\d{1,2}|за выходные|за смену|(?:с|по) \d{1,2} (?:PERIOD_|числ))/i.test(
      text
    )
  )
    invalid = true;
  return { text, windows, invalid };
}
