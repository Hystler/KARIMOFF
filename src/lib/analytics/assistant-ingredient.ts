import "server-only";

import { formatPercent, formatRub } from "@/lib/format";
import { getWasteAdjustedQuantity } from "@/lib/ingredients";
import { getPostgresSql } from "@/lib/postgres/server";
import type { AssistantAnswer } from "./advisor";
import type { AnalyticsScope } from "./types";

type RecipeRow = {
  ingredientName: string;
  ingredientUnit: string;
  ingredientPrice: number | null;
  productId: string | null;
  productName: string;
  menuPrice: number | null;
  componentId: string | null;
  componentUnit: string | null;
  recipeUnit: string | null;
  quantity: number | null;
  price: number | null;
  waste: number | null;
};

const ingredientPrices = { label: "Цены ингредиентов", href: "/admin/ingredients/prices" };
const recipes = { label: "Техкарты в меню", href: "/admin/products" };
const supportedUnits = new Set(["g", "ml", "pcs"]);

function portionCosts(lines: RecipeRow[], ingredient: string, percent: number) {
  let before = 0;
  let ingredientCost = 0;
  for (const line of lines) {
    if (line.quantity === 0) continue;
    if (
      line.quantity === null ||
      !Number.isFinite(line.quantity) ||
      line.quantity < 0 ||
      !line.componentUnit ||
      !supportedUnits.has(line.componentUnit) ||
      line.recipeUnit !== line.componentUnit ||
      line.price === null ||
      !Number.isFinite(line.price) ||
      line.price <= 0 ||
      line.waste === null ||
      !Number.isFinite(line.waste) ||
      line.waste < 0 ||
      line.waste > 95
    )
      return null;

    const cost = getWasteAdjustedQuantity(line.quantity, line.waste) * line.price;
    before += cost;
    if (line.componentId === ingredient) ingredientCost += cost;
  }
  const change = ingredientCost * (percent / 100);
  const after = before + change;
  if (!(ingredientCost > 0) || !Number.isFinite(after) || !(after > 0)) return null;
  return { before, after, change, relative: (change / before) * 100 };
}

function displayChange(value: number, format: (value: number, digits: number) => string, unit: string) {
  const magnitude = Math.abs(value);
  if (magnitude === 0) return format(0, 2);
  const sign = value < 0 ? "−" : "+";
  return magnitude < 0.01 ? `${sign}<0,01${unit}` : sign + format(magnitude, 2);
}

// Compare before rounding to kopecks, ignoring noise from decimal arithmetic.
function portionResult(price: number, cost: number) {
  const result = price - cost;
  return Math.abs(result) <= Number.EPSILON * 8 * Math.max(price, cost) ? 0 : result;
}

function displayResult(result: number) {
  if (result !== 0 && Math.abs(result) < 0.01) {
    return result < 0 ? "убыток < 0,01 ₽" : "прибыль < 0,01 ₽";
  }
  return displayChange(result, formatRub, " ₽");
}

function lossAnswer(
  ingredientName: string,
  percent: number,
  dishes: { name: string; menuPrice: number | null; before: number; after: number }[],
  total: number
): AssistantAnswer {
  const results = dishes.flatMap(({ name, menuPrice, before, after }) => {
    if (menuPrice === null || !Number.isFinite(menuPrice) || menuPrice < 0) return [];
    return [{ name, before: portionResult(menuPrice, before), after: portionResult(menuPrice, after) }];
  });
  const skipped = total - results.length;
  const coverage = skipped
    ? `Без расчёта — ${skipped} из ${total}. Проверьте цены меню и ингредиентов, количество, единицы измерения и отходы.`
    : "";
  const links = [recipes, ingredientPrices];
  if (!results.length)
    return {
      title: `«${ingredientName}» · для расчёта результата с порции не хватает данных`,
      body: coverage,
      links
    };

  results.sort((a, b) => a.after - b.after || a.name.localeCompare(b.name, "ru"));
  const losses = results.filter((dish) => dish.after < 0);
  const newlyNegative = losses.filter((dish) => dish.before >= 0).length;
  const atZero = results.filter((dish) => dish.after === 0).length;
  const shown = losses.length ? losses : results.slice(0, Math.max(3, atZero));
  const change = `${percent > 0 ? "+" : ""}${formatPercent(percent, 15)}`;
  return {
    title: losses.length
      ? `Позиций в минусе после изменения цены — ${losses.length}`
      : "Среди рассчитанных позиций убыточных нет",
    body: [
      `«${ingredientName}», закупочная цена ${change}. Проверено позиций — ${results.length} из ${total}.`,
      losses.length
        ? `Впервые уйдут в минус — ${newlyNegative}, уже были в минусе — ${losses.length - newlyNegative}.`
        : "Ниже — позиции с результатом ближе всего к нулю.",
      atZero ? `Ровно в ноль — ${atZero}.` : "",
      "Валовая прибыль с порции до и после изменения цены."
    ]
      .filter(Boolean)
      .join(" "),
    rows: shown.map(({ name, before, after }) => ({
      label: after >= 0 ? name : `${name} · ${before < 0 ? "уже в минусе" : "уйдёт в минус"}`,
      value: `${displayResult(before)} → ${displayResult(after)}`
    })),
    note: [
      coverage,
      "Из цены меню вычитаем стоимость ингредиентов с учётом отходов. Учитываем только блюда, где ингредиент указан прямо в базовой техкарте. Скидки, модификаторы и операционные расходы исключены."
    ]
      .filter(Boolean)
      .join(" "),
    links
  };
}

