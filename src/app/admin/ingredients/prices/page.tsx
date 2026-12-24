import Link from "next/link";
import { redirect } from "next/navigation";
import { SortButton, SortSelect, TableSort } from "@/components/admin/TableSort";
import { IngredientSearch, IngredientSearchResults } from "@/components/admin/IngredientSearch";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import { getAdminIngredients } from "@/lib/ingredients";
import { IngredientPriceRow } from "./IngredientPriceRow";

type IngredientPricesPageProps = {
  searchParams?: Promise<{ error?: string }>;
};

export const dynamic = "force-dynamic";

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
                <IngredientSearchResults rows={activeIngredients.map((ingredient) => ({
                  id: ingredient.id,
                  name: ingredient.name,
                  category: ingredient.category,
                  values: {
                    name: ingredient.name,
                    pack: ingredient.package_size,
                    price: ingredient.package_price,
                    cost: ingredient.cost_per_unit,
                    waste: ingredient.waste_percent
                  },
                  content: <IngredientPriceRow ingredient={ingredient} />
                }))} />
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
