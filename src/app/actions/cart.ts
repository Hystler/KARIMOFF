"use server";

import { resolveCartQuote, type CartCatalogEntry } from "@/lib/cart-quote";
import { orderCartSchema } from "@/lib/order-schema";
import { getActiveProductsByIds } from "@/lib/products";

export async function getCartCatalogAction(input: unknown): Promise<{ entries: CartCatalogEntry[] } | { error: string }> {
  const cart = orderCartSchema.safeParse(input);
  if (!cart.success) return { error: cart.error.issues[0]?.message ?? "Не удалось проверить позиции корзины." };
  try {
    const products = await getActiveProductsByIds(cart.data.map(line => line.product_id));
    return { entries: resolveCartQuote(cart.data, products).entries };
  } catch {
    return { error: "Не удалось сверить корзину с меню. Попробуйте ещё раз." };
  }
}
