"use client";

import { Fragment, useState, useTransition, type FormEvent, type ReactNode } from "react";
import {
  addProductIngredientAction,
  deleteProductIngredientAction,
  updateProductIngredientAction
} from "@/app/admin/products/composition-actions";
import type { Ingredient } from "@/lib/ingredients";
import {
  convertProductionQuantity,
  productionUnitFamily,
  productionUnitLabels,
  productionUnits,
  type ProductionUnit
} from "@/lib/production-calculations";

export function ProductCompositionForm({ children, className, create = false }: { children: ReactNode; className: string; create?: boolean }) {
  const action = create ? addProductIngredientAction : updateProductIngredientAction;
  const [result, setResult] = useState<Awaited<ReturnType<typeof action>> | null>(null);
  const [dirty, setDirty] = useState(false);
  const [revision, setRevision] = useState(0);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const nativeEvent = event.nativeEvent as SubmitEvent;
    const data = new FormData(event.currentTarget, nativeEvent.submitter);
    const submitAction = data.has("delete_ingredient") ? deleteProductIngredientAction : action;
    startTransition(async () => {
      const next = await submitAction(data);
      setResult(next);
      if (next.ok) {
        setDirty(false);
        if (create) setRevision((current) => current + 1);
      }
    });
  }

  return (
    <form onSubmit={submit} onChange={() => setDirty(true)} aria-busy={pending} className={className}>
      <Fragment key={revision}>{children}</Fragment>
      <p role={result?.ok === false && !pending ? "alert" : "status"} className={`col-span-full text-xs font-semibold empty:hidden ${result?.ok === false ? "text-red-700" : "text-karimoff-muted"}`}>
        {pending ? "Сохраняется…" : result?.ok === false ? result.message : dirty ? "Есть несохранённые правки строки" : result?.ok ? "Состав сохранён" : ""}
      </p>
    </form>
  );
}

export function ProductCompositionIngredient({ ingredients, initialId }: { ingredients: Pick<Ingredient, "id" | "name" | "unit" | "cost_per_unit">[]; initialId?: string }) {
  const [id, setId] = useState(initialId ?? "");
  const ingredient = ingredients.find((option) => option.id === id);
  const [inputUnit, setInputUnit] = useState<ProductionUnit | "">(ingredient?.unit ?? "");
  const units = ingredient ? productionUnits.filter((unit) => productionUnitFamily(unit) === productionUnitFamily(ingredient.unit)) : [];

  function selectUnit(form: HTMLFormElement | null, next: ProductionUnit | "") {
    for (const field of ["quantity", "extra_quantity"]) {
      const input = form?.elements.namedItem(field);
      if (!(input instanceof HTMLInputElement) || input.value === "") continue;
      if (inputUnit && next && productionUnitFamily(inputUnit) === productionUnitFamily(next)) {
        input.value = String(convertProductionQuantity(input.valueAsNumber, inputUnit, next));
      } else {
        // No conversion factor can safely turn pieces into weight or volume.
        input.value = "";
      }
    }
    setInputUnit(next);
  }

  const selectClass = "rounded-lg border border-karimoff-line bg-white px-3 py-2 text-sm text-karimoff-black outline-none focus:border-karimoff-orange";
  const money = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2, style: "currency", currency: "RUB" });
  return (
    <>
      <label className="grid gap-2 text-xs font-bold text-karimoff-muted">
        {initialId ? "Ингредиент" : "Добавить ингредиент"}
        <select name="ingredient_id" className={selectClass} required value={id} onChange={(event) => {
          const nextId = event.target.value;
          setId(nextId);
          selectUnit(event.target.form, ingredients.find((option) => option.id === nextId)?.unit ?? "");
        }}>
          {!initialId ? <option value="">Выберите</option> : null}
          {ingredients.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name} — {money.format(option.cost_per_unit)} / {productionUnitLabels[option.unit]}
            </option>
          ))}
        </select>
      </label>
      <label className="order-2 grid gap-2 text-xs font-bold text-karimoff-muted">
        Ед.
        <select name="unit" className={selectClass} required value={inputUnit} onChange={(event) => selectUnit(event.target.form, event.target.value as ProductionUnit)}>
          {!units.length ? <option value="">—</option> : null}
          {units.map((unit) => <option key={unit} value={unit}>{productionUnitLabels[unit]}</option>)}
        </select>
      </label>
    </>
  );
}