export async function ingredientScenario(
  scope: AnalyticsScope,
  ingredient: string,
  percent: number,
  mode?: "loss"
): Promise<AssistantAnswer> {
  if (scope.locationIds !== null || (scope.role !== "owner" && scope.role !== "admin")) {
    return {
      title: "Нужен доступ ко всей сети",
      body: "Изменение закупочной цены по общему справочнику могут рассчитать владелец и администратор сети."
    };
  }
  if (!Number.isFinite(percent) || percent < -90 || percent > 500) {
    return {
      title: "Уточните изменение цены",
      body: "Укажите изменение закупочной цены от −90% до +500%. Можно использовать дробный процент."
    };
  }

  const [first, ...rest] = await getPostgresSql()<RecipeRow[]>`
    with selected as (
      select id, name, unit, cost_per_unit
      from public.ingredients where id::text = ${ingredient} and is_active is not false
    ), affected as (
      select p.id, p.name, p.price
      from public.products p
      where p.is_active and exists (
        select 1 from public.product_ingredients usage
        join selected on selected.id = usage.ingredient_id
        where usage.product_id = p.id and usage.quantity is distinct from 0
      )
    )
    select selected.name as "ingredientName", selected.unit as "ingredientUnit",
      selected.cost_per_unit::float8 as "ingredientPrice", p.id::text as "productId", p.name as "productName",
      p.price::float8 as "menuPrice", component.id::text as "componentId",
      component.unit as "componentUnit", line.unit as "recipeUnit",
      line.quantity::float8 as quantity, component.cost_per_unit::float8 as price,
      component.waste_percent::float8 as waste
    from selected
    left join affected p on true
    left join public.product_ingredients line on line.product_id = p.id
    left join public.ingredients component on component.id = line.ingredient_id
  `;
  if (!first) {
    return {
      title: "Ингредиент не найден",
      body: "Выберите действующий ингредиент из справочника.",
      links: [ingredientPrices]
    };
  }
  if (
    first.ingredientPrice === null ||
    !Number.isFinite(first.ingredientPrice) ||
    first.ingredientPrice <= 0 ||
    !supportedUnits.has(first.ingredientUnit)
  ) {
    return {
      title: `Не хватает данных по ингредиенту «${first.ingredientName}»`,
      body: "Проверьте закупочную цену и единицу измерения в справочнике.",
      links: [ingredientPrices]
    };
  }
  if (first.productId === null) {
    return {
      title: `«${first.ingredientName}» не входит в базовые техкарты активного меню`,
      body: "В сценарии учитываются ингредиенты, которые указаны непосредственно в техкартах блюд.",
      links: [recipes]
    };
  }

  const byProduct = new Map<string, RecipeRow[]>();
  for (const line of [first, ...rest]) {
    if (line.productId === null) continue;
    const existing = byProduct.get(line.productId);
    if (existing) existing.push(line);
    else byProduct.set(line.productId, [line]);
  }
  const calculated = Array.from(byProduct.values())
    .flatMap((lines) => {
      const costs = portionCosts(lines, ingredient, percent);
      return costs ? [{ ...costs, name: lines[0].productName, menuPrice: lines[0].menuPrice }] : [];
    })
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || a.name.localeCompare(b.name, "ru"));

  if (mode === "loss") return lossAnswer(first.ingredientName, percent, calculated, byProduct.size);

  const skipped = byProduct.size - calculated.length;
  const skippedNote = skipped
    ? `Техкарт без расчёта — ${skipped}. Проверьте цены, количество, единицы измерения и отходы.`
    : "";
  if (!calculated.length) {
    return {
      title: `«${first.ingredientName}» · для расчёта себестоимости не хватает данных`,
      body: skippedNote,
      links: [ingredientPrices, recipes]
    };
  }
  return {
    title: `Как цена ингредиента «${first.ingredientName}» влияет на себестоимость`,
    body: `Изменение закупочной цены — ${percent > 0 ? "+" : ""}${formatPercent(percent, 15)}. Сценарий показывает себестоимость порции по базовой техкарте. Количество ингредиентов, отходы и остальные закупочные цены остаются прежними.`,
    rows: calculated.map(({ name, before, after, change, relative }) => ({
      label: name,
      value: `${formatRub(before, 2)} → ${formatRub(after, 2)} (${displayChange(change, formatRub, " ₽")}, ${displayChange(relative, formatPercent, "%")})`
    })),
    note: skippedNote || undefined,
    links: [ingredientPrices, recipes]
  };
}
