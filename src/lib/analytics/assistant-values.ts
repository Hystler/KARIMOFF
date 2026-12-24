import { extractWindows, type Window } from "./assistant-periods";

export type BoundValues = {
  text: string;
  values: Record<string, { value: number; kind: "number" | "percent" | "money"; explicitSign: boolean }>;
  names: Record<string, string>;
  windows: Window[];
  invalid: boolean;
};

function reject(): BoundValues {
  return { text: "", names: {}, values: {}, windows: [], invalid: true };
}

const literal =
  /(?:(?<![\p{L}\d_])([+−-]|минус|плюс) *)?(\d{1,3}(?: \d{3})+|\d+)(?:[.,](\d+))?(?: *((?:тыс(?:яч(?:а|и|у|ей)?)?|млн|миллион(?:а|ов)?|[кk])(?!\p{L})\.?))?(?: *(₽|руб(?:ль|ля|лей)?(?!\p{L})\.?|р(?!\p{L})\.?|%|процент(?:а|ов)?(?!\p{L})))?/giu;

export function bindValues(question: string, today: string): BoundValues {
  if (/(?:value|name|period)_/i.test(question)) return reject();

  const names: BoundValues["names"] = {};
  let nameCount = 0;
  const masked = question.replace(/«([^«»]*)»|"([^"]*)"/g, (_, angled, quoted) => {
    const name = (angled ?? quoted).trim();
    if (!name || nameCount >= 6) return '"';
    const key = "NAME_" + String.fromCharCode(65 + nameCount++);
    names[key] = name;
    return key;
  });
  if (/[«»"]/.test(masked)) return reject();

  // Tomorrow belongs to the forecast and purchasing tools, never to a historical range.
  const periods = extractWindows(masked, today, true);
  if (periods.invalid) return reject();

  const values: BoundValues["values"] = {};
  let count = 0;
  const text = periods.text.replace(literal, (_, sign, whole, fraction = "", scale = "", unit = "") => {
    const shift = !scale ? 0 : /^м/i.test(scale) ? 6 : 3;
    // Shift the decimal point before parsing, so 1.001 thousand is exactly 1001.
    const amount = Number(whole.replaceAll(" ", "") + "." + fraction + "e" + shift);
    const key = "VALUE_" + String.fromCharCode(65 + count++);
    values[key] = {
      value: /^(?:минус|[-−])$/i.test(sign) ? -amount : amount,
      kind: !unit ? "number" : /^(?:%|процент)/i.test(unit) ? "percent" : "money",
      explicitSign: Boolean(sign)
    };
    return key + (scale ? " " + scale : "") + (unit ? (unit === "%" ? "%" : " " + unit) : "");
  });
  if (count > 12 || Object.values(values).some(({ value }) => Math.abs(value) > Number.MAX_SAFE_INTEGER)) {
    return reject();
  }
  return { text, values, names, windows: periods.windows, invalid: false };
}
