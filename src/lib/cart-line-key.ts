import type { CartCustomization, CartLine, CartProduct } from "../components/cart/CartProvider";
import type { Product } from "./product-types";

export const CART_LINE_LIMIT = 20;
export const CART_LINE_COUNT_LIMIT = 50;

export const cartLineLimitMessage = `В одной позиции можно заказать не больше ${CART_LINE_LIMIT} порций.`;

export function toCartProduct(product: Product): CartProduct {
  return {
    id: product.id, name: product.name, slug: product.slug, price: product.price, image_url: product.image_url,
    weight: product.weight, category: product.category, serving_details: product.serving_details,
    modifier_options: product.modifier_options ?? [], modifier_groups: product.modifier_groups ?? []
  };
}

export function makeCartLineId(productId: string, customization: CartCustomization) {
  const removed = customization.removed.map(item => item.ingredient_id).sort().join(",");
  const extras = customization.extras.map(item => `${item.ingredient_id}:${item.quantity}`).sort().join(",");
  const groups = [...customization.modifierOptionIds].sort().join(",");
  return `${productId}:${removed}|${extras}|${groups}|${customization.note.trim()}`;
}

export function addCartLine(lines: CartLine[], added: CartLine): CartLine[] {
  if (!Number.isInteger(added.quantity) || added.quantity < 1) throw new Error("Выберите количество порций.");
  const existing = lines.find(line => line.lineId === added.lineId);
  const quantity = (existing?.quantity ?? 0) + added.quantity;
  if (quantity > CART_LINE_LIMIT) throw new Error(cartLineLimitMessage);
  if (!existing && lines.length >= CART_LINE_COUNT_LIMIT) {
    throw new Error(`В корзине может быть не больше ${CART_LINE_COUNT_LIMIT} позиций.`);
  }
  if (!existing) return [...lines, added];
  return lines.map(line => line === existing ? { ...added, quantity } : line);
}

export function changeCartLineCustomization(lines: CartLine[], lineId: string, customization: CartCustomization): CartLine[] {
  const edited = lines.find(line => line.lineId === lineId);
  if (!edited) throw new Error("Позиция изменилась в другой вкладке. Откройте её заново.");
  const nextLineId = makeCartLineId(edited.product.id, customization);
  if (nextLineId === lineId || !lines.some(line => line.lineId === nextLineId)) {
    return lines.map(line => line === edited ? { ...line, lineId: nextLineId, customization } : line);
  }
  return addCartLine(lines.filter(line => line !== edited), { ...edited, lineId: nextLineId, customization });
}
