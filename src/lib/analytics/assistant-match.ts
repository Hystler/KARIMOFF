import type { IngredientOption } from "./advisor";

function words(value: string) {
  return (
    value
      .toLowerCase()
      .replaceAll("ё", "е")
      .match(/[а-яa-z0-9]+/g) ?? []
  );
}

// Only collapse known changes of root and culinary synonyms. A shared
// prefix alone would conflate сыр, сырный соус and сырьё.
const aliases = [
  ["курица", /^(куриц|курин|курятин|курочк|кур)$/],
  ["корица", /^кориц$/],
  ["говядина", /^(говядин|говяж|говяжь)$/],
  ["свинина", /^(свинин|свин)$/],
  ["индейка", /^(индейк|индюш|индюшатин)$/],
  ["утка", /^(утк|утин)$/],
  ["картофель", /^(картофел|картошк)$/],
  ["помидор", /^(помидор|томат)$/],
  ["огурец", /^(огурец|огурц)$/],
  ["масло", /^(масл|масел)$/],
  ["бедро", /^(бедр|бедер)$/],
  ["яйцо", /^(яйц|яиц)$/]
] as const;

function key(word: string) {
  if (!/^[а-я]+$/.test(word)) return word;
  const stem = word.replace(
    /(?<=[а-я]{3})(?:ого|его|ому|ему|ыми|ими|ая|яя|ое|ее|ый|ий|ой|ые|ие|ую|юю|ых|их|ым|им|ом|ем|ами|ями|ов|ев|ах|ях|а|я|ы|и|у|ю|е|о|ь)$/,
    ""
  );
  return aliases.find(([, pattern]) => pattern.test(stem))?.[0] ?? stem;
}

const animals = new Set(["курица", "говядина", "свинина", "индейка", "утка", "баранин", "телятин"]);
const cuts = new Set([
  "фил",
  "грудк",
  "бедро",
  "голен",
  "крыл",
  "окорочок",
  "окорочк",
  "тушк",
  "фарш",
  "вырезк",
  "лопатк",
  "шея"
]);

// One insertion, deletion, substitution or adjacent swap, only in longer words.
function typo(a: string, b: string) {
  if (Math.max(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 1 || !/^[а-я]+$/.test(a + b))
    return false;
  if (a.length < b.length) return typo(b, a);
  let i = 0;
  while (i < b.length && a[i] === b[i]) i++;
  if (a.length > b.length) return a.slice(i + 1) === b.slice(i);
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  );
}

export function matchIngredients(phrase: string, ingredients: IngredientOption[]): IngredientOption[] {
  const query = words(phrase);
  if (!query.length) return [];
  const catalog = ingredients.map((item) => {
    const tokens = words(item.name);
    return { item, tokens, keys: tokens.map(key) };
  });
  if (query.length > 1) {
    const name = query.join(" ");
    const exact = catalog.filter(({ tokens }) => tokens.join(" ") === name);
    if (exact.length) return exact.map(({ item }) => item);
  }

  const vocabulary = new Set(catalog.flatMap(({ keys }) => keys));
  const wanted = query.map((word) => {
    const k = key(word);
    if (vocabulary.has(k) || aliases.some(([name]) => name === k)) return k;
    const suggestions = aliases.filter(([name]) => vocabulary.has(name) && typo(word, name));
    return suggestions.length === 1 ? suggestions[0][0] : k;
  });
  // In "мясо курицы" the animal identifies the meat. Preserve any cut specified.
  if (wanted.includes("мяс") && wanted.some((k) => animals.has(k))) {
    return matchIngredients(query.filter((_, i) => wanted[i] !== "мяс").join(" "), ingredients);
  }
  const matches = catalog.filter(({ keys, tokens }) => {
    // "Курица" can mean a chicken cut, but the adjective in "яйцо куриное"
    // only describes the egg. Explicit requests like "куриное яйцо" still work.
    const [first] = wanted;
    if (wanted.length === 1 && (animals.has(first) || first === "мяс")) {
      if (first === "мяс" && (keys.includes("мяс") || keys.includes("фарш"))) return true;
      const cut = keys.some((k) => cuts.has(k) || k === "мяс");
      return keys.some(
        (k, i) =>
          (first === "мяс" ? animals.has(k) : k === first) && (cut || !/(ый|ий|ой|ая|ое|ые)$/.test(tokens[i]))
      );
    }
    return wanted.every((k) => keys.includes(k));
  });
  if (matches.length) return matches.map(({ item }) => item);

  const unknown = wanted.filter((k) => !vocabulary.has(k) && !aliases.some(([name]) => name === k));
  if (unknown.length !== 1) return [];
  const misspelled = query[wanted.indexOf(unknown[0])];
  return catalog
    .filter(({ tokens, keys }) =>
      wanted.every(
        (k) => keys.includes(k) || (k === unknown[0] && tokens.some((token) => typo(misspelled, token)))
      )
    )
    .map(({ item }) => item);
}
