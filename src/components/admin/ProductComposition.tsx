import { ConfirmSubmitButton } from "@/components/admin/ConfirmSubmitButton";
import {
  addProductIngredientAction,
  deleteProductIngredientAction,
  updateProductIngredientAction
} from "@/app/admin/products/composition-actions";
import type { Ingredient, ProductFoodCost } from "@/lib/ingredients";
import { formatNutritionUnit } from "@/lib/ingredient-nutrition-display";
import { formatNumber } from "@/lib/format";

type ProductCompositionProps = {
  productId: string;
  productPrice: number;
  ingredients: Ingredient[];
  foodCost: ProductFoodCost;
};

function formatMoney(value: number | null) {
  if (value === null) {
    return "не задан";
  }

  return `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(value)} ₽`;
}

function formatPercent(value: number | null) {
  if (value === null) {
    return "не задан";
  }

  return `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 }).format(value)}%`;
}

export function ProductComposition({ productId, productPrice, ingredients, foodCost }: ProductCompositionProps) {
  const activeIngredients = ingredients.filter((ingredient) => ingredient.is_active);

  return (
    <section className="mt-8 rounded-lg border border-karimoff-line bg-white p-5 shadow-card sm:p-7">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-karimoff-orange">Состав</p>
          <h2 className="mt-2 text-2xl font-black leading-tight text-karimoff-black">Состав и себестоимость</h2>
        </div>
        <div className="grid gap-1 rounded-lg bg-karimoff-soft px-4 py-3 text-sm">
          <span className="font-semibold text-karimoff-muted">Себестоимость блюда</span>
          <span className="admin-number text-xl font-black text-karimoff-orange">{formatMoney(foodCost.food_cost)}</span>
          <span className="font-bold text-karimoff-black">{formatPercent(foodCost.food_cost_percent)} от цены {formatMoney(productPrice)}</span>
        </div>
      </div>

      {foodCost.missing_price_ingredients.length ? (
        <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold leading-6 text-amber-800">
          Итоговая себестоимость пока неполная. Заполните цены: {foodCost.missing_price_ingredients.join(", ")}.
        </div>
      ) : null}

      <div className="mt-5 rounded-lg border border-karimoff-line bg-karimoff-cream p-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-black text-karimoff-black">КБЖУ на порцию</p>
            <p className="mt-1 text-xs leading-5 text-karimoff-muted">Автоматически из количества ингредиентов в рецептуре.</p>
          </div>
          {!foodCost.nutrition.available ? <strong className="text-sm text-amber-700">Данные уточняются</strong> : null}
        </div>
        {foodCost.nutrition.available ? (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {foodCost.nutrition.items.map((item) => (
              <div key={item.key} className="rounded-lg border border-karimoff-line bg-white px-3 py-3">
                <span className="block text-xs font-semibold text-karimoff-muted">{item.label}</span>
                <strong className="mt-1 block text-base font-black text-karimoff-black">
                  {new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 }).format(item.value ?? 0)} {item.unit}
                </strong>
              </div>
            ))}
          </div>
        ) : foodCost.nutrition.missingIngredients.length ? (
          <p className="mt-3 text-xs font-semibold leading-5 text-amber-700">
            Заполните КБЖУ ингредиентов: {foodCost.nutrition.missingIngredients.join(", ")}.
          </p>
        ) : null}
      </div>

      {foodCost.lines.length === 0 ? (
        <div className="mt-6 rounded-lg border border-dashed border-karimoff-line bg-karimoff-cream p-5 text-sm leading-6 text-karimoff-muted">
          Состав не задан. Добавьте ингредиенты, чтобы увидеть себестоимость товара.
        </div>
      ) : (
        <div className="mt-6 grid gap-3">
          {foodCost.lines.map((line) => (
            <form key={line.id} action={updateProductIngredientAction} className="grid gap-3 rounded-lg border border-karimoff-line p-4 grid-cols-1 sm:grid-cols-[1fr_104px_84px_92px] sm:items-end xl:grid-cols-[1.2fr_0.45fr_0.35fr_0.35fr_auto]">
              <input type="hidden" name="id" value={line.id} />
              <input type="hidden" name="product_id" value={productId} />
              <label className="grid gap-2 text-xs font-bold text-karimoff-muted">
                Ингредиент
                <select name="ingredient_id" defaultValue={line.ingredient_id} className="rounded-lg border border-karimoff-line bg-white px-3 py-2 text-sm text-karimoff-black outline-none focus:border-karimoff-orange">
                  {ingredients.map((ingredient) => (
                    <option key={ingredient.id} value={ingredient.id}>
                      {ingredient.name} — {formatMoney(ingredient.cost_per_unit)} / {formatNutritionUnit(ingredient.unit)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-2 text-xs font-bold text-karimoff-muted">
                {line.quantity === 0 && line.is_extra_available ? "Только доп" : "В порции"}
                <input name="quantity" type="number" min="0" step="0.001" defaultValue={line.quantity} className="rounded-lg border border-karimoff-line bg-white px-3 py-2 text-sm text-karimoff-black outline-none focus:border-karimoff-orange" />
              </label>
              <label className="grid gap-2 text-xs font-bold text-karimoff-muted">
                Ед.
                <select name="unit" defaultValue={line.unit} className="rounded-lg border border-karimoff-line bg-white px-3 py-2 text-sm text-karimoff-black outline-none focus:border-karimoff-orange">
                  <option value="g">г</option>
                  <option value="ml">мл</option>
                  <option value="pcs">шт.</option>
                </select>
              </label>
              <label className="grid gap-2 text-xs font-bold text-karimoff-muted">
                Порядок
                <input name="sort_order" type="number" min="0" step="1" defaultValue={line.sort_order} className="rounded-lg border border-karimoff-line bg-white px-3 py-2 text-sm text-karimoff-black outline-none focus:border-karimoff-orange" />
              </label>
              <div className="col-span-full flex flex-wrap items-center gap-2 xl:col-auto">
                <span className="rounded-full bg-karimoff-orange/10 px-3 py-2 text-xs font-black text-karimoff-orange">
                  {formatMoney(line.line_cost)}
                </span>
                <button type="submit" className="rounded-full border border-karimoff-orange bg-karimoff-orange px-3 py-2 text-xs font-bold text-white transition hover:bg-[#5d31b6]">
                  Сохранить
                </button>
                <ConfirmSubmitButton
                  formAction={deleteProductIngredientAction}
                  message={`Удалить ингредиент «${line.ingredient_name}» из состава?`}
                  className="rounded-full border border-red-200 px-3 py-2 text-xs font-bold text-red-600 transition hover:bg-red-50"
                >
                  Удалить
                </ConfirmSubmitButton>
              </div>
              {line.waste_percent > 0 ? (
                <p className="text-xs font-semibold leading-5 text-amber-700 col-span-full">
                  Отходы {line.waste_percent}%. Для {formatNumber(line.quantity, 3)} {formatNutritionUnit(line.unit)} чистого продукта нужно {formatNumber(line.gross_quantity, 3)} {formatNutritionUnit(line.unit)} сырья.
                </p>
              ) : null}
              <fieldset className="admin-inset-surface grid gap-3 rounded-lg border border-karimoff-line p-4 col-span-full sm:grid-cols-2 md:grid-cols-[auto_auto_repeat(3,minmax(0,1fr))] xl:grid-cols-5">
                <legend className="px-2 text-xs font-black text-karimoff-black">Настройка для гостя</legend>
                <label className="flex items-center gap-2 text-xs font-bold text-karimoff-muted">
                  <input type="checkbox" name="is_removable" defaultChecked={line.is_removable} className="h-5 w-5 accent-karimoff-orange" />
                  Можно убрать
                </label>
                <label className="flex items-center gap-2 text-xs font-bold text-karimoff-muted">
                  <input type="checkbox" name="is_extra_available" defaultChecked={line.is_extra_available} className="h-5 w-5 accent-karimoff-orange" />
                  Можно добавить
                </label>
                <label className="grid gap-1 text-xs font-bold text-karimoff-muted">
                  Порция добавки
                  <input name="extra_quantity" type="number" min="0" step="0.001" defaultValue={line.extra_quantity} className="rounded-lg border border-karimoff-line bg-white px-3 py-2 text-sm text-karimoff-black" />
                </label>
                <label className="grid gap-1 text-xs font-bold text-karimoff-muted">
                  Доплата, ₽
                  <input name="extra_price" type="number" min="0" step="0.01" defaultValue={line.extra_price} className="rounded-lg border border-karimoff-line bg-white px-3 py-2 text-sm text-karimoff-black" />
                </label>
                <label className="grid gap-1 text-xs font-bold text-karimoff-muted">
                  Максимум порций
                  <input name="max_extra_quantity" type="number" min="1" max="10" step="1" defaultValue={line.max_extra_quantity} className="rounded-lg border border-karimoff-line bg-white px-3 py-2 text-sm text-karimoff-black" />
                </label>
              </fieldset>
              <fieldset className="grid gap-3 rounded-lg border border-karimoff-line bg-white p-4 sm:grid-cols-2 col-span-full lg:grid-cols-6">
                <legend className="px-2 text-xs font-black text-karimoff-black">Техкарта для кухни</legend>
                <label className="grid gap-1 text-xs font-bold text-karimoff-muted sm:col-span-2 lg:col-span-3">
                  Шаг приготовления
                  <textarea name="preparation_step" rows={2} maxLength={500} defaultValue={line.preparation_step ?? ""} className="resize-y rounded-lg border border-karimoff-line bg-white px-3 py-2 text-sm leading-5 text-karimoff-black" placeholder="Что сделать с ингредиентом" />
                </label>
                <label className="grid gap-1 text-xs font-bold text-karimoff-muted sm:col-span-2 lg:col-span-3">
                  Важная заметка
                  <textarea name="preparation_note" rows={2} maxLength={500} defaultValue={line.preparation_note ?? ""} className="resize-y rounded-lg border border-karimoff-line bg-white px-3 py-2 text-sm leading-5 text-karimoff-black" placeholder="Температура, порядок или контроль качества" />
                </label>
                <label className="grid gap-1 text-xs font-bold text-karimoff-muted lg:col-span-2">
                  Станция
                  <select name="station" defaultValue={line.station ?? ""} className="rounded-lg border border-karimoff-line bg-white px-3 py-2 text-sm text-karimoff-black">
                    <option value="">Не указана</option>
                    <option value="grill">Гриль</option>
                    <option value="fryer">Фритюр</option>
                    <option value="assembly">Сборка</option>
                    <option value="drinks">Напитки</option>
                    <option value="packing">Упаковка</option>
                  </select>
                </label>
                <label className="grid gap-1 text-xs font-bold text-karimoff-muted lg:col-span-2">
                  Время, сек.
                  <input name="preparation_time_seconds" type="number" min="0" max="14400" step="1" defaultValue={line.preparation_time_seconds ?? 0} className="rounded-lg border border-karimoff-line bg-white px-3 py-2 text-sm text-karimoff-black" />
                </label>
                <label className="grid gap-1 text-xs font-bold text-karimoff-muted sm:col-span-2 lg:col-span-2">
                  Фото этапа, URL
                  <input name="preparation_image_url" type="url" defaultValue={line.preparation_image_url ?? ""} className="rounded-lg border border-karimoff-line bg-white px-3 py-2 text-sm text-karimoff-black" placeholder="https://…" />
                </label>
              </fieldset>
            </form>
          ))}
        </div>
      )}

      <form action={addProductIngredientAction} className="mt-6 grid gap-3 rounded-lg border border-karimoff-orange/20 bg-karimoff-orange/5 p-4 grid-cols-1 sm:grid-cols-[1fr_104px_84px_92px] sm:items-end xl:grid-cols-[1.2fr_0.45fr_0.35fr_0.35fr_auto]">
        <input type="hidden" name="product_id" value={productId} />
        <label className="grid gap-2 text-xs font-bold text-karimoff-muted">
          Добавить ингредиент
          <select name="ingredient_id" required className="rounded-lg border border-karimoff-line bg-white px-3 py-2 text-sm text-karimoff-black outline-none focus:border-karimoff-orange">
            <option value="">Выберите</option>
            {activeIngredients.map((ingredient) => (
              <option key={ingredient.id} value={ingredient.id}>
                {ingredient.name} — {formatMoney(ingredient.cost_per_unit)} / {formatNutritionUnit(ingredient.unit)}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-2 text-xs font-bold text-karimoff-muted">
          Количество
          <input name="quantity" required type="number" min="0" step="0.001" className="rounded-lg border border-karimoff-line bg-white px-3 py-2 text-sm text-karimoff-black outline-none focus:border-karimoff-orange" placeholder="0 — только доп" />
        </label>
        <label className="grid gap-2 text-xs font-bold text-karimoff-muted">
          Ед.
          <select name="unit" defaultValue="g" className="rounded-lg border border-karimoff-line bg-white px-3 py-2 text-sm text-karimoff-black outline-none focus:border-karimoff-orange">
            <option value="g">г</option>
            <option value="ml">мл</option>
            <option value="pcs">шт.</option>
          </select>
        </label>
        <label className="grid gap-2 text-xs font-bold text-karimoff-muted">
          Порядок
          <input name="sort_order" type="number" min="0" step="1" defaultValue={100} className="rounded-lg border border-karimoff-line bg-white px-3 py-2 text-sm text-karimoff-black outline-none focus:border-karimoff-orange" />
        </label>
        <button type="submit" className="col-span-full justify-self-start rounded-full border border-karimoff-orange bg-karimoff-orange px-5 py-3 text-sm font-bold text-white shadow-[0_12px_28px_rgba(112,66,211,0.18)] transition hover:-translate-y-0.5 hover:bg-[#5d31b6] xl:col-auto">
          Добавить
        </button>
        <fieldset className="admin-inset-surface grid gap-3 rounded-lg border border-karimoff-line p-4 col-span-full sm:grid-cols-2 md:grid-cols-[auto_auto_repeat(3,minmax(0,1fr))] xl:grid-cols-5">
          <legend className="px-2 text-xs font-black text-karimoff-black">Настройка для гостя</legend>
          <label className="flex items-center gap-2 text-xs font-bold text-karimoff-muted">
            <input type="checkbox" name="is_removable" className="h-5 w-5 accent-karimoff-orange" />
            Можно убрать
          </label>
          <label className="flex items-center gap-2 text-xs font-bold text-karimoff-muted">
            <input type="checkbox" name="is_extra_available" className="h-5 w-5 accent-karimoff-orange" />
            Можно добавить
          </label>
          <label className="grid gap-1 text-xs font-bold text-karimoff-muted">
            Порция добавки
            <input name="extra_quantity" type="number" min="0" step="0.001" defaultValue={0} className="rounded-lg border border-karimoff-line bg-white px-3 py-2 text-sm text-karimoff-black" />
          </label>
          <label className="grid gap-1 text-xs font-bold text-karimoff-muted">
            Доплата, ₽
            <input name="extra_price" type="number" min="0" step="0.01" defaultValue={0} className="rounded-lg border border-karimoff-line bg-white px-3 py-2 text-sm text-karimoff-black" />
          </label>
          <label className="grid gap-1 text-xs font-bold text-karimoff-muted">
            Максимум порций
            <input name="max_extra_quantity" type="number" min="1" max="10" step="1" defaultValue={1} className="rounded-lg border border-karimoff-line bg-white px-3 py-2 text-sm text-karimoff-black" />
          </label>
        </fieldset>
        <fieldset className="grid gap-3 rounded-lg border border-karimoff-orange/20 bg-white p-4 sm:grid-cols-2 col-span-full lg:grid-cols-6">
          <legend className="px-2 text-xs font-black text-karimoff-black">Техкарта для кухни</legend>
          <label className="grid gap-1 text-xs font-bold text-karimoff-muted sm:col-span-2 lg:col-span-3">
            Шаг приготовления
            <textarea name="preparation_step" rows={2} maxLength={500} className="resize-y rounded-lg border border-karimoff-line bg-white px-3 py-2 text-sm leading-5 text-karimoff-black" placeholder="Что сделать с ингредиентом" />
          </label>
          <label className="grid gap-1 text-xs font-bold text-karimoff-muted sm:col-span-2 lg:col-span-3">
            Важная заметка
            <textarea name="preparation_note" rows={2} maxLength={500} className="resize-y rounded-lg border border-karimoff-line bg-white px-3 py-2 text-sm leading-5 text-karimoff-black" placeholder="Температура, порядок или контроль качества" />
          </label>
          <label className="grid gap-1 text-xs font-bold text-karimoff-muted lg:col-span-2">
            Станция
            <select name="station" defaultValue="" className="rounded-lg border border-karimoff-line bg-white px-3 py-2 text-sm text-karimoff-black">
              <option value="">Не указана</option>
              <option value="grill">Гриль</option>
              <option value="fryer">Фритюр</option>
              <option value="assembly">Сборка</option>
              <option value="drinks">Напитки</option>
              <option value="packing">Упаковка</option>
            </select>
          </label>
          <label className="grid gap-1 text-xs font-bold text-karimoff-muted lg:col-span-2">
            Время, сек.
            <input name="preparation_time_seconds" type="number" min="0" max="14400" step="1" defaultValue={0} className="rounded-lg border border-karimoff-line bg-white px-3 py-2 text-sm text-karimoff-black" />
          </label>
          <label className="grid gap-1 text-xs font-bold text-karimoff-muted sm:col-span-2 lg:col-span-2">
            Фото этапа, URL
            <input name="preparation_image_url" type="url" className="rounded-lg border border-karimoff-line bg-white px-3 py-2 text-sm text-karimoff-black" placeholder="https://…" />
          </label>
        </fieldset>
      </form>
    </section>
  );
}
