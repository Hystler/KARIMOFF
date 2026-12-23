import type { ProductNutritionItem } from "@/lib/product-nutrition";

const kcal = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
const grams = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

export function PortionNutrition({ items, serving, changed }: {
  items: ProductNutritionItem[]; serving: string | null; changed: boolean;
}) {
  if (items.some(item => item.value === null)) return null;
  return (
    <section aria-label="КБЖУ на порцию" className="mb-4 rounded-xl bg-karimoff-soft px-3 py-2.5">
      <p className="text-xs font-semibold text-karimoff-muted">
        На порцию {serving}{changed ? " · с изменениями" : ""}
      </p>
      <dl className="mt-1.5 grid grid-cols-4 gap-1 text-[13px] tabular-nums" aria-live="polite">
        {items.map(item => <div key={item.key}>
          <dt className="text-xs text-karimoff-muted">{item.key === "calories" ? "ккал" : item.label}</dt>
          <dd className="mt-0.5 font-bold text-karimoff-black">
            {item.value !== null && (item.key === "calories" ? kcal.format(item.value) : `${grams.format(item.value)} г`)}
          </dd>
        </div>)}
      </dl>
    </section>
  );
}
