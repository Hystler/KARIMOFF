import type { CartCustomization, CartProduct } from "../components/cart/CartProvider";
import { toCartProduct } from "./cart-line-key";
import { getConfiguredCartUnitPrice } from "./cart-pricing";
import type { OrderCartLine } from "./order-schema";
import type { Product } from "./product-types";
import { prepareRepeatOrder } from "./repeat-order";

export type CartCatalogEntry =
  | { product: CartProduct; customization: CartCustomization; issue: null }
  | { product: CartProduct | null; customization: null; issue: string };

export const cartPriceReviewMessage = "Сумма заказа изменилась. Проверьте и подтвердите новую сумму.";

export function toKopecks(price: number) {
  return Math.round(price * 100);
}

export function resolveCartQuote(cart: OrderCartLine[], products: Product[]) {
  const available = new Map(products.filter(product => product.is_active).map(product => [product.id, product]));
  const entries: CartCatalogEntry[] = cart.map((line, index) => {
    const current = available.get(line.product_id);
    if (!current) return { product: null, customization: null, issue: "Блюдо сейчас недоступно. Удалите его из корзины." };
    const { items } = prepareRepeatOrder([{
      id: String(index), product_id: line.product_id, product_name: current.name, quantity: line.quantity,
      item_note: line.note, modifiers: [], configuration_snapshot: line
    }], [current]);
    const product = toCartProduct(current);
    return items.length
      ? { product, customization: items[0].customization, issue: null }
      : { product, customization: null, issue: "Состав блюда изменился. Выберите ингредиенты заново или удалите позицию." };
  });
  const prices = entries.map(entry => entry.customization ? toKopecks(getConfiguredCartUnitPrice(entry.product, entry.customization)) : null);
  const subtotal = prices.reduce<number>((sum, price, index) => sum + (price ?? 0) * cart[index].quantity, 0);
  return { entries, prices, subtotal };
}

export function cartPricesMatch(value: FormDataEntryValue | null, prices: Array<number | null>) {
  return typeof value === "string" && value === JSON.stringify(prices);
}
