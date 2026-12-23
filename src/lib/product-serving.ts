import type { Product, ProductModifierGroup, ProductServingDetails, ProductServingIngredient } from "./product-types";

export const PORTION_GROUP_NAME = "Размер порции";
export function getPortionGroup(product: Pick<Product, "modifier_groups">): ProductModifierGroup | undefined {
  return product.modifier_groups?.find(group => group.name === PORTION_GROUP_NAME && group.selection_type === "single" && group.options.length > 0);
}

export function getReplacementControlledIngredientIds(product: Pick<Product, "modifier_groups">) {
  return new Set(
    (product.modifier_groups ?? [])
      .flatMap((group) => group.options)
      .filter((option) => option.modifier_type === "replace" && option.ingredient_id)
      .map((option) => option.ingredient_id as string)
  );
}

export function formatServing(quantity: number, unit: "g" | "ml" | "pcs") {
  return `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(quantity)} ${unit === "pcs" ? "шт." : unit === "g" ? "г" : "мл"}`;
}

export function normalizeServing(value?: string | null): string | null {
  if (!value) return null;
  const pieces = value.trim().match(/^([1-9]\d*)\s*шт\.?\s*[·•]\s*([1-9]\d*)\s*г\.?$/i);
  if (pieces && pieces.slice(1).every(n => Number.isSafeInteger(Number(n)))) {
    return `${formatServing(Number(pieces[1]), "pcs")} · ${formatServing(Number(pieces[2]), "g")}`;
  }
  const match = value.trim().match(/^(\d+(?:[.,]\d+)?)\s*(шт\.?|ед\.?|единиц[аы]?|г\.?|гр\.?|грамм(?:а|ов)?|мл\.?|л\.?)$/i);
  if (!match) return null;
  const quantity = Number(match[1].replace(",", "."));
  if (!Number.isFinite(quantity) || quantity <= 0) return null;
  if (/^л/i.test(match[2])) return formatServing(quantity * 1000, "ml");
  return formatServing(quantity, /^(шт|ед)/i.test(match[2]) ? "pcs" : /^мл/i.test(match[2]) ? "ml" : "g");
}

const PREPARED_DISH_CATEGORY = /(бургер|шаур|хот.?дог|бокс)/i;

export function getServingLabel(
  product: Pick<Product, "weight" | "modifier_groups"> & Partial<Pick<Product, "category">>,
  selectedIds?: string[]
): string | null {
  const group = getPortionGroup(product);
  if (group) {
    const selected = group.options.find(option => selectedIds?.includes(option.id));
    if (selected) return normalizeServing(selected.label) ?? selected.label;
    return [...group.options].sort((a, b) => a.quantity_delta - b.quantity_delta)
      .map(option => normalizeServing(option.label) ?? option.label).join(" или ");
  }
  const serving = normalizeServing(product.weight);
  if (!serving) return null;

  // For a prepared dish "1 pc" is an internal stock unit, not useful guest information.
  if (serving.endsWith(" шт.") && PREPARED_DISH_CATEGORY.test(product.category ?? "")) {
    return null;
  }

  return serving;
}

type ServingProduct = Pick<Product, "category" | "weight" | "modifier_options" | "modifier_groups" | "serving_details">;
type ServingCustomization = {
  removed: Array<{ ingredient_id: string; name?: string }>;
  extras: Array<{ ingredient_id: string; quantity: number; name?: string }>;
  modifierOptionIds: string[];
};

export function getServingDetails(
  composition: ProductServingIngredient[],
  nutritionIngredients: ProductServingIngredient[]
): ProductServingDetails {
  const servingIngredient = ({ ingredient_id, name, quantity, unit, grams_per_unit }: ProductServingIngredient) =>
    ({ ingredient_id, name, quantity, unit, grams_per_unit });
  return { composition: composition.map(servingIngredient), nutritionIngredients: nutritionIngredients.map(servingIngredient) };
}

function servingParts(label: string | null) {
  const parts: Partial<Record<ProductServingIngredient["unit"], number>> = {};
  for (const value of (label ?? "").split(" · ")) {
    const match = value.match(/^([\d\s,]+)\s+(г|мл|шт\.)$/);
    if (match) parts[match[2] === "г" ? "g" : match[2] === "мл" ? "ml" : "pcs"] = Number(match[1].replace(/\s/g, "").replace(",", "."));
  }
  return parts;
}

