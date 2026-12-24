import { TableSort, SortHeader, SortBody, SortList, SortSelect } from "@/components/admin/TableSort";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ConfirmSubmitButton } from "@/components/admin/ConfirmSubmitButton";
import { getProductImageUrl } from "@/lib/product-image-url";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import { getProductsFoodCosts, type ProductFoodCost } from "@/lib/ingredients";
import type { Product } from "@/lib/product-types";
import { getAdminProducts } from "@/lib/products";
import { logoutAction } from "../login/actions";
import { deleteProductAction, toggleProductActiveAction } from "./actions";

type AdminProductsPageProps = {
  searchParams?: Promise<{
    archived?: string;
    deleted?: string;
    error?: string;
    saved?: string;
  }>;
};

export const dynamic = "force-dynamic";

function formatPrice(value: number) {
  return new Intl.NumberFormat("ru-RU").format(value);
}

function formatMoney(value: number | null) {
  if (value === null) {
    return "не задан";
  }

  return `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(value)} ₽`;
}

function formatPercent(value: number | null) {
  if (value === null) {
    return "—";
  }

  return `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 }).format(value)}%`;
}

function formatNutrition(value: number | null, maximumFractionDigits = 1) {
  if (value === null || !Number.isFinite(value)) {
    return "—";
  }

  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits }).format(value);
}

function foodCostTone(value: number | null) {
  if (value === null) {
    return "bg-amber-50 text-amber-700";
  }

  if (value < 30) {
    return "bg-emerald-50 text-emerald-700";
  }

  if (value < 40) {
    return "bg-amber-50 text-amber-700";
  }

  return "bg-red-50 text-red-700";
}

function ProductNutritionSummary({ foodCost }: { foodCost?: ProductFoodCost }) {
  if (!foodCost) {
    return (
      <div className="admin-product-nutrition admin-product-nutrition-missing">
        <span>КБЖУ на порцию</span>
        <strong>Нет данных</strong>
      </div>
    );
  }

  const [calories, protein, fat, carbs] = foodCost.nutrition.items;

  if (!foodCost.nutrition.available) {
    return (
      <div className="admin-product-nutrition admin-product-nutrition-missing">
        <span>КБЖУ на порцию</span>
        <strong>Не заполнено</strong>
        {foodCost.nutrition.missingIngredients.length ? (
          <small>{foodCost.nutrition.missingIngredients.slice(0, 3).join(", ")}</small>
        ) : null}
      </div>
    );
  }

  return (
    <div className="admin-product-nutrition">
      <span>КБЖУ на порцию</span>
      <strong>{formatNutrition(calories.value, 0)} ккал</strong>
      <small>
        Б {formatNutrition(protein.value)} / Ж {formatNutrition(fat.value)} / У {formatNutrition(carbs.value)}
      </small>
    </div>
  );
}

function sortProduct(product: Product, foodCost: ProductFoodCost | undefined) {
  return {
    key: product.id,
    values: { name: product.name, price: product.price, cost: foodCost?.food_cost, profit: foodCost?.gross_profit, status: product.is_active ? "Активен" : "Скрыт" },
    searchText: `${product.name} ${product.category} ${product.slug}`
  };
}

function ProductWarnings({ foodCost, product }: { foodCost?: ProductFoodCost; product: Product }) {
  const warnings = [
    foodCost && foodCost.lines.length === 0 ? "Состав не задан" : null,
    foodCost?.missing_price_ingredients.length
      ? `Нет цены: ${foodCost.missing_price_ingredients.join(", ")}`
      : null,
    foodCost && !foodCost.nutrition.available ? "КБЖУ не заполнены" : null,
    !product.allergens?.length ? "Не заполнены аллергены" : null
  ].filter((warning): warning is string => Boolean(warning));

  if (!warnings.length) {
    return null;
  }

  return (
    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs font-bold text-amber-700">
      {warnings.map((warning) => (
        <span key={warning}>{warning}</span>
      ))}
    </div>
  );
}

