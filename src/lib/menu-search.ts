import type { Product, ProductCompositionItem } from "./product-types";

function normalize(text: string) {
  return text.normalize("NFC").toLocaleLowerCase("ru-RU").replaceAll("ё", "е");
}

export function menuSearch(query: string) {
  const terms = normalize(query).trim().split(/\s+/).filter(Boolean);
  return (product: Pick<Product, "name" | "description" | "category">, composition?: ProductCompositionItem[]) => {
    if (!terms.length) return true;
    const text = normalize([product.name, product.description, product.category, ...(composition ?? []).map(line => line.name)].join(" "));
    return terms.every(term => text.includes(term));
  };
}