function grams(line: ProductServingIngredient) {
  const factor = line.unit === "g" ? 1 : line.grams_per_unit;
  return typeof factor === "number" && Number.isFinite(factor) && factor > 0 && Number.isFinite(line.quantity)
    ? line.quantity * factor : null;
}

function totalMass(lines: ProductServingIngredient[]): number | null {
  const values = lines.map(grams);
  if (values.some(value => value === null)) return null;
  return values.reduce<number>((sum, value) => sum + (value ?? 0), 0);
}

// The published serving weight is the finished dish's yield. Apply changes to that
// value; the sum of the recipe's raw ingredients can be different due to cooking.
export function getCustomizedServing(
  product: Partial<ServingProduct>,
  customization: ServingCustomization,
  details: ProductServingDetails | undefined = product.serving_details
) {
  const base = getServingLabel(product, customization.modifierOptionIds);
  const portion = getPortionGroup(product);
  const size = portion?.options.find(option => customization.modifierOptionIds.includes(option.id));
  const selected = (product.modifier_groups ?? []).flatMap(group => group.options)
    .filter(option => customization.modifierOptionIds.includes(option.id) && option.id !== size?.id);
  const source = [...(details?.composition ?? []), ...(details?.nutritionIngredients ?? [])];
  const recipe = [...(details?.composition ?? [])];
  for (const option of product.modifier_options ?? []) {
    if (option.base_quantity > 0 && !recipe.some(line => line.ingredient_id === option.ingredient_id)) {
      recipe.push({ ingredient_id: option.ingredient_id, name: option.name, quantity: option.base_quantity, unit: option.unit });
    }
  }
  const ingredient = (id: string, quantity: number, unit: ProductServingIngredient["unit"], fallback: string) => {
    const reference = source.find(line => line.ingredient_id === id && line.unit === unit);
    return {
      ingredient_id: id, name: reference?.name ?? product.modifier_options?.find(option => option.ingredient_id === id)?.name ?? fallback,
      quantity, unit, grams_per_unit: reference?.grams_per_unit
    };
  };
  const unitMatches = (id: string, unit: ProductServingIngredient["unit"]) =>
    !source.some(line => line.ingredient_id === id) || source.some(line => line.ingredient_id === id && line.unit === unit);
  const baseline = size
    ? [
      ...recipe.filter(line => size.modifier_type === "add" || line.ingredient_id !== size.ingredient_id),
      ...(size.modifier_type === "replace" && size.replacement_ingredient_id
        ? [ingredient(size.replacement_ingredient_id, size.quantity_delta, size.unit, size.label)] : []),
      ...(size.modifier_type === "add" && size.ingredient_id
        ? [ingredient(size.ingredient_id, size.quantity_delta, size.unit, size.label)] : [])
    ]
    : recipe;
  const removedIds = new Map(customization.removed.map(item => [item.ingredient_id, item.name ?? "ингредиент"]));
  for (const option of selected) {
    if (option.ingredient_id && option.modifier_type !== "add") {
      removedIds.set(option.ingredient_id, option.label);
    }
  }
  const removed = baseline.filter(line => removedIds.has(line.ingredient_id) && line.quantity > 0);
  const unknownChanges: string[] = [...removedIds]
    .filter(([id]) => !removed.some(line => line.ingredient_id === id))
    .map(([, name]) => `Убрать ${name}`);
  const added: ProductServingIngredient[] = [];
  for (const extra of customization.extras) {
    if (extra.quantity <= 0) continue;
    const option = product.modifier_options?.find(option => option.ingredient_id === extra.ingredient_id);
    if (option && Number.isFinite(extra.quantity * option.extra_quantity) && option.extra_quantity > 0 && unitMatches(option.ingredient_id, option.unit)) {
      added.push(ingredient(option.ingredient_id, extra.quantity * option.extra_quantity, option.unit, option.name));
    } else {
      unknownChanges.push(`Добавить ${extra.name ?? "ингредиент"} × ${extra.quantity}`);
    }
  }
  for (const option of selected) {
    const id = option.modifier_type === "replace" ? option.replacement_ingredient_id
      : option.modifier_type === "add" ? option.ingredient_id : null;
    if (id && Number.isFinite(option.quantity_delta) && option.quantity_delta > 0 && unitMatches(id, option.unit)) {
      added.push(ingredient(id, option.quantity_delta, option.unit, option.label));
    } else if (option.modifier_type !== "remove" || !option.ingredient_id) {
      unknownChanges.push(option.label);
    }
  }
  const changes = [...removed.map(line => ({ ...line, quantity: -line.quantity })), ...added];
  const changed = changes.length > 0 || unknownChanges.length > 0;
  const changeLabels = [...changes.map(line => `${line.quantity < 0 ? "−" : "+"}${formatServing(Math.abs(line.quantity), line.unit)} ${line.name}`), ...unknownChanges];
  const result = (label: string | null, showChanges = false) => ({
    label: [label, ...(showChanges ? changeLabels : [])].filter(Boolean).join(" · ") || null,
    changed
  });
  if (portion && !size) return result(base, changed);

  const parts = servingParts(base);
  const delta = totalMass(changes);
  const finalRecipe = [...baseline.filter(line => !removedIds.has(line.ingredient_id)), ...added];
  const sizeIngredientId = size?.modifier_type === "replace" ? size.replacement_ingredient_id : size?.ingredient_id;
  const completeRecipe = details?.composition.length && (!sizeIngredientId || !size || unitMatches(sizeIngredientId, size.unit));
  const recipeMass = completeRecipe && unknownChanges.length === 0 ? totalMass(finalRecipe) : null;
  const mass = parts.g !== undefined && delta !== null ? parts.g + delta : recipeMass;
  const knownMass = mass !== null && mass >= 0 && !unknownChanges.length && (parts.g === undefined || delta !== null);
  const estimatedMass = parts.g === undefined || changes.some(line => line.unit !== "g");
  const massLabel = knownMass ? `${estimatedMass ? "≈ " : ""}${formatServing(mass, "g")}` : null;

  if (parts.pcs !== undefined) {
    const candidates = baseline.filter(line => line.unit === "pcs" && line.quantity === parts.pcs);
    const mainId = size?.replacement_ingredient_id ?? (candidates.length === 1 ? candidates[0].ingredient_id : null);
    const mainIds = new Set([mainId]);
    const mainReplacements = selected.filter(option => mainId && option.ingredient_id === mainId && option.modifier_type === "replace");
    for (const option of mainReplacements) mainIds.add(option.replacement_ingredient_id);
    const count = parts.pcs + changes.reduce((sum, line) => sum + (line.unit === "pcs" && mainIds.has(line.ingredient_id) ? line.quantity : 0), 0);
    const countUncertain = mainReplacements.some(option => option.unit !== "pcs") || (!mainId && changes.some(line => line.unit === "pcs"));
    const countLabel = count >= 0 && !countUncertain ? formatServing(count, "pcs") : `${formatServing(parts.pcs, "pcs")} (базовая порция)`;
    const massDisplay = massLabel ?? (parts.g !== undefined ? `${formatServing(parts.g, "g")} (базовый вес)` : null);
    return result([countLabel, massDisplay].filter(Boolean).join(" · "), changed && (!knownMass || countUncertain));
  }
  if (parts.g !== undefined && !knownMass) return result(base && changed ? `${base} (базовая порция)` : base, changed);
  if (parts.ml !== undefined) {
    const volume = parts.ml + changes.reduce((sum, line) => sum + (line.unit === "ml" ? line.quantity : 0), 0);
    const volumeUncertain = removed.some(line => line.unit !== "ml") || unknownChanges.length > 0 || volume < 0;
    const volumeLabel = volumeUncertain ? `${base} (базовая порция)` : formatServing(volume, "ml");
    return result([volumeLabel, massLabel].filter(Boolean).join(" · "), changed && (volumeUncertain || changes.some(line => line.unit !== "ml")));
  }
  if (massLabel) return result(massLabel);
  return result(base, changed);
}
