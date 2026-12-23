import Link from "next/link";
import { redirect } from "next/navigation";
import { SortButton, SortSelect, TableSort } from "@/components/admin/TableSort";
import { IngredientSearch, IngredientSearchResults } from "@/components/admin/IngredientSearch";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import { getAdminIngredients } from "@/lib/ingredients";
import { updateIngredientPriceAction } from "../actions";

type IngredientPricesPageProps = {
  searchParams?: Promise<{ error?: string; saved?: string }>;
};

export const dynamic = "force-dynamic";

const unitLabels = { g: "г", ml: "мл", pcs: "шт." } as const;

function formatCost(value: number) {
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 4 }).format(value);
}

export default async function IngredientPricesPage({ searchParams }: IngredientPricesPageProps) {
  if (!(await isAdminAuthenticated())) redirect("/admin/login");

  const params = searchParams ? await searchParams : {};
  const { ingredients, notConfigured, error } = await getAdminIngredients();
  const activeIngredients = ingredients.filter((ingredient) => ingredient.is_active);
  const missingPriceCount = activeIngredients.filter((ingredient) => ingredient.cost_per_unit <= 0).length;

  return (
    <main className="admin-page">
      <div className="mx-auto w-full max-w-7xl">
        <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-3xl">
            <Link href="/admin/ingredients" className="text-sm font-semibold text-karimoff-muted transition hover:text-karimoff-orange">
              Ингредиенты
            </Link>
            <h1 className="mt-2 text-3xl font-black leading-tight sm:text-4xl">Цены и упаковки</h1>
            <p className="mt-3 text-sm leading-6 text-karimoff-muted sm:text-base">
              Укажите размер закупочной упаковки и её цену. Система сама рассчитает стоимость за 1 г, мл или штуку и сразу обновит food cost всех блюд.
            </p>
          </div>
          <div className={`w-fit rounded-lg border px-4 py-3 text-sm font-bold ${missingPriceCount ? "border-amber-200 bg-amber-50 text-amber-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>
            {missingPriceCount ? `Без цены: ${missingPriceCount}` : "Все цены заполнены"}
          </div>
        </header>

        {params.error ? (
          <div className="mt-6 rounded-lg border border-red-200 bg-red-50 px-5 py-4 text-sm font-semibold text-red-700">
            {params.error === "save" ? "Не удалось сохранить цену. Повторите попытку." : params.error}
          </div>
        ) : null}

        {notConfigured ? (
          <div className="mt-8 rounded-lg border border-karimoff-line bg-white p-8 text-karimoff-muted shadow-card">База данных не подключена.</div>
        ) : error ? (
          <div className="mt-8 rounded-lg border border-red-200 bg-red-50 p-8 text-red-700">Не удалось загрузить ингредиенты.</div>
        ) : (
          <section className="mt-8 overflow-hidden rounded-lg border border-karimoff-line bg-white shadow-card">
            <TableSort>
            <IngredientSearch>
              <div className="pt-3 xl:hidden">
                <SortSelect columns={[[ "name", "Ингредиент" ], [ "pack", "Размер упаковки" ], [ "price", "Цена упаковки" ], [ "cost", "Цена за единицу" ], [ "waste", "Отходы" ]]} />
              </div>
              <div className="hidden grid-cols-[minmax(144px,1.2fr)_123px_126px_139px_94px_118px] gap-3 border-b border-karimoff-line bg-karimoff-soft px-4 py-3 text-xs font-bold text-karimoff-muted xl:grid">
                <SortButton column="name" pressed>Ингредиент</SortButton>
                <SortButton column="pack" defaultDirection="desc" pressed>Размер упаковки</SortButton>
                <SortButton column="price" defaultDirection="desc" pressed>Цена упаковки</SortButton>
                <SortButton column="cost" defaultDirection="desc" pressed>₽ за 1 ед.</SortButton>
                <SortButton column="waste" defaultDirection="desc" pressed>Отходы, %</SortButton>
                <span>Действие</span>
              </div>
              <div className="divide-y divide-karimoff-line">
                <IngredientSearchResults rows={activeIngredients.map((ingredient) => {
                  const saved = params.saved === ingredient.id;
                  return { id: ingredient.id, name: ingredient.name, category: ingredient.category,
                    values: { name: ingredient.name, pack: ingredient.package_size, price: ingredient.package_price, cost: ingredient.cost_per_unit, waste: ingredient.waste_percent },
                    content: (
                    <form
                      key={ingredient.id}
                      action={updateIngredientPriceAction}
                      className={`grid gap-3 px-4 py-3 transition sm:grid-cols-2 xl:grid-cols-[minmax(144px,1.2fr)_123px_126px_139px_94px_118px] xl:items-end ${saved ? "bg-emerald-50/70" : "hover:bg-karimoff-soft/45"}`}
                    >
                      <input type="hidden" name="id" value={ingredient.id} />
                      <div className="self-center">
                        <p className="font-bold text-karimoff-black">{ingredient.name}</p>
                        <p className="mt-1 text-xs text-karimoff-muted">
                          {ingredient.category ?? "Без категории"} · {unitLabels[ingredient.unit]}
                        </p>
                      </div>
                      <label className="grid gap-1.5 text-xs font-bold text-karimoff-muted">
                        <span className="xl:sr-only">Размер упаковки</span>
                        <div className="relative">
                          <input
                            name="package_size"
                            type="number"
                            min="0.001"
                            step="0.001"
                            defaultValue={ingredient.package_size ?? ""}
                            placeholder="1000"
                            className="w-full rounded-lg border border-karimoff-line bg-white px-3 py-2.5 pr-11 text-sm font-semibold text-karimoff-black outline-none transition focus:border-karimoff-orange focus:shadow-[0_0_0_3px_rgba(112,66,211,0.10)]"
                          />
                          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-semibold text-karimoff-muted">{unitLabels[ingredient.unit]}</span>
                        </div>
                      </label>
                      <label className="grid gap-1.5 text-xs font-bold text-karimoff-muted">
                        <span className="xl:sr-only">Цена упаковки</span>
                        <div className="relative">
                          <input
                            name="package_price"
                            type="number"
                            min="0.01"
                            step="0.01"
                            defaultValue={ingredient.package_price ?? ""}
                            placeholder="500"
                            className="w-full rounded-lg border border-karimoff-line bg-white px-3 py-2.5 pr-9 text-sm font-semibold text-karimoff-black outline-none transition focus:border-karimoff-orange focus:shadow-[0_0_0_3px_rgba(112,66,211,0.10)]"
                          />
                          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-semibold text-karimoff-muted">₽</span>
                        </div>
                      </label>
                      <label className="grid gap-1.5 text-xs font-bold text-karimoff-muted">
                        <span className="xl:sr-only">Стоимость за 1 {unitLabels[ingredient.unit]}</span>
                        <div className="relative">
                          <input
                            name="cost_per_unit"
                            type="number"
                            min="0"
                            step="any"
                            defaultValue={ingredient.cost_per_unit > 0 ? ingredient.cost_per_unit : ""}
                            placeholder="Рассчитается"
                            className="w-full rounded-lg border border-karimoff-line bg-white px-3 py-2.5 pr-9 text-sm font-semibold text-karimoff-black outline-none transition focus:border-karimoff-orange focus:shadow-[0_0_0_3px_rgba(112,66,211,0.10)]"
                          />
                          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-semibold text-karimoff-muted">₽</span>
                        </div>
                        {ingredient.cost_per_unit > 0 ? <span className="font-medium text-karimoff-muted">Сейчас: {formatCost(ingredient.cost_per_unit)} ₽</span> : null}
                      </label>
                      <label className="grid gap-1.5 text-xs font-bold text-karimoff-muted">
                        <span className="xl:sr-only">Отходы, %</span>
                        <input
                          name="waste_percent"
                          type="number"
                          min="0"
                          max="95"
                          step="0.1"
                          defaultValue={ingredient.waste_percent}
                          className="w-full rounded-lg border border-karimoff-line bg-white px-3 py-2.5 text-sm font-semibold text-karimoff-black outline-none transition focus:border-karimoff-orange focus:shadow-[0_0_0_3px_rgba(112,66,211,0.10)]"
                        />
                      </label>
                      <button type="submit" className="admin-primary-button min-h-11 whitespace-nowrap !px-2">
                        {saved ? "Сохранено" : "Сохранить"}
                      </button>
                    </form>
                  ) };
                })} />
              </div>
            </IngredientSearch>
            </TableSort>
          </section>
        )}

        <p className="mt-5 max-w-3xl text-sm leading-6 text-karimoff-muted">
          Если упаковка соуса 1 000 г стоит 500 ₽, себестоимость составит 0,5 ₽/г. Для штучного товара укажите количество штук в упаковке. Если закупочной упаковки нет, оставьте первые два поля пустыми и внесите стоимость за единицу вручную.
        </p>
      </div>
    </main>
  );
}
