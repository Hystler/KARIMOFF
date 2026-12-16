"use client";

import { ChevronDown, Plus, Save, Trash2 } from "lucide-react";
import { useActionState, useEffect, useRef, useState } from "react";
import type { Ingredient } from "@/lib/ingredients";
import {
  calculateProductionMetrics,
  convertProductionQuantity,
  getBaseProductionUnit,
  productionUnitLabels as labels,
  toBaseProductionQuantity,
  type ProductionUnit
} from "@/lib/production-calculations";
import type { ProductionDirectExpense, ProductionRecipeView } from "@/lib/production";
import { formatNumber, formatPercent, formatRub } from "@/lib/format";
import { OperationsSubmitButton } from "./OperationsSubmitButton";
import { ProductionIngredientDialog } from "./ProductionIngredientDialog";
import { ProductionRawPicker, rawPrice } from "./ProductionRawPicker";
import styles from "./ProductionWorkspace.module.css";

type ComponentDraft = {
  ingredient_id: string;
  is_primary: boolean;
  quantity: string;
  unit: ProductionUnit;
};

type ExpenseDraft = Pick<ProductionDirectExpense, "category" | "name"> & { amount_per_batch: string };

type ProductionRecipeFormProps = {
  action: (previousError: string, formData: FormData) => Promise<string>;
  ingredients: Ingredient[];
  assigned: string[];
  monthlyOverhead: number;
  recipe?: ProductionRecipeView | null;
  totalPlannedMinutes: number;
};

const expenseCategories = [
  { label: "Труд", value: "labor" },
  { label: "Электричество", value: "electricity" },
  { label: "Упаковка", value: "packaging" },
  { label: "Расходники", value: "supplies" },
  { label: "Логистика", value: "logistics" },
  { label: "Другое", value: "other" }
] as const;

function allowedUnits(ingredient?: Ingredient): ProductionUnit[] {
  if (ingredient?.unit === "g") return ["g", "kg"];
  if (ingredient?.unit === "ml") return ["ml", "l"];
  return ["pcs"];
}


type IngredientDialog = { kind: "raw" | "output"; initialName?: string; existing?: Ingredient };

function decimal(value: number) {
  return Number(value.toPrecision(12));
}

function scale(value: string, factor: number) {
  return value ? String(decimal(Number(value) * factor)) : "";
}

function converted(value: string, from: ProductionUnit, to: ProductionUnit) {
  return value ? String(convertProductionQuantity(Number(value), from, to)) : "";
}

