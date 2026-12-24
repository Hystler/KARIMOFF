import { addCalendarDays, addCalendarMonths, getAnalyticsRange } from "./periods";

export type Window = { from: string; to: string };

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
    dayCount(range) <= 366
  );
}

export function previousWindow(range: Window): Window {
  if (range.from.endsWith("-01") && addCalendarMonths(range.from, 1) === addCalendarDays(range.to, 1)) {
    return { from: addCalendarMonths(range.from, -1), to: addCalendarDays(range.from, -1) };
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
  return text.includes(".") ? text.split(".").reverse().join("-") : text;
}

// The model sees A/B/C, never invents dates or day counts.
export function extractWindows(raw: string, today: string) {
  const windows: Window[] = [];
  let invalid = false;
  const date = /(?:20\d\d-\d\d-\d\d|\d\d\.\d\d\.20\d\d)/;
  const pattern = new RegExp(
    "(?<![а-яёa-z0-9])(?:" +
      "(?:с )?" +
      date.source +
      "(?:\\s*(?:по|до|[-–—])\\s*" +
      date.source +
      ")?" +
      "|с \\d{1,2} по \\d{1,2} " +
      monthPattern.source +
      "|(?:поза)?вчера|сегодня|(?:за |на |в )?(?:прошл|предыдущ|текущ|эт)[а-я]+ (?:недел[яюеи]|месяц[ае]?)" +
      "|(?:с начала (?:месяца|недели))|(?:за |последние |последних )(?:последние |последних )?\\d+ (?:полных )?(?:день|дней|дня|недел[ьи]|недель|неделю)" +
      "|(?:за (?:последнюю )?неделю|за (?:последний )?месяц)|" +
      monthPattern.source +
      ")(?![а-яёa-z0-9])",
    "gi"
  );
  if (/PERIOD_[ABC]/i.test(raw)) invalid = true;
  const text = raw.replace(pattern, (token) => {
    const value = token.toLowerCase();
    const dates = value.match(new RegExp(date.source, "g"));
    const month = value.match(monthPattern)?.[0];
    const digits = value.match(/\d+/g);
    let span: Window;
    if (dates?.length) span = { from: numericDate(dates[0]), to: numericDate(dates.at(-1)!) };
    else if (month) {
      const from = monthStart(month, today);
      if (value.startsWith("с ") && digits && digits.length >= 2) {
        const prefix = from.slice(0, 8);
        span = { from: prefix + digits[0].padStart(2, "0"), to: prefix + digits[1].padStart(2, "0") };
      } else {
        const end = addCalendarDays(addCalendarMonths(from, 1), -1);
        span = { from, to: end > today ? today : end };
      }
    } else if (value === "сегодня" || value.endsWith("вчера")) {
      const day = addCalendarDays(today, value === "сегодня" ? 0 : value === "вчера" ? -1 : -2);
      span = { from: day, to: day };
    } else if (digits) {
      const days = +digits[0] * (value.includes("недел") ? 7 : 1);
      if (days < 1 || days > 366) invalid = true;
      span = trailing(today, invalid ? 1 : days);
    } else if (/прошл|предыдущ|текущ|эт[оуи]|начала/.test(value)) {
      const last = /прошл|предыдущ/.test(value);
      const period = value.includes("недел")
        ? last
          ? "last_week"
          : "this_week"
        : last
          ? "last_month"
          : "this_month";
      const range = getAnalyticsRange({ period, now: new Date(today + "T12:00:00Z") });
      span = { from: range.fromDateKey, to: addCalendarDays(range.toDateKeyExclusive, -1) };
    } else span = trailing(today, value.includes("месяц") ? 30 : 7);
    if (!validWindow(span, today) || windows.length >= 3) invalid = true;
    windows.push(span);
    return "PERIOD_" + String.fromCharCode(64 + windows.length);
  });
  if (
    /(?:позавчера|завтра|квартал|(?:за|прошлый|этот) год|(?:в|за|во) (?:понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье)|(?:за|в) 20\d\d|(?:за|последние|последних) \d+ (?:месяц|год|лет)|(?:за|с|по) \d{1,2}\.\d{1,2}|за выходные|за смену|(?:с|по) \d{1,2} (?:PERIOD_|числ))/i.test(
      text
    )
  )
    invalid = true;
  return { text, windows, invalid };
}
