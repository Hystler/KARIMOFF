import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { getPublicProductComposition } from "@/lib/products";
import { ProductCard } from "@/components/ProductCard";
import type { Product } from "@/lib/product-types";

export async function PopularMenu({ products }: { products: Product[] }) {
  const details = await getPublicProductComposition(products);
  return (
    <section id="menu" className="container-page pb-12 pt-4 sm:pb-16 sm:pt-6">
      <div className="mb-5 flex items-center justify-between gap-3 pt-3">
        <h2 className="font-heading text-2xl font-bold sm:text-3xl">Из меню</h2>
        <Link href="/menu" className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-karimoff-orange-contrast">
          Все блюда <ArrowRight size={17} aria-hidden />
        </Link>
      </div>
      <div className="product-grid">
        {products.map((product) => (
          <ProductCard key={product.id} product={product} {...details.get(product.id)} />
        ))}
      </div>
    </section>
  );
}
