import Link from "next/link";
import { Search, X } from "lucide-react";
import { LeadForm } from "@/components/LeadForm";
import { MenuCategoryRail } from "@/components/MenuCategoryRail";
import { ProductCard } from "@/components/ProductCard";
import { menuCategoryFilters, normalizeProductCategory, type NormalizedProductCategory } from "@/lib/product-categories";
import { getActiveProducts, getPublicProductComposition } from "@/lib/products";
import { menuSearch } from "@/lib/menu-search";
import { getSiteSettings } from "@/lib/settings";

type MenuPageProps = {
  searchParams?: Promise<{ category?: string; q?: string }>;
};

function getActiveCategory(value: string | undefined): "all" | NormalizedProductCategory {
  return menuCategoryFilters.find(filter => value === filter.value)?.value ?? "all";
}

export default async function MenuPage({ searchParams }: MenuPageProps) {
  const [products, settings, params] = await Promise.all([getActiveProducts(250), getSiteSettings(), searchParams]);
  const activeCategory = getActiveCategory(params?.category);
  const query = typeof params?.q === "string" ? params.q.trim().slice(0, 80) : "";
  const matches = menuSearch(query);
  const availableCategoryFilters = menuCategoryFilters.filter(
    (filter) => filter.value === "all" || products.some((product) => normalizeProductCategory(product.category) === filter.value)
  );
  const selected = products.filter(product => activeCategory === "all" || normalizeProductCategory(product.category) === activeCategory);
  const details = await getPublicProductComposition(selected);
  const visibleProducts = selected.filter(product => matches(product, details.get(product.id)?.composition));

  return (
    <main className="container-page pt-[86px] sm:pt-[98px]">
      <section className="relative isolate overflow-hidden rounded-[22px] bg-karimoff-black px-5 py-7 text-white sm:px-10 sm:py-10">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={settings.menu_hero_image_url || "/assets/hero/acore-bistro.webp"} alt="" width={2060} height={763}
          className="absolute inset-0 -z-20 h-full w-full object-cover object-[68%_52%] sm:object-center" fetchPriority="high" />
        <div className="absolute inset-0 -z-10 bg-[linear-gradient(100deg,rgba(21,15,34,.94),rgba(35,17,62,.63)_40%,transparent_85%)]" />
        <h1 className="font-heading text-4xl font-bold leading-tight sm:text-5xl">Меню</h1>
        <form className="menu-search mt-5 flex max-w-md items-center gap-2 rounded-customer border border-white/25 bg-white p-1 pl-4 text-karimoff-black focus-within:ring-2 focus-within:ring-[#c5abff]" action="/menu" role="search">
          {activeCategory !== "all" && <input type="hidden" name="category" value={activeCategory} />}
          <input key={query} type="search" name="q" maxLength={80} defaultValue={query} autoComplete="off"
            className="min-w-0 flex-1 bg-transparent py-2 text-base text-[#18151f] outline-none placeholder:text-[#6a6473] max-[380px]:placeholder:text-xs focus-visible:outline-none"
            aria-label="Поиск по меню" placeholder="Блюдо или ингредиент" />
          <button type="submit" className="public-button-primary public-button-compact" aria-label="Найти">
            <Search size={18} aria-hidden />
          </button>
        </form>
      </section>
      <section className="py-5 sm:py-7" aria-label="Блюда и напитки">
        <MenuCategoryRail filters={availableCategoryFilters} activeCategory={activeCategory} query={query} />
        {query && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2 break-all text-sm">
            <p>По запросу «{query}» найдено {visibleProducts.length}</p>
            <Link href={activeCategory === "all" ? "/menu" : `/menu?category=${activeCategory}`}
              className="inline-flex min-h-10 items-center gap-1 font-semibold text-karimoff-orange-contrast">
              <X size={16} aria-hidden />Сбросить поиск
            </Link>
          </div>
        )}
        <div className="product-grid">
          {visibleProducts.map((product) => <ProductCard key={product.id} product={product} {...details.get(product.id)} />)}
        </div>
        {visibleProducts.length === 0 && (
          <div className="rounded-panel border border-karimoff-line bg-white p-8 text-center text-sm font-semibold text-karimoff-muted">
            <p>{query ? "Попробуйте другое название или выберите всё меню." : "В этом разделе пока нет активных позиций."}</p>
            <Link className="public-button-secondary mt-4" href="/menu">Вернуться ко всему меню</Link>
          </div>
        )}
      </section>
      <LeadForm />
    </main>
  );
}
