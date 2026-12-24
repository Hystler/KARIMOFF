import type { CartLine } from "../components/cart/CartProvider";
import type { RepeatCartItem } from "./repeat-order";
import { addCartLine, makeCartLineId, toCartProduct } from "./cart-line-key";

export function buildReplacementCartLines(items: RepeatCartItem[]): CartLine[] {
  let lines: CartLine[] = [];
  for (const { product, quantity, customization } of items) {
    const lineId = makeCartLineId(product.id, customization);
    lines = addCartLine(lines, { lineId, product: toCartProduct(product), quantity, customization });
  }
  return lines;
}