export function ProductionRecipeForm({ action, ingredients: originalIngredients, assigned, monthlyOverhead, recipe, totalPlannedMinutes }: ProductionRecipeFormProps) {
  const [error, submit] = useActionState(action, "");
  const [name, setName] = useState(recipe?.name ?? "");
  const [category, setCategory] = useState(recipe?.category ?? "");
  const [notes, setNotes] = useState(recipe?.notes ?? "");
  const [sortOrder, setSortOrder] = useState(String(recipe?.sort_order ?? 100));
  const [active, setActive] = useState(recipe?.is_active ?? true);
  const [outputId, setOutputId] = useState(recipe?.output_ingredient_id ?? "");

  const [changes, setChanges] = useState<Ingredient[]>([]);
  const [dialog, setDialog] = useState<IngredientDialog | null>(null);
  const addedRaw = useRef<string | null>(null);
  const [portionMode, setPortionMode] = useState(recipe ? !!recipe.portions_per_batch : true);
  const [pieceCount, setPieceCount] = useState(String(recipe?.portions_per_batch ?? ""));
  const [amount, setAmount] = useState(recipe ? String(decimal(recipe.output_quantity / (recipe.portions_per_batch ?? 1))) : "");
  const [perPiece, setPerPiece] = useState(false);
  const [unit, setUnit] = useState<ProductionUnit>(recipe?.output_unit ?? "g");
  const [duration, setDuration] = useState(String(recipe?.batch_duration_minutes ?? 60));
  const [plan, setPlan] = useState(String(recipe?.planned_batches_per_month ?? ""));
  const [price, setPrice] = useState(recipe?.sale_price_per_output_unit
    ? String(decimal(recipe.sale_price_per_output_unit * (recipe.portions_per_batch ? Number(amount) : 1))) : "");
  const [components, setComponents] = useState<ComponentDraft[]>(recipe?.components.map(
    ({ ingredient_id, is_primary, quantity, unit }) => ({ ingredient_id, is_primary, quantity: String(quantity), unit })
  ) ?? []);
  const [expenses, setExpenses] = useState<ExpenseDraft[]>(recipe?.direct_expenses.map(({ name, category, amount_per_batch }) =>
    ({ name, category, amount_per_batch: String(amount_per_batch) })) ?? []);

  useEffect(() => {
    if (dialog || !addedRaw.current) return;
    document.getElementById("amount-" + addedRaw.current)?.focus();
    addedRaw.current = null;
  }, [components, dialog]);

  const byId = new Map([...originalIngredients, ...changes].map((item) => [item.id, item]));
  const ingredients = [...byId.values()];
  const output = byId.get(outputId);
  const used = new Set(components.map((item) => item.ingredient_id));
  const byCount = unit !== "pcs" && portionMode;
  const pieces = byCount ? Number(pieceCount) : unit === "pcs" ? Number(amount) : 0;
  const validCount = Number.isInteger(pieces) && pieces > 0 && pieces <= 1_000_000;
  const outputQuantity = decimal(Number(amount) * (byCount ? pieces : 1));
  const salePrice = byCount && Number(amount) > 0 ? decimal(Number(price) / Number(amount)) : Number(price);
  const batchComponents = components.map((item, index) => ({
    ...item, quantity: decimal(Number(item.quantity) * (perPiece ? pieces : 1)), sort_order: (index + 1) * 100
  }));
  const costs = batchComponents.map((item) => ({
    costPerBaseUnit: byId.get(item.ingredient_id)?.cost_per_unit ?? 0,
    isPrimary: item.is_primary,
    quantity: Number(item.quantity),
    unit: item.unit
  }));
  const previousMinutes = recipe?.is_active ? recipe.batch_duration_minutes * recipe.planned_batches_per_month : 0;
  const minutes = Math.max(0, totalPlannedMinutes - previousMinutes) + (active ? Number(duration) * Number(plan) : 0);
  const metrics = calculateProductionMetrics({
    components: costs,
    directExpenses: expenses.map((item) => ({ amountPerBatch: Number(item.amount_per_batch) })),
    batchDurationMinutes: Number(duration),
    monthlyOverhead,
    outputQuantity,
    portionsPerBatch: byCount ? pieces : null,
    outputUnit: unit,
    plannedBatchesPerMonth: Number(plan),
    salePricePerOutputUnit: salePrice,
    totalPlannedMinutes: minutes
  });

  const incomplete = !components.length || batchComponents.some((item) => !(item.quantity > 0));
  const unpriced = costs.some((item) => item.costPerBaseUnit <= 0);
  const inactive = (output && !output.is_active) || components.some((item) => !byId.get(item.ingredient_id)?.is_active);
  const outputReady = output && outputQuantity > 0 && (!byCount || validCount);
  const ready = outputReady && !incomplete && !unpriced;
  const weight = metrics.inputWeight;
  const weightLoss = outputReady && !incomplete && weight ? 100 * (1 - metrics.outputBaseQuantity / weight) : null;
  const extraCosts = metrics.directCost > 0 || metrics.overheadPerBatch > 0;
  const pieceLabel = byCount ? "1 шт. · " + formatNumber(Number(amount), 6) + " " + labels[unit] : "1 шт.";
  const outputLabel = formatNumber(outputQuantity, 6) + " " + labels[unit];
  const mass = getBaseProductionUnit(unit) === "g";

  function setBasis(single: boolean) {
    if (single === perPiece) return;
    if (validCount) {
      setComponents(components.map((row) => ({ ...row, quantity: scale(row.quantity, single ? 1 / pieces : pieces) })));
    }
    setPerPiece(single);
  }

  function selectOutput(next: Ingredient) {
    if (!name.trim() || name === output?.name) setName(next.name);
    setOutputId(next.id);
    if (getBaseProductionUnit(unit) !== next.unit) {
      setBasis(false);
      setAmount("");
      setPieceCount("");
      setPrice("");
      setUnit(next.unit);
    }
  }

  function changeMode(single: boolean) {
    if (single === portionMode) return;
    if (!single) setBasis(false);
    const count = Number(pieceCount);
    if (count > 0 && amount) setAmount(scale(amount, single ? 1 / count : count));
    if (price && Number(amount) > 0) {
      setPrice(scale(price, single ? Number(amount) / (count || 1) : 1 / Number(amount)));
    }
    setPortionMode(single);
  }

  function addRaw(item: Ingredient) {
    addedRaw.current = item.id;
    setComponents([...components, {
      ingredient_id: item.id, quantity: "", unit: item.unit, is_primary: !components.length
    }]);
  }

  function applyIngredient(item: Ingredient) {
    setChanges((rows) => [...rows.filter((row) => row.id !== item.id), item]);
    if (dialog?.kind === "output") selectOutput(item);
    else if (!dialog?.existing) addRaw(item);
  }

  function updateComponent(index: number, patch: Partial<ComponentDraft>) {
    setComponents(components.map((item, i) => i === index ? { ...item, ...patch } : item));
  }

  function updateExpense(index: number, patch: Partial<ExpenseDraft>) {
    setExpenses(expenses.map((item, i) => i === index ? { ...item, ...patch } : item));
  }

  return (<>
    <form action={submit} className={styles.recipeForm}>
      {recipe && <input type="hidden" name="id" value={recipe.id}/>}
      <input type="hidden" name="output_quantity" value={outputQuantity}/>
      <input type="hidden" name="sale_price_per_output_unit" value={salePrice}/>
      <input type="hidden" name="components_json" value={JSON.stringify(batchComponents)}/>
      <input type="hidden" name="expenses_json" value={JSON.stringify(expenses.map((item, i) => ({ ...item, sort_order: (i + 1) * 100 })))}/>

      <div className={styles.body}>
        <section className={styles.section}>
          <h2 className={styles.numbered}><span>1</span>Что готовим за один раз?</h2>
          <div className={styles.picker}>
            <label className={styles.field}>Готовая заготовка
              <select name="output_ingredient_id" required value={outputId} onChange={(event) => selectOutput(byId.get(event.target.value)!)}>
                <option value="" disabled>Выберите из списка</option>
                {ingredients.filter((item) => item.is_active || item.id === outputId).map((item) => (
                  <option key={item.id} value={item.id} disabled={used.has(item.id) || assigned.includes(item.id) || !item.is_active}>
                    {item.name}{assigned.includes(item.id) ? " · есть карта" : used.has(item.id) ? " · в составе" : !item.is_active ? " · в архиве" : ""}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className={styles.button} onClick={() => setDialog({kind: "output"})}><Plus size={16}/>Новая заготовка</button>
          </div>
          {unit !== "pcs" && <div className={styles.segment} role="group" aria-label="Как считаем выход">
            <button type="button" aria-pressed={byCount} onClick={() => changeMode(true)}>По штукам</button>
            <button type="button" aria-pressed={!byCount} onClick={() => changeMode(false)}>{mass ? "Общий вес" : "Общий объём"}</button>
          </div>}
          <div className={styles.formGrid}>
            {byCount && <label className={styles.field}>Штук в партии
              <input name="portions_per_batch" required type="number" min="1" step="1" max="1000000" placeholder="Например, 10"
                value={pieceCount} onChange={(event) => setPieceCount(event.target.value)}/>
            </label>}
            <div className={styles.amount}>
              <label className={styles.field}>
                {unit === "pcs" ? "Штук в партии" : (mass ? "Вес" : "Объём") + (byCount ? " одной штуки" : " всей партии")}
                <input name="output_amount" required type="number" min={unit === "pcs" ? "1" : "0.000001"} step={unit === "pcs" ? "1" : "any"}
                  placeholder={byCount ? "Например, 80" : "0"} value={amount} onChange={(event) => setAmount(event.target.value)}/>
              </label>
              <label className={styles.field}>Ед.
                <select name="output_unit" aria-label="Единица выпуска" value={unit} onChange={(event) => {
                  const next = event.target.value as ProductionUnit;
                  setAmount(converted(amount, unit, next));
                  if (!byCount) setPrice(converted(price, next, unit));
                  setUnit(next);
                }}>
                  {(output ? allowedUnits(output) : ["g", "kg"] as const).map((u) => <option key={u} value={u}>{labels[u]}</option>)}
                </select>
              </label>
            </div>
            <label className={styles.field}>Время на всю партию, мин
              <input name="batch_duration_minutes" type="number" required min="1" step="1" value={duration} onChange={(event) => setDuration(event.target.value)}/>
            </label>
            {byCount && <div className={styles.batchEquation} aria-live="polite">
              {validCount && Number(amount) > 0
                ? <><span>{formatNumber(pieces)} шт. × {formatNumber(Number(amount), 6)} {labels[unit]}</span><strong>= {outputLabel}</strong></>
                : <span>Например, 10 шт. × 80 г = 800 г</span>}
            </div>}
          </div>
        </section>

        <section className={styles.section}>
          <h2 className={styles.numbered}><span>2</span>Из чего готовим?</h2>
          {(byCount || unit === "pcs") && <div className={styles.segment} role="group" aria-label="Как указать сырьё">
            <button type="button" aria-pressed={!perPiece} disabled={perPiece && !validCount} onClick={() => setBasis(false)}>На всю партию</button>
            <button type="button" aria-pressed={perPiece} disabled={!validCount && !perPiece} onClick={() => setBasis(true)}>На 1 шт.</button>
          </div>}
          <p className={styles.muted}>{perPiece
            ? "Введите расход на одну штуку. При изменении числа штук расход на партию пересчитается."
            : "Введите расход до приготовления на всю партию" + (validCount ? " из " + formatNumber(pieces) + " шт." : ".") + " Цены берём из справочника ингредиентов."}</p>
          {components.map((item, index) => {
            const ingredient = byId.get(item.ingredient_id)!;
            const lineCost = ingredient.cost_per_unit * toBaseProductionQuantity(batchComponents[index].quantity, item.unit);
            const lineReady = lineCost > 0;
            const portionSize = perPiece ? batchComponents[index].quantity : Number(item.quantity) / pieces;
            const otherUnit = portionSize < 1 ? getBaseProductionUnit(item.unit) : item.unit;
            const scaleLabel = perPiece ? "На партию" : "На 1 шт.";
            return (
              <div className={styles.ingredientLine} key={item.ingredient_id}>
                <div className={styles.rawName}>
                  <strong>{ingredient.name}{!ingredient.is_active && " · в архиве"}</strong>
                  {ingredient.cost_per_unit > 0
                    ? <small>{rawPrice(ingredient)}
                      {ingredient.package_price && ingredient.package_size && ingredient.package_size !== (ingredient.unit === "pcs" ? 1 : 1000)
                        ? " · " + formatRub(ingredient.package_price, 2) + " за " + formatNumber(ingredient.package_size, 3) + " " + labels[ingredient.unit] : ""}
                    </small>
                    : <button type="button" className={styles.priceLink} onClick={() => setDialog({kind:"raw", existing:ingredient})}>Указать цену</button>}
                </div>
                <div className={styles.amount}>
                  <label className={styles.field}>{perPiece ? "На 1 шт." : "На партию"}
                    <input id={"amount-" + item.ingredient_id} aria-label={"Расход · " + ingredient.name} type="number" required min="0.000001" step="any"
                      placeholder="0" value={item.quantity} onChange={(event) => updateComponent(index, { quantity: event.target.value })}/>
                  </label>
                  <label className={styles.field}>Ед.
                    <select aria-label={"Единица · " + ingredient.name} value={item.unit} onChange={(event) => {
                      const next = event.target.value as ProductionUnit;
                      updateComponent(index, { unit: next, quantity: converted(item.quantity, item.unit, next) });
                    }}>
                      {allowedUnits(ingredient).map((u) => <option key={u} value={u}>{labels[u]}</option>)}
                    </select>
                  </label>
                </div>
                <div className={styles.rawCost}>
                  <small>{perPiece ? "За 1 шт." : "За партию"}</small>
                  <strong>{lineReady ? formatRub(perPiece ? lineCost / pieces : lineCost, 2) : "—"}</strong>
                </div>
                <button className={styles.iconButton} type="button" aria-label={"Убрать " + ingredient.name} onClick={() => {
                  const next = components.filter((_, i) => i !== index);
                  if (item.is_primary && next.length) next[0] = { ...next[0], is_primary: true };
                  setComponents(next);
                }}><Trash2 size={16}/></button>
                {validCount && item.quantity && <div className={styles.rawBreakdown}>
                  {scaleLabel} · {formatNumber(convertProductionQuantity(portionSize, item.unit, otherUnit), 6)} {labels[otherUnit]}
                  {lineReady ? " · " + formatRub(perPiece ? lineCost : lineCost / pieces, 2) : ""}
                </div>}
              </div>
            );
          })}
          <ProductionRawPicker key={components.length}
            ingredients={ingredients.filter((item) => item.is_active && item.id !== outputId && !used.has(item.id))}
            onSelect={addRaw} onCreate={(initialName) => setDialog({kind:"raw",initialName})}/>
          {!components.length && <p className={styles.muted}>Найдите ингредиент или создайте новый с закупочной ценой.</p>}
        </section>
        <section className={styles.section}>
          <h2>Дополнительно</h2>
          <details className={styles.disclosure} open={!!recipe?.direct_expenses.length}>
            <summary>Расходы на одну партию<ChevronDown size={16}/></summary>
            <div className={styles.detailsBody}>
              <p className={styles.muted}>Укажите разовые затраты, например упаковку. Постоянные затраты вводятся во вкладке «Расходы».</p>
              {expenses.map((item, index) => (
                <div className={styles.expense} key={index}>
                  <label className={styles.field}>Статья
                    <input required minLength={2} maxLength={120} value={item.name} onChange={(event) => updateExpense(index, { name: event.target.value })} placeholder="Фасовка"/>
                  </label>
                  <label className={styles.field}>Тип
                    <select value={item.category} onChange={(event) => updateExpense(index, { category: event.target.value as ExpenseDraft["category"] })}>
                      {expenseCategories.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </select>
                  </label>
                  <label className={styles.field}>Сумма, ₽
                    <input required type="number" min="0" step="0.01" value={item.amount_per_batch} onChange={(event) => updateExpense(index, { amount_per_batch: event.target.value })}/>
                  </label>
                  <button className={styles.iconButton} type="button" aria-label={`Удалить расход ${index + 1}`} onClick={() => setExpenses(expenses.filter((_, i) => i !== index))}><Trash2 size={16}/></button>
                </div>
              ))}
              <button type="button" className={styles.button} disabled={expenses.length >= 30} onClick={() => setExpenses([...expenses, { category: "other", name: "", amount_per_batch: "" }])}><Plus size={16}/>Добавить расход</button>
            </div>
          </details>
          <details className={styles.disclosure}>
            <summary>План на месяц и цена продажи<ChevronDown size={16}/></summary>
            <div className={styles.detailsBody}>
              <p className={styles.muted}>План нужен для распределения постоянных расходов. Если заготовка идёт только в другие блюда, цену продажи можно оставить пустой.</p>
              <div className={styles.formGrid}>
                <label className={styles.field}>Партий в месяц<input name="planned_batches_per_month" type="number" min="0" step="0.1" placeholder="0" value={plan} onChange={(event) => setPlan(event.target.value)}/></label>
                <label className={styles.field}>Цена продажи за {byCount ? "1 шт." : "1 " + labels[unit]}, ₽<input name="display_price" type="number" min="0" step="any" placeholder="0" value={price} onChange={(event) => setPrice(event.target.value)}/></label>
              </div>
            </div>
          </details>
          <details className={styles.disclosure}>
            <summary>Название карты, категория и заметки<ChevronDown size={16}/></summary>
            <div className={styles.detailsBody}>
              <div className={styles.formGrid}>
                <label className={styles.field}>Название карты
                  <input name="name" value={name} onChange={(event) => setName(event.target.value)} required minLength={2} maxLength={140}/>
                </label>
                <label className={styles.field}>Категория<input name="category" maxLength={80} value={category} onChange={(event) => setCategory(event.target.value)} placeholder="Соусы"/></label>
                <label className={styles.field}>Порядок в списке<input name="sort_order" type="number" min="0" step="1" value={sortOrder} onChange={(event) => setSortOrder(event.target.value)}/></label>
              </div>
              {components.length > 1 && <label className={styles.field}>Основное сырьё
                <select value={components.find((item) => item.is_primary)?.ingredient_id ?? ""} onChange={(event) => setComponents(components.map((item) => ({ ...item, is_primary: item.ingredient_id === event.target.value })))}>
                  <option value="">Не выбрано</option>
                  {components.map((item) => <option key={item.ingredient_id} value={item.ingredient_id}>{byId.get(item.ingredient_id)?.name}</option>)}
                </select>
              </label>}
              <label className={styles.field}>Комментарий<textarea name="notes" rows={2} maxLength={1000} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Температура, фасовка и другие детали"/></label>
            </div>
          </details>
        </section>
      </div>
      <aside className={styles.summary}>
        <h2>Себестоимость</h2>
        <div className={styles.pricePanel} aria-live="polite">
          {validCount || byCount ? <>
            <strong className={styles.total}>{ready ? formatRub(metrics.costPerPiece, 2) : "—"}</strong>
            <strong>{outputReady ? "за " + pieceLabel : "за 1 шт."}</strong>
            {ready && <p className={styles.muted}>{formatRub(metrics.totalCost, 2)} ÷ {formatNumber(pieces)} шт.</p>}
          </> : <>
            <strong className={styles.total}>{ready ? formatRub(metrics.totalCost, 2) : "—"}</strong>
            <strong>{outputReady ? "за " + outputLabel : "за всю партию"}</strong>
          </>}
        </div>
        <dl>
          {outputReady && <Result label="Выход партии" value={byCount ? formatNumber(pieces) + " шт. · " + outputLabel : outputLabel}/>}
          {weight !== null && !incomplete && <Result label="Вес сырья" value={formatNumber(weight, 3) + " г"}/>}
          {weightLoss !== null && weightLoss > 0 && <Result label="Потеря веса" value={formatNumber((weight ?? 0) - metrics.outputBaseQuantity, 3) + " г · " + formatPercent(weightLoss)}/>}
          {extraCosts && <Result label="Сырьё на партию" value={incomplete || unpriced ? "—" : formatRub(metrics.materialCost, 2)}/>}
          {metrics.directCost > 0 && <Result label="Прямые расходы" value={formatRub(metrics.directCost, 2)}/>}
          {metrics.overheadPerBatch > 0 && <Result label="Доля расходов за месяц" value={formatRub(metrics.overheadPerBatch, 2)}/>}
          {(byCount || unit === "pcs") && <Result label="Вся партия" value={ready ? formatRub(metrics.totalCost, 2) : "—"}/>}
          {ready && <>
            {unit !== "pcs" && <Result label={mass ? "За 100 г" : "За 100 мл"} value={formatRub(metrics.costPer100BaseUnits, 2)}/>}
            {Number(price) > 0 && <>
              <Result label="Выручка" value={formatRub(metrics.plannedRevenue, 2)}/>
              <Result label="Валовая прибыль" value={formatRub(metrics.grossProfit, 2)}/>
              <Result label="Маржа" value={formatPercent(metrics.grossMarginPercent)}/>
              {Number(plan) > 0 && active && <Result label="Прибыль за месяц" value={formatRub(metrics.plannedMonthlyGrossProfit, 2)}/>}
            </>}
          </>}
        </dl>
        {weightLoss !== null && weightLoss >= 50 && <p className={styles.notice} data-tone="warning">
          Из {formatNumber(weight, 3)} г сырья получится всего {outputLabel}. Потеря веса {formatPercent(weightLoss)}.
          {byCount ? " Проверьте число штук и расход на партию." : " Если это вес одной штуки, выберите «По штукам»."}
        </p>}
        {unpriced && <p className={styles.notice} data-tone="warning">Укажите цену сырья для полного расчёта.</p>}
        {inactive && <p className={styles.negative}>Замените ингредиенты из архива перед сохранением.</p>}
        {monthlyOverhead > 0 && !minutes && <p className={styles.muted}>Чтобы учесть ежемесячные расходы, заполните план партий.</p>}
        <label className={styles.check}><input name="is_active" type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)}/>Карта активна</label>
        {error && <div role="alert" className={styles.notice} data-tone="error">{error}</div>}
        <OperationsSubmitButton className={styles.primary} disabled={Boolean(inactive || !components.length)}><Save size={16}/>{recipe ? "Сохранить карту" : "Создать карту"}</OperationsSubmitButton>
        <p className={styles.muted}>{!components.length ? "Добавьте сырьё, чтобы сохранить карту." : "Остатки изменятся только при подтверждении выпуска."}</p>
      </aside>
    </form>
    {dialog && <ProductionIngredientDialog {...dialog} onCreated={applyIngredient} onClose={() => setDialog(null)}/>}
  </>);
}

function Result({ label, value }: { label: string; value: string }) {
  return <div className={styles.result}><dt>{label}</dt><dd>{value}</dd></div>;
}