function ProductActions({ product }: { product: Product }) {
  return (
    <div className="admin-product-actions flex flex-wrap items-center gap-2">
      <Link
        href={`/admin/products/${product.id}/edit`}
        className="inline-flex min-h-11 items-center justify-center rounded-full border border-karimoff-line px-3.5 py-2 text-xs font-bold transition hover:border-karimoff-orange hover:text-karimoff-orange"
      >
        Изменить
      </Link>
      <form action={toggleProductActiveAction}>
        <input type="hidden" name="id" value={product.id} />
        <input type="hidden" name="next_active" value={String(!product.is_active)} />
        <button
          type="submit"
          className="inline-flex min-h-11 items-center justify-center rounded-full border border-karimoff-line px-3.5 py-2 text-xs font-bold transition hover:border-karimoff-orange hover:text-karimoff-orange"
        >
          {product.is_active ? "Скрыть" : "Показать"}
        </button>
      </form>
      <form action={deleteProductAction}>
        <input type="hidden" name="id" value={product.id} />
        <ConfirmSubmitButton
          message={`Перенести товар «${product.name}» в архив? Он исчезнет из меню, а история продаж сохранится.`}
          className="inline-flex min-h-11 items-center justify-center rounded-full border border-red-200 px-3.5 py-2 text-xs font-bold text-red-600 transition hover:bg-red-50"
        >
          В архив
        </ConfirmSubmitButton>
      </form>
    </div>
  );
}

function getMessage(params: Awaited<NonNullable<AdminProductsPageProps["searchParams"]>>) {
  if (params.archived) {
    return { tone: "success", text: "Товар перенесён в архив. История продаж сохранена." };
  }

  if (params.saved) {
    return { tone: "success", text: "Изменения сохранены." };
  }

  if (params.deleted) {
    return { tone: "success", text: "Товар удалён." };
  }

  if (params.error === "database") {
    return { tone: "error", text: "База данных не подключена. Заполните переменные окружения." };
  }

  if (params.error) {
    return { tone: "error", text: `Ошибка: ${params.error}` };
  }

  return null;
}

