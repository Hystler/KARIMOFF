"use client";

import Image from "next/image";
import { useState } from "react";
import { FavouriteButton } from "@/components/FavouriteButton";
import { ProductCustomizationDialog } from "@/components/products/ProductCustomizationDialog";
import { ProductCustomizer } from "@/components/products/ProductCustomizer";
import { getProductImageUrl } from "@/lib/product-image-url";
import { calculateRecipeNutrition } from "@/lib/product-nutrition";
import type { Product, ProductCompositionItem } from "@/lib/product-types";
import { getCustomizedServing, getPortionGroup, getServingDetails } from "@/lib/product-serving";

type ProductCardProps = {
  product: Product;
  composition?: ProductCompositionItem[];
  nutritionIngredients?: ProductCompositionItem[];
};

function formatPrice(value: number) {
  return new Intl.NumberFormat("ru-RU").format(value);
}

function getProductPlaceholder(category: string) {
  if (category === "Бургеры") {
    return "/assets/products/placeholder-burger.svg";
  }

  if (category === "Шаурма") {
    return "/assets/products/placeholder-shaurma.svg";
  }

  if (category === "Хот-Доги") {
    return "/assets/products/placeholder-hotdog.svg";
  }

  if (category === "Боксы") {
    return "/assets/products/placeholder-box.svg";
  }

  if (category === "Напитки") {
    return "/assets/products/placeholder-drink.svg";
  }

  return "/assets/products/placeholder-snack.svg";
}

function ProductImage({ product }: { product: Product }) {
  const rawSrc = product.image_url || getProductPlaceholder(product.category);
  const src = getProductImageUrl(rawSrc) ?? rawSrc;

  if (rawSrc.endsWith(".svg")) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={product.name}
        loading="lazy"
        decoding="async"
        fetchPriority="low"
        className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]"
      />
    );
  }

  if (src.startsWith("/")) {
    return (
      <Image
        src={src}
        alt={product.name}
        fill
        sizes="(min-width: 1280px) 288px, (min-width: 1024px) calc((100vw - 7rem) / 3), (min-width: 768px) calc((100vw - 5.5rem) / 3), (min-width: 640px) calc((100vw - 4.75rem) / 2), (min-width: 520px) calc((100vw - 3.25rem) / 2), calc((100vw - 2rem) / 2)"
        loading="lazy"
        fetchPriority="low"
        className="object-cover transition duration-500 group-hover:scale-[1.03]"
      />
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={product.name}
      loading="lazy"
      decoding="async"
      fetchPriority="low"
      className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]"
    />
  );
}

export function ProductCard({ product, composition, nutritionIngredients }: ProductCardProps) {
  const [customizationOpen, setCustomizationOpen] = useState(false);
  const [customizationVisited, setCustomizationVisited] = useState(false);
  const openCustomization = () => { setCustomizationVisited(true); setCustomizationOpen(true); };
  const servingDetails = getServingDetails(composition ?? [], nutritionIngredients ?? []);
  const servingLabel = getCustomizedServing(product, { removed: [], extras: [], modifierOptionIds: [] }, servingDetails).label;
  const calories = composition?.length ? calculateRecipeNutrition(composition).items[0].value : product.calories;

  return (
    <>
    <article
      className="product-card group relative flex h-full min-w-0 flex-col overflow-hidden rounded-panel border border-karimoff-line bg-white shadow-sm transition-colors duration-200 hover:border-karimoff-orange/55"
    >
      <button
        type="button"
        onClick={openCustomization}
        className="product-photo relative block aspect-[16/10] shrink-0 overflow-hidden border-b border-karimoff-line/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-karimoff-orange sm:aspect-[4/3]"
        aria-label={`Открыть ${product.name}`}
        aria-haspopup="dialog"
      >
        <ProductImage product={product} />
      </button>
      <FavouriteButton id={product.id} name={product.name} overlay />
      <div className="flex min-w-0 flex-1 flex-col p-2.5 sm:p-4">
        <div className="flex min-w-0 flex-1 flex-col">
          <h3 className="shrink-0 text-sm font-bold leading-[18px] text-karimoff-black transition group-hover:text-karimoff-orange-contrast sm:text-lg sm:leading-6">
            <button type="button" onClick={openCustomization} className="line-clamp-2 w-full overflow-wrap-anywhere rounded-sm text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-karimoff-orange" aria-haspopup="dialog">{product.name}</button>
          </h3>
          <p className="mt-1 hidden overflow-wrap-anywhere text-sm leading-[1.5] text-karimoff-muted md:line-clamp-2 md:min-h-[42px]">
            {product.description || "Описание блюда скоро появится."}
          </p>
        </div>
        <p className="mt-2 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs font-medium leading-4 text-karimoff-muted">
          {servingLabel && <span>{servingLabel}</span>}
          {calories != null && !getPortionGroup(product) && <span className="whitespace-nowrap">{servingLabel ? "· " : ""}{Math.round(calories)} ккал</span>}
        </p>
        <p className="admin-number mt-2 font-heading text-lg font-bold leading-6 text-karimoff-black sm:text-xl">
          {getPortionGroup(product) ? "от " : ""}{formatPrice(product.price)} ₽
        </p>
        <div className="mt-2 sm:mt-3">
          <ProductCustomizer product={{ ...product, serving_details: servingDetails }} onCustomize={openCustomization} />
        </div>
      </div>
    </article>
    {customizationVisited ? <ProductCustomizationDialog product={product} composition={composition} nutritionIngredients={nutritionIngredients} open={customizationOpen} onClose={() => setCustomizationOpen(false)} /> : null}
    </>
  );
}
