"use client";

import { Check, RefreshCw, TriangleAlert } from "lucide-react";
import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { formatNumber, formatRub } from "@/lib/format";
import type { ProductionRecipeView } from "@/lib/production";
import { productionUnitLabels, toBaseProductionQuantity } from "@/lib/production-calculations";
import { OperationsSubmitButton } from "./OperationsSubmitButton";
import styles from "./ProductionWorkspace.module.css";

type RunProps = {
  action: (error: string, formData: FormData) => Promise<string>;
  recipes: ProductionRecipeView[];
  initialId?: string;
};

export function ProductionRunForm({ action, recipes, initialId }: RunProps) {
  const [id, setId] = useState(initialId ?? "");
  const recipe = recipes.find((item) => item.id === id);
  return (
    <section className={styles.section} aria-labelledby="production-run-heading">
      <h2 id="production-run-heading">Зафиксировать выпуск</h2>
      <label className={styles.field}>
        Что приготовили?
        <select value={recipe?.id ?? ""} onChange={(event) => setId(event.target.value)}>
          <option value="" disabled>Выберите карту заготовки</option>
          {recipes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      {recipe && <RunDetails key={recipe.id} recipe={recipe} action={action}/>}
    </section>
  );
}

function RunDetails({ recipe, action }: { recipe: ProductionRecipeView; action: RunProps["action"] }) {
  const [error, submit, pending] = useActionState(action, "");
  const [batches, setBatches] = useState("1");
  const [customOutput, setCustomOutput] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [review, setReview] = useState(false);
  const router = useRouter();
  const count = Number(batches);
  const expected = Number((recipe.output_quantity * count).toFixed(6));
  const output = customOutput ?? (expected > 0 ? String(expected) : "");
  const unit = productionUnitLabels[recipe.output_unit];
  const rows = recipe.components.map((item) => {
    const required = toBaseProductionQuantity(item.quantity, item.unit) * count;
    return { ...item, required, missing: Number((required - item.stock).toFixed(8)) };
  });
  const shortage = rows.some((item) => item.missing > 0);
  const valid = count > 0 && count <= 1000 && Number(output) > 0 && !shortage && rows.length > 0 && recipe.output_ingredient.is_active;
  const cost = recipe.metrics.totalCost * count;
  const portions = recipe.portions_per_batch;
  const expectedPieces = portions ? portions * count : null;
  const unpriced = rows.some((item) => item.ingredient.cost_per_unit <= 0);
  return (
    <form className={styles.stack} action={submit} onSubmit={(event) => {
      if (!review || !valid || pending) {
        event.preventDefault();
        if (valid) setReview(true);
      }
    }}>
      <input type="hidden" name="recipe_id" value={recipe.id}/>
      <div className={styles.formGrid}>
        <label className={styles.field}>
          Сколько партий приготовили?
          <input name="batch_count" required type="number" min="0.001" max="1000" step="0.001" value={batches} readOnly={review}
            onChange={(event) => { setBatches(event.target.value); setCustomOutput(null); }}/>
          <small>Одна партия · {portions && <>{formatNumber(portions)} шт. × {formatNumber(recipe.output_quantity / portions, 6)} {unit} = </>}{formatNumber(recipe.output_quantity, 6)} {unit}</small>
        </label>
        <label className={styles.field}>
          Сколько получилось всего, {unit}
          <input name="output_quantity" required type="number" min="0.000001" step="any" value={output} readOnly={review}
            onChange={(event) => setCustomOutput(event.target.value)}/>
          <small>По плану {expectedPieces ? formatNumber(expectedPieces, 3) + " шт. · " : ""}{formatNumber(expected, 6)} {unit}. Впишите фактический выход.</small>
        </label>
      </div>
      <div className={styles.preview} aria-live="polite">
        <h3>Изменения на складе</h3>
        <p className={styles.muted}>Спишем сырьё по карте</p>
        {rows.map((item) => {
          const label = productionUnitLabels[item.ingredient.unit];
          return <div key={item.id} className={styles.row}>
            <span>{item.ingredient.name}<small className={styles.subline}>На складе {formatNumber(item.stock, 6)} {label}{item.ingredient.cost_per_unit > 0 ? " · спишем на " + formatRub(item.required * item.ingredient.cost_per_unit, 2) : " · нет цены"}</small></span>
            <strong>−{formatNumber(item.required, 6)} {label}
              {item.missing > 0 && <small className={styles.negative}>Не хватает {formatNumber(item.missing, 6)} {label}</small>}
            </strong>
          </div>;
        })}
        <div className={styles.divider}/>
        <div className={styles.row}><span>Добавим · {recipe.output_ingredient.name}</span><strong className={styles.positive}>+{formatNumber(Number(output), 6)} {unit}</strong></div>
        {unpriced ? <p className={styles.notice} data-tone="warning">У части сырья нет цены. Себестоимость выпуска будет занижена.</p> : <>
          <div className={styles.row}><span>Себестоимость выпуска</span><strong>{formatRub(cost, 2)}</strong></div>
          {expectedPieces !== null && expectedPieces > 0 && Number(output) === expected && <div className={styles.row}><span>За 1 шт. по карте</span><strong>{formatRub(cost / expectedPieces, 2)}</strong></div>}
          {Number(output) > 0 && !portions && <div className={styles.row}><span>Себестоимость за 1 {unit}</span><strong>{formatRub(cost / Number(output), 4)}</strong></div>}
          {portions && Number(output) > 0 && expected !== Number(output) && <div className={styles.row}><span>За 100 {recipe.output_ingredient.unit === "g" ? "г" : "мл"} по факту</span><strong>{formatRub(100 * cost / toBaseProductionQuantity(Number(output), recipe.output_unit), 2)}</strong></div>}
        </>}
      </div>
      {shortage && <div className={styles.notice} data-tone="warning">
        <TriangleAlert size={18}/><span>Сырья не хватает. Уменьшите число партий или обновите остатки после поступления.</span>
        <button type="button" className={styles.button} onClick={() => {setReview(false); router.refresh();}}><RefreshCw size={15}/>Обновить остатки</button>
      </div>}
      {(!rows.length || !recipe.output_ingredient.is_active) && <p role="alert" className={styles.negative}>Проверьте состав карты и доступность готовой заготовки.</p>}
      <label className={styles.field}>Комментарий к выпуску
        <input name="notes" value={notes} onChange={(event) => setNotes(event.target.value)} readOnly={review} maxLength={1000} placeholder="Например, номер партии или смена"/>
      </label>
      {error && <div role="alert" className={styles.notice} data-tone="error">{error}</div>}
      {review && valid && <strong>После подтверждения изменятся остатки и средняя себестоимость заготовки на складе.</strong>}
      <div className={styles.buttons}>
        {review && <button type="button" className={styles.button} disabled={pending} onClick={() => setReview(false)}>Изменить</button>}
        <OperationsSubmitButton className={styles.primary} disabled={!valid || pending}>
          {review ? <><Check size={17}/>Подтвердить выпуск</> : "Проверить выпуск"}
        </OperationsSubmitButton>
      </div>
    </form>
  );
}
