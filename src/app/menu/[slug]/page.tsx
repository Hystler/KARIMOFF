import { BRAND_NAME } from "@/lib/brand";
import { PUBLIC_ORIGIN } from "@/lib/public-origin";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ArrowLeft, Info, Utensils } from "lucide-react";
import { ProductDetailPurchase } from "@/components/products/ProductDetailPurchase";
import { FavouriteButton } from "@/components/FavouriteButton";
import { getProductImageUrl, isBistroThumbnail } from "@/lib/product-image-url";
import type { Product } from "@/lib/product-types";
import { getPortionGroup } from "@/lib/product-serving";
import { getActiveProductBySlug, getPublicProductComposition } from "@/lib/products";

const getProduct = cache(getActiveProductBySlug);

type ProductPageProps = {
  params: Promise<{ slug: string }>;
};

function formatPrice(value: number) {
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 }).format(value);
}

function productDescription(product: Product) {
  return product.description || `${product.name} в меню ${BRAND_NAME}.`;
}

function productPlaceholder(category: string) {
  if (category === "Бургеры") return "/assets/products/placeholder-burger.svg";
  if (category === "Шаурма") return "/assets/products/placeholder-shaurma.svg";
  if (category === "Хот-Доги") return "/assets/products/placeholder-hotdog.svg";
  if (category === "Боксы") return "/assets/products/placeholder-box.svg";
  if (category === "Напитки") return "/assets/products/placeholder-drink.svg";
  return "/assets/products/placeholder-snack.svg";
}

function ProductImage({ product }: { product: Product }) {
  const source = getProductImageUrl(product.image_url || productPlaceholder(product.category));

  if (source?.startsWith("/")) {
    return (
      <Image
        src={source}
        unoptimized={isBistroThumbnail(source)}
        alt={product.name}
        fill
        priority
        sizes="(min-width: 1024px) 48vw, 100vw"
        className="object-cover"
      />
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={source ?? undefined} alt={product.name} className="h-full w-full object-cover" fetchPriority="high" />
  );
}

export async function generateMetadata({ params }: ProductPageProps): Promise<Metadata> {
  const { slug } = await params;
  const product = await getProduct(slug);

  if (!product) {
    return {
      title: `Товар не найден | ${BRAND_NAME}`,
      robots: { index: false, follow: false }
    };
  }

  const description = productDescription(product).slice(0, 180);
  const canonical = `/menu/${encodeURIComponent(product.slug)}`;
  const productImage = getProductImageUrl(product.image_url);

  return {
    title: `${product.name} | Меню ${BRAND_NAME}`,
    description,
    alternates: { canonical },
    openGraph: {
      title: product.name,
      description,
      type: "website",
      url: canonical,
      ...(productImage ? { images: [{ url: productImage, alt: product.name }] } : {})
    }
  };
}

export default async function ProductPage({ params }: ProductPageProps) {
  const { slug } = await params;
  const product = await getProduct(slug);

  if (!product) {
    notFound();
  }

  const details = (await getPublicProductComposition([product])).get(product.id);
  const composition = details?.composition ?? [];
  const nutritionIngredients = details?.nutritionIngredients ?? [];
  const canonicalUrl = `${PUBLIC_ORIGIN}/menu/${encodeURIComponent(product.slug)}`;
  const productImage = getProductImageUrl(product.image_url);
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: productDescription(product),
    ...(productImage ? { image: [productImage] } : {}),
    category: product.category,
    sku: product.slug,
    offers: {
      "@type": "Offer",
      url: canonicalUrl,
      priceCurrency: "RUB",
      price: product.price.toFixed(2),
      availability: "https://schema.org/InStock"
    }
  };

  return (
    <main className="min-h-screen bg-karimoff-cream pb-16 pt-24 sm:pb-24 sm:pt-28">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, "\\u003c") }}
      />
      <div className="container-page">
        <Link
          href="/menu"
          className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-karimoff-muted transition hover:text-karimoff-orange-contrast focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-karimoff-orange-contrast"
        >
          <ArrowLeft size={18} aria-hidden />
          Вернуться в меню
        </Link>

        <section className="mt-4 overflow-hidden rounded-panel border border-karimoff-line bg-white shadow-card lg:grid lg:grid-cols-[minmax(0,1.02fr)_minmax(420px,0.98fr)]">
          <div className="product-photo relative aspect-[4/3] self-start border-b border-karimoff-line lg:sticky lg:top-24 lg:border-b-0">
            <ProductImage product={product} />
            <FavouriteButton id={product.id} name={product.name} overlay />
          </div>
          <div className="min-w-0 p-5 [overflow-wrap:anywhere] sm:p-8 lg:p-10">
            <p className="text-sm font-black uppercase text-karimoff-orange-contrast">{product.category}</p>
            <h1 className="mt-3 [overflow-wrap:anywhere] text-3xl font-black leading-tight text-karimoff-black sm:text-4xl lg:text-5xl">
              {product.name}
            </h1>
            <p className="admin-number mt-5 font-heading text-3xl font-black text-karimoff-orange-contrast">
              {getPortionGroup(product) ? "от " : ""}{formatPrice(product.price)} ₽
            </p>
            <p className="mt-4 text-base leading-6 text-karimoff-muted">
              {product.description || "Описание блюда уточняется."}
            </p>
            <ProductDetailPurchase product={product} composition={composition} nutritionIngredients={nutritionIngredients} />
          </div>
        </section>
        <section className="mt-8 grid gap-8 border-t border-karimoff-line pt-8 lg:grid-cols-2 lg:gap-16">
          <div>
            <p className="flex items-center gap-2 text-sm font-black uppercase text-karimoff-orange-contrast">
              <Utensils size={18} aria-hidden />
              Состав
            </p>
            <h2 className="mt-3 text-2xl font-black text-karimoff-black sm:text-3xl">Что входит в блюдо</h2>
            {composition.length ? (
              <p className="mt-4 text-base leading-8 text-karimoff-muted">
                {composition.map((item) => item.name).join(", ")}.
              </p>
            ) : (
              <p className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-karimoff-muted">
                <Info size={17} aria-hidden />
                Состав уточняется.
              </p>
            )}
          </div>

        </section>

        {product.allergens?.length ? (
          <section className="mt-8 border-t border-karimoff-line pt-8">
            <p className="text-sm font-black uppercase text-karimoff-orange-contrast">Аллергены</p>
            <p className="mt-3 max-w-3xl text-base leading-7 text-karimoff-muted">
              {product.allergens.join(", ")}.
            </p>
          </section>
        ) : null}
      </div>
    </main>
  );
}
