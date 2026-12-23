const categories = [
  ["breakfast", "Завтраки", /завтрак|breakfast/],
  ["salads", "Салаты", /салат|salad/],
  ["soups", "Супы", /суп|soup/],
  ["pasta", "Паста", /паст[аы]|pasta/],
  ["mains", "Горячее", /горяч(ее|ие блюда)|основные блюда|mains?/],
  ["rolls", "Роллы", /ролл|суши|sushi|rolls?/],
  ["bowls", "Боулы", /боул|поке|bowl/],
  ["burgers", "Бургеры", /бургер|burger/],
  ["shaurma", "Шаурма", /шаур|shaur/],
  ["hotdogs", "Хот-доги", /хот[\s-]?дог|hot[\s-]?dog|френчдог|frenchdog/],
  ["sides", "Гарниры", /гарнир|sides?/],
  ["snacks", "Закуски", /снэк|снек|snack|закуск|бокс|box|карто|фри|наггет/],
  ["desserts", "Десерты", /десерт|dessert/],
  ["drinks", "Напитки", /напит|drink|компот|лимонад|cola|кола|сок|вода|кофе|чай/],
  ["sauces", "Соусы", /соус|sauce/]
] as const;

export type NormalizedProductCategory = (typeof categories)[number][0] | "other";

export const menuCategoryFilters: Array<{ label: string; value: "all" | NormalizedProductCategory }> = [
  { label: "Всё меню", value: "all" },
  ...categories.map(([value, label]) => ({ value, label })),
  { label: "Другое", value: "other" }
];

export const adminProductCategoryOptions: string[] = [
  ...categories.map(([key, label]) => key === "hotdogs" ? "Хот-Доги" : key === "snacks" ? "Горячие закуски" : label),
  "Снэки", "Другое"
];

export function isPublicMenuCategory(category: string | null | undefined, includeDrinks = false) {
  return includeDrinks || normalizeProductCategory(category) !== "drinks";
}

export function normalizeProductCategory(category: string | null | undefined): NormalizedProductCategory {
  const value = category?.trim().toLowerCase() ?? "";
  return categories.find(([, , pattern]) => pattern.test(value))?.[0] ?? "other";
}
