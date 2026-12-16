"use client";

import { type FormEvent, useEffect, useId, useRef, useState, useTransition } from "react";
import { createProductionIngredientAction } from "@/app/admin/production/ingredient-actions";
import type { Ingredient } from "@/lib/ingredients";
import styles from "./ProductionIngredientDialog.module.css";

const unitLabels = { kg: "кг", g: "г", l: "л", ml: "мл", pcs: "шт." };
type Unit = keyof typeof unitLabels;
const rubles = new Intl.NumberFormat("ru-RU", { maximumSignificantDigits: 8 });

function purchaseBase(unit: Unit) {
  if (unit === "g" || unit === "kg") return "kg";
  if (unit === "ml" || unit === "l") return "l";
  return "pcs";
}

function decimal(value: string) {
  return /^\d+(?:[.,]\d+)?$/.test(value.trim()) ? Number(value.trim().replace(",", ".")) : NaN;
}

type Props = {
  kind: "raw" | "output";
  initialName?: string;
  existing?: Ingredient;
  onCreated: (ingredient: Ingredient) => void;
  onClose: () => void;
};

export function ProductionIngredientDialog({ kind, initialName, existing, onCreated, onClose }: Props) {
  const raw = kind === "raw";
  const dialog = useRef<HTMLDialogElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const priceInput = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [packageMode, setPackageMode] = useState(false);
  const [unit, setUnit] = useState<Unit>(raw ? purchaseBase(existing?.unit ?? "g") : "g");
  const [quantity, setQuantity] = useState("");
  const [price, setPrice] = useState("");

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const previousFocus = document.activeElement;
    element.showModal();
    (nameInput.current ?? priceInput.current)?.focus();
    return () => {
      element.close();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, []);

  const base = purchaseBase(unit);
  const allUnits: Unit[] = raw ? (packageMode ? ["g", "kg", "ml", "l", "pcs"] : ["kg", "l", "pcs"]) : ["g", "ml", "pcs"];
  const units = existing ? allUnits.filter((option) => purchaseBase(option) === purchaseBase(existing.unit)) : allUnits;
  const comparisonSize = decimal(quantity) / (unit === "g" || unit === "ml" ? 1000 : 1);
  const comparisonPrice = decimal(price) / comparisonSize;
  const title = existing ? "Закупочная цена" : raw ? "Создать сырьё" : "Создать заготовку";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    data.set("kind", kind);
    if (existing) data.set("existing_id", existing.id);
    data.set("price_mode", packageMode ? "package" : "unit");
    setError("");

    startTransition(async () => {
      let result;
      try {
        result = await createProductionIngredientAction(data);
      } catch {
        setError("Не удалось сохранить ингредиент. Попробуйте ещё раз.");
        return;
      }
      if ("error" in result) {
        setError(result.error);
        return;
      }
      onCreated(result.ingredient);
      onClose();
    });
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      className={styles.dialog}
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onClose();
      }}
    >
      <form onSubmit={submit} aria-busy={pending} className={styles.form}>
        <header>
          <h2 id={titleId}>{title}</h2>
          <p id={descriptionId}>{existing ? existing.name : "Позиция сразу появится в ингредиентах. Остатки не изменятся."}</p>
        </header>

        <fieldset disabled={pending} className={styles.fields}>
          {!existing && <label className={styles.field}>
            Название
            <input ref={nameInput} name="name" defaultValue={initialName} required minLength={2} maxLength={120} />
          </label>}

          {raw && (
            <label className={styles.field}>
              Как указать цену
              <select name="price_mode" value={packageMode ? "package" : "unit"} onChange={(event) => {
                const nextPackageMode = event.target.value === "package";
                setPackageMode(nextPackageMode);
                setPrice("");
                if (!nextPackageMode) setUnit(base);
              }}>
                <option value="unit">За кг, л или шт.</option>
                <option value="package">За упаковку</option>
              </select>
            </label>
          )}
          <div className={packageMode ? styles.packageFields : styles.fields}>
            {raw && packageMode && (
              <label className={styles.field}>
                Количество в упаковке
                <input name="quantity" inputMode="decimal" required value={quantity} onChange={(event) => setQuantity(event.target.value)} />
              </label>
            )}
            <label className={styles.field}>
              {raw ? "Единица закупки" : "Единица складского учёта"}
              <select name="unit" value={unit} onChange={(event) => setUnit(event.target.value as Unit)}>
                {units.map((value) => <option key={value} value={value}>{unitLabels[value]}</option>)}
              </select>
            </label>
          </div>

          {raw ? (
            <>
              <label className={styles.field}>
                {packageMode ? "Цена за упаковку, ₽" : `Цена за 1 ${unitLabels[unit]}, ₽`}
                <input ref={priceInput} name="price" inputMode="decimal" required value={price} onChange={(event) => setPrice(event.target.value)} />
              </label>
              {packageMode && Number.isFinite(comparisonPrice) && comparisonPrice > 0 && (
                <output className={styles.preview}>{rubles.format(comparisonPrice)} ₽ за 1 {unitLabels[base]}</output>
              )}
            </>
          ) : <p>Себестоимость рассчитается после проведения выпуска.</p>}
        </fieldset>

        {error && <p className={styles.error} role="alert">{error}</p>}
        <footer className={styles.footer}>
          <button className={styles.cancel} type="button" disabled={pending} onClick={onClose}>Отмена</button>
          <button className={styles.primary} type="submit" disabled={pending}>
            {pending ? "Сохранение…" : existing ? "Сохранить цену" : title}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
