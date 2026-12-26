import type { IngredientOption } from "./advisor";

function words(value: string) {
  return (
    value
      .toLowerCase()
      .replaceAll("ё", "е")
      .match(/[а-яa-z0-9]+/g) ?? []
  );
}

function key(word: string) {
  if (!/^[а-я]+$/.test(word)) return word;
  const stem = word.replace(
    /(?<=[а-я]{3})(?:ого|ь?его|ому|ь?ему|ыми|ими|ая|яя|ое|ее|ый|ий|ой|ые|ие|ую|юю|ых|их|ым|им|ом|ем|ами|ями|ов|ев|ах|ях|а|я|ы|и|у|ю|е|о|ь)$/,
    ""
  );
  return stem.replace(/(?<=[а-я]{3})ец$/, "ц");
}

// One insertion, deletion, substitution or adjacent swap, only in longer words.
function typo(a: string, b: string) {
  if (Math.max(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 1 || !/^[а-я]+$/.test(a + b))
    return false;
  if (a.length < b.length) return typo(b, a);
  let i = 0;
  while (i < b.length && a[i] === b[i]) i++;
  if (a.length > b.length) return a.slice(i + 1) === b.slice(i);
  return (
    (a.length >= 7 && a.slice(i + 1) === b.slice(i + 1)) ||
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

  // Keep every candidate for clarification. A typo may repair one missing
  // term, but must never override a term already present in the catalogue.
  const vocabulary = new Set(catalog.flatMap(({ keys }) => keys));
  const wanted = query.map(key);
  const missing = wanted.findIndex((k) => !vocabulary.has(k));
  return catalog
    .filter(({ keys, tokens }) =>
      wanted.every((k, i) =>
        i === missing ? tokens.some((token) => typo(query[i], token)) : keys.includes(k)
      )
    )
    .map(({ item }) => item);
}