export default async function AdminProductsPage({ searchParams }: AdminProductsPageProps) {
  const isAuthed = await isAdminAuthenticated();

  if (!isAuthed) {
    redirect("/admin/login");
  }

  const params = searchParams ? await searchParams : {};
  const message = getMessage(params);
  const { products, notConfigured, error } = await getAdminProducts();
  const foodCostsResult = error ? null : await getProductsFoodCosts(products);
  const foodCostsByProduct = new Map(foodCostsResult?.items.map((item) => [item.product.id, item]) ?? []);

  return (
    <main className="admin-page">
      <div className="admin-shell">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <Link href="/admin" className="text-sm font-semibold text-karimoff-muted transition hover:text-karimoff-orange">
              Админка
            </Link>
            <h1 className="admin-page-title">Меню</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-karimoff-muted">
              Товары, состав, себестоимость и доступность на сайте.
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Link
              href="/admin/products/new"
              className="rounded-full border border-karimoff-orange bg-karimoff-orange px-5 py-3 text-sm font-bold text-white shadow-[0_14px_30px_rgba(112,66,211,0.2)] transition hover:-translate-y-0.5 hover:bg-[#5d31b6] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-karimoff-orange active:translate-y-0"
            >
              Создать товар
            </Link>
            <form action={logoutAction}>
              <button
                type="submit"
                className="rounded-full border border-karimoff-black/20 bg-white px-5 py-3 text-sm font-semibold text-karimoff-black transition hover:border-karimoff-orange hover:text-karimoff-orange"
              >
                Выйти
              </button>
            </form>
          </div>
        </header>

        {message ? (
          <div
            className={`mt-6 rounded-lg border px-5 py-4 text-sm font-semibold ${
              message.tone === "success"
                ? "border-karimoff-orange/25 bg-karimoff-orange/10 text-karimoff-orange"
                : "border-red-200 bg-red-50 text-red-700"
            }`}
          >
            {message.text}
          </div>
        ) : null}

        <section className="admin-panel mt-7 overflow-hidden">
          {notConfigured ? (
            <div className="p-8 text-karimoff-muted">База данных не подключена. Заполните переменные окружения.</div>
          ) : error ? (
            <div className="p-8 text-red-600">Не удалось загрузить товары: {error}</div>
          ) : products.length === 0 ? (
            <div className="p-8 text-karimoff-muted">Товаров пока нет. Создайте первую позицию меню.</div>
          ) : (
            <>
              {foodCostsResult?.error ? (
                <div className="border-b border-karimoff-line px-5 py-4 text-sm font-semibold text-amber-700">
                  Себестоимость временно недоступна: {foodCostsResult.error}
                </div>
              ) : null}

              <TableSort searchLabel="Поиск по меню">
              <div className="lg:hidden"><SortSelect columns={[["name", "Название"], ["price", "Цена"], ["cost", "Себестоимость"], ["profit", "Прибыль с единицы"], ["status", "Статус"]]} /></div>
              <div className="grid gap-3 p-3 lg:hidden">
                <SortList empty={<p role="status" className="p-4 text-karimoff-muted">По вашему запросу ничего не найдено.</p>} rows={products.map((product) => {
                  const foodCost = foodCostsByProduct.get(product.id);

                  return { ...sortProduct(product, foodCost), content: (
                    <article className="admin-product-mobile min-w-0 overflow-hidden rounded-lg border border-karimoff-line bg-white p-4 [overflow-wrap:anywhere]">
                      <div className="flex min-w-0 flex-wrap items-start gap-3">
                        <div className="relative aspect-[4/3] w-[clamp(56px,18vw,80px)] shrink-0 overflow-hidden rounded-lg border border-karimoff-line bg-[#F4F5F6]">
                          {product.image_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={getProductImageUrl(product.image_url) ?? undefined} alt={product.name} className="h-full w-full object-cover" />
                          ) : (
                            <span className="text-[11px] font-semibold text-karimoff-muted">нет фото</span>
                          )}
                        </div>
                        <div className="min-w-0 grow basis-[8em]">
                          <div className="flex flex-col items-start justify-between gap-2 sm:flex-row sm:gap-3">
                            <div className="min-w-0 max-w-full">
                              <h2 className="text-base font-black leading-5 [overflow-wrap:anywhere]">{product.name}</h2>
                              <p className="mt-1 truncate text-xs text-karimoff-muted">
                                {product.category} · {product.slug}
                              </p>
                            </div>
                            <span
                              className={`admin-product-status shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                                product.is_active
                                  ? "bg-karimoff-orange/10 text-karimoff-orange"
                                  : "bg-karimoff-black/5 text-karimoff-muted"
                              }`}
                            >
                              {product.is_active ? "Активен" : "Скрыт"}
                            </span>
                          </div>
                          <ProductWarnings foodCost={foodCost} product={product} />
                        </div>
                      </div>

                      <dl className="mt-4 grid min-w-0 grid-cols-2 gap-x-3 gap-y-4 border-y border-karimoff-line py-3 text-xs">
                        <div className="min-w-0">
                          <dt className="text-karimoff-muted">Цена</dt>
                          <dd className="admin-number mt-1 font-black text-karimoff-orange">
                            {formatPrice(product.price)} ₽
                          </dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-karimoff-muted">Себестоимость</dt>
                          <dd className="admin-number mt-1 font-bold">{formatMoney(foodCost?.food_cost ?? null)}</dd>
                          <dd className="mt-1 font-bold">{formatPercent(foodCost?.food_cost_percent ?? null)}</dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-karimoff-muted">Прибыль с единицы</dt>
                          <dd className="admin-number mt-1 font-bold">{formatMoney(foodCost?.gross_profit ?? null)}</dd>
                          <dd className="mt-1 font-bold">Маржа {formatPercent(foodCost?.gross_margin_percent ?? null)}</dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-karimoff-muted">Калорийность</dt>
                          <dd className="mt-1">
                            <ProductNutritionSummary foodCost={foodCost} />
                          </dd>
                        </div>
                      </dl>

                      <div className="mt-3">
                        <ProductActions product={product} />
                      </div>
                    </article>
                  ) };
                })} />
              </div>

              <div className="hidden overflow-x-auto lg:block">
                <table className="admin-table min-w-[1040px]">
                  <thead>
                    <tr>
                      <th className="w-[88px]">Фото</th>
                      <SortHeader className="min-w-[310px]" column="name">Товар</SortHeader>
                      <SortHeader className="w-[120px]" column="price" defaultDirection="desc">Цена</SortHeader>
                      <SortHeader className="w-[165px]" column="cost" defaultDirection="desc">Себестоимость</SortHeader>
                      <SortHeader className="w-[165px]" column="profit" defaultDirection="desc">Прибыль с единицы</SortHeader>
                      <th className="w-[175px]">КБЖУ</th>
                      <SortHeader className="w-[110px]" column="status">Статус</SortHeader>
                      <th className="min-w-[250px]">Действия</th>
                    </tr>
                  </thead>
                  <SortBody emptyColSpan={8} rows={products.map((product) => {
                      const foodCost = foodCostsByProduct.get(product.id);

                      return { ...sortProduct(product, foodCost), content: (
                        <tr>
                          <td>
                            <div className="relative aspect-[4/3] w-[72px] overflow-hidden rounded-lg border border-karimoff-line bg-[#F4F5F6]">
                              {product.image_url ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={getProductImageUrl(product.image_url) ?? undefined} alt={product.name} className="h-full w-full object-cover" />
                              ) : (
                                <span className="text-[11px] font-semibold text-karimoff-muted">нет фото</span>
                              )}
                            </div>
                          </td>
                          <td>
                            <p className="max-w-[360px] font-bold leading-5">{product.name}</p>
                            <p className="mt-1 text-xs leading-5 text-karimoff-muted">
                              № {product.sort_order} · {product.category} · {product.slug}
                            </p>
                            <ProductWarnings foodCost={foodCost} product={product} />
                          </td>
                          <td className="admin-number whitespace-nowrap font-black text-karimoff-orange">
                            {formatPrice(product.price)} ₽
                          </td>
                          <td>
                            <p className="admin-number whitespace-nowrap font-bold">
                              {formatMoney(foodCost?.food_cost ?? null)}
                            </p>
                            <span
                              className={`mt-1.5 inline-flex rounded-full px-2.5 py-1 text-xs font-black ${foodCostTone(foodCost?.food_cost_percent ?? null)}`}
                            >
                              {formatPercent(foodCost?.food_cost_percent ?? null)}
                            </span>
                          </td>
                          <td className="whitespace-nowrap">
                            <p className="admin-number font-bold">{formatMoney(foodCost?.gross_profit ?? null)}</p>
                            <p className="mt-1 text-xs font-bold text-karimoff-muted">
                              Маржа {formatPercent(foodCost?.gross_margin_percent ?? null)}
                            </p>
                          </td>
                          <td>
                            <ProductNutritionSummary foodCost={foodCost} />
                          </td>
                          <td>
                            <span
                              className={`admin-product-status inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${
                                product.is_active
                                  ? "bg-karimoff-orange/10 text-karimoff-orange"
                                  : "bg-karimoff-black/5 text-karimoff-muted"
                              }`}
                            >
                              {product.is_active ? "Активен" : "Скрыт"}
                            </span>
                          </td>
                          <td>
                            <ProductActions product={product} />
                          </td>
                        </tr>
                      ) };
                    })} />
                </table>
              </div>
              </TableSort>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
