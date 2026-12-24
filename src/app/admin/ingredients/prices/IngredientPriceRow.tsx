"use client";

import { useActionState, useState, type ChangeEvent } from "react";
import type { Ingredient } from "@/lib/ingredients";
import { formatUnitCostInput } from "@/lib/format";
import { productionUnitLabels } from "@/lib/production-calculations";
import { updateIngredientPriceAction } from "../actions";

const priceFields = ["package_size", "package_price", "cost_per_unit"] as const;
type Field = (typeof priceFields)[number] | "waste_percent";
type SaveResult = Awaited<ReturnType<typeof updateIngredientPriceAction>>;

const costFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 4 });

export function IngredientPriceRow({ ingredient }: { ingredient: Ingredient }) {
  const [draft, setDraft] = useState<Partial<Record<Field, string>>>({});
  const [result, save, pending] = useActionState(async (_previous: SaveResult | null, data: FormData) => {
    if (priceFields.some((field) => field in draft)) data.set("prices_changed", "1");
    if ("waste_percent" in draft) data.set("waste_changed", "1");
    const result = await updateIngredientPriceAction(data);
    if (result.ok) setDraft({});
    return result;
  }, null);

  const dirty = Object.keys(draft).length > 0;
  const saved = result?.ok && !dirty;
  const unit = productionUnitLabels[ingredient.unit];
  const packageEntered = Number(draft.package_size ?? ingredient.package_size) > 0
    && Number(draft.package_price ?? ingredient.package_price) > 0;

  function input(field: Field, fallback: string | number) {
    return {
      name: field,
      value: draft[field] ?? fallback,
      readOnly: pending || (field === "cost_per_unit" && packageEntered),
      onChange: (event: ChangeEvent<HTMLInputElement>) => {
        const value = event.target.value;
        setDraft((current) => {
          const next = { ...current };
          if (value === String(fallback)) delete next[field];
          else next[field] = value;
          return next;
        });
      }
    };
  }

  const inputClass = "w-full rounded-lg border border-karimoff-line bg-white px-3 py-2.5 text-sm font-semibold text-karimoff-black outline-none transition focus:border-karimoff-orange focus:ring-2 focus:ring-karimoff-orange/20";
  return (
    <form action={save} className={`grid gap-3 px-4 py-3 transition sm:grid-cols-2 xl:grid-cols-[minmax(144px,1.2fr)_123px_126px_139px_94px_118px] xl:items-start ${saved ? "bg-[var(--admin-success-bg)]" : "hover:bg-[var(--admin-surface-raised)]"}`}>
      <input type="hidden" name="id" value={ingredient.id} />
      <div className="self-center">
        <p className="font-bold text-karimoff-black">{ingredient.name}</p>
        <p className="mt-1 text-xs text-karimoff-muted">{ingredient.category ?? "Без категории"} · {unit}</p>
      </div>
      <label className="grid gap-1.5 text-xs font-bold text-karimoff-muted">
        <span className="xl:sr-only">Размер упаковки</span>
        <span className="relative">
          <input {...input("package_size", ingredient.package_size ?? "")} type="number" min="0.001" step="any" placeholder="1000" className={`${inputClass} pr-11`} />
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs">{unit}</span>
        </span>
      </label>
      <label className="grid gap-1.5 text-xs font-bold text-karimoff-muted">
        <span className="xl:sr-only">Цена упаковки</span>
        <span className="relative">
          <input {...input("package_price", ingredient.package_price ?? "")} type="number" min="0.01" step="any" placeholder="500" className={`${inputClass} pr-9`} />
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs">₽</span>
        </span>
      </label>
      <label className="grid gap-1.5 text-xs font-bold text-karimoff-muted">
        <span className="xl:sr-only">Стоимость за 1 {unit}</span>
        <span className="relative">
          <input {...input("cost_per_unit", ingredient.cost_per_unit > 0 ? formatUnitCostInput(ingredient.cost_per_unit) : "")} type="number" min="0" step="any" placeholder="Рассчитается" className={`${inputClass} pr-9`} />
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs">₽</span>
        </span>
        {ingredient.cost_per_unit > 0 ? <span className="font-medium">Сейчас: {costFormat.format(ingredient.cost_per_unit)} ₽</span> : null}
      </label>
      <label className="grid gap-1.5 text-xs font-bold text-karimoff-muted">
        <span className="xl:sr-only">Отходы, %</span>
        <input {...input("waste_percent", ingredient.waste_percent)} type="number" min="0" max="95" step="0.1" className={inputClass} />
      </label>
      <div className="grid gap-1.5">
        <button type="submit" disabled={pending} className="admin-primary-button min-h-11 whitespace-nowrap !px-2">
          {pending ? "Сохраняется…" : saved ? "Сохранено" : "Сохранить"}
        </button>
        {dirty ? <p className="text-xs text-karimoff-muted">Есть правки</p> : null}
        {saved ? <span role="status" className="sr-only">Цена сохранена</span> : null}
      </div>
      {result?.ok === false ? <p role="alert" className="col-span-full text-sm font-medium text-[var(--admin-danger-text)]">{result.message}</p> : null}
    </form>
  );
}
