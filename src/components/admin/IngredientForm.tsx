import type { Ingredient } from "@/lib/ingredients";
import { getIngredientNutritionReference } from "@/lib/ingredient-nutrition";
import { formatUnitCostInput } from "@/lib/format";

type IngredientFormProps = {
  action: (formData: FormData) => void | Promise<void>;
  ingredient?: Ingredient | null;
  submitLabel: string;
};

const units = [
  { value: "g", label: "граммы" },
  { value: "ml", label: "миллилитры" },
  { value: "pcs", label: "штуки" }
];

export function IngredientForm({ action, ingredient, submitLabel }: IngredientFormProps) {
  const reference = ingredient ? getIngredientNutritionReference(ingredient) : undefined;
  const unitCost = ingredient ? formatUnitCostInput(ingredient.cost_per_unit) : "";
  return (
    <form action={action} className="mt-8 grid gap-5 rounded-lg border border-karimoff-line bg-white p-5 shadow-card sm:p-7">
      {ingredient ? <input type="hidden" name="id" value={ingredient.id} /> : null}
      {ingredient ? (
        <>
          <input type="hidden" name="original_package_size" value={ingredient.package_size ?? ""} />
          <input type="hidden" name="original_package_price" value={ingredient.package_price ?? ""} />
          <input type="hidden" name="original_cost_per_unit" value={unitCost} />
        </>
      ) : null}

      <div className="grid gap-5 md:grid-cols-2">
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          Название
          <input name="name" required defaultValue={ingredient?.name ?? ""} className="rounded-lg border border-karimoff-line bg-white px-4 py-3 outline-none transition focus:border-karimoff-orange focus:shadow-[0_0_0_4px_rgba(112,66,211,0.10)]" placeholder="Котлета говяжья" />
        </label>
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          Категория
          <input name="category" defaultValue={ingredient?.category ?? ""} className="rounded-lg border border-karimoff-line bg-white px-4 py-3 outline-none transition focus:border-karimoff-orange" placeholder="Мясо / овощи / соусы" />
        </label>
      </div>

      <div className="grid gap-5 md:grid-cols-5">
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          Единица
          <select name="unit" defaultValue={ingredient?.unit ?? "g"} className="rounded-lg border border-karimoff-line bg-white px-4 py-3 outline-none transition focus:border-karimoff-orange">
            {units.map((unit) => (
              <option key={unit.value} value={unit.value}>
                {unit.label}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          Упаковка
          <input name="package_size" type="number" min="0" step="0.001" defaultValue={ingredient?.package_size ?? ""} className="rounded-lg border border-karimoff-line bg-white px-4 py-3 outline-none transition focus:border-karimoff-orange" placeholder="1000" />
        </label>
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          Цена упаковки
          <input name="package_price" type="number" min="0" step="any" defaultValue={ingredient?.package_price ?? ""} className="rounded-lg border border-karimoff-line bg-white px-4 py-3 outline-none transition focus:border-karimoff-orange" placeholder="500" />
        </label>
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          ₽ за единицу
          <input name="cost_per_unit" type="number" min="0" step="any" defaultValue={unitCost} className="rounded-lg border border-karimoff-line bg-white px-4 py-3 outline-none transition focus:border-karimoff-orange" placeholder="Авто из упаковки" />
        </label>
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          Отходы, %
          <input name="waste_percent" type="number" min="0" max="95" step="0.1" defaultValue={ingredient?.waste_percent ?? 0} className="rounded-lg border border-karimoff-line bg-white px-4 py-3 outline-none transition focus:border-karimoff-orange" placeholder="0" />
        </label>
      </div>

      <p className="-mt-2 text-sm leading-6 text-karimoff-muted">
        Если заполнены размер и цена упаковки, себестоимость за единицу рассчитается автоматически. Отходы учитывают несъедобную или технологически потерянную часть: например, кочерыжку, обрезь или ужарку.
      </p>

      <fieldset className="grid gap-4 rounded-lg border border-karimoff-line p-4">
        <legend className="px-2 text-sm font-bold text-karimoff-black">КБЖУ ингредиента</legend>
        <p className="text-sm text-karimoff-muted">Укажите значения на 100 г, на 100 мл или на одну штуку в зависимости от единицы учёта.</p>
        {reference ? <p className="text-sm leading-6 text-karimoff-muted">
          Пока значения не заполнены, в расчёте используются справочные данные на 100 г: {reference.calories_kcal} ккал;
          белки {reference.proteins_g} г; жиры {reference.fats_g} г; углеводы {reference.carbohydrates_g} г.
          {" "}<a href={reference.sourceUrl} target="_blank" rel="noreferrer" className="underline">Источник: {reference.sourceName}</a>.
          {" "}Данные ориентировочные. Значения с упаковки имеют приоритет.
        </p> : null}
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {[
            ["calories_kcal", "Ккал", ingredient?.calories_kcal],
            ["proteins_g", "Белки, г", ingredient?.proteins_g],
            ["fats_g", "Жиры, г", ingredient?.fats_g],
            ["carbohydrates_g", "Углеводы, г", ingredient?.carbohydrates_g]
          ].map(([name, label, value]) => (
            <label key={String(name)} className="grid gap-2 text-sm font-semibold text-karimoff-black">
              {String(label)}
              <input
                name={String(name)}
                type="number"
                min="0"
                step="any"
                defaultValue={value ?? ""}
                className="rounded-lg border border-karimoff-line bg-white px-4 py-3 outline-none transition focus:border-karimoff-orange"
              />
            </label>
          ))}
        </div>
        <p className="text-xs font-medium leading-5 text-karimoff-muted">
          Для граммов и миллилитров указывайте значения на 100 г/мл, для штучного ингредиента — на 1 штуку. Заполните весь блок; товар посчитает КБЖУ автоматически по своей рецептуре.
        </p>
      </fieldset>

      <div className="grid gap-5 md:grid-cols-2">
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          Порядок
          <input name="sort_order" type="number" min="0" step="1" defaultValue={ingredient?.sort_order ?? 100} className="rounded-lg border border-karimoff-line bg-white px-4 py-3 outline-none transition focus:border-karimoff-orange" />
        </label>
        <label className="flex items-center gap-3 self-end rounded-lg border border-karimoff-line px-4 py-3 text-sm font-semibold text-karimoff-black">
          <input name="is_active" type="checkbox" defaultChecked={ingredient?.is_active ?? true} className="h-5 w-5 accent-karimoff-orange" />
          Активен
        </label>
      </div>

      <button
        type="submit"
        className="min-h-12 w-full rounded-full border border-karimoff-orange bg-karimoff-orange px-6 py-3 text-sm font-bold text-white shadow-[0_14px_30px_rgba(112,66,211,0.2)] transition hover:-translate-y-0.5 hover:bg-[#5d31b6] active:translate-y-0 sm:w-fit"
      >
        {submitLabel}
      </button>
    </form>
  );
}
