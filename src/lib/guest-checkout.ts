import "server-only";

import { getConfiguredCartUnitPrice } from "@/lib/cart-pricing";
import { localDemoOrigin } from "@/lib/demo-guest";
import { formatRub } from "@/lib/format";
import { createOrderSchema, type OrderActionState } from "@/lib/order-schema";
import { validateSameDayMoscowRequestedAt } from "@/lib/order-time";
import { getActiveProductsByIds } from "@/lib/products";
import { prepareRepeatOrder } from "@/lib/repeat-order";
import { getSiteSettings } from "@/lib/settings";

// Read-only pickup rehearsal. Use the same current product and modifier validation as a repeat order.
export async function previewGuestCheckout(form: FormData): Promise<OrderActionState> {
  if (!localDemoOrigin(process.env)) return { status: "error", message: "Проверка доступна только в локальной демоверсии." };
  let cart: unknown;
  try {
    cart = JSON.parse(String(form.get("cart") || "[]"));
  } catch {
    return { status: "error", message: "Не удалось прочитать корзину." };
  }
  const request = createOrderSchema.safeParse({
    cart,
    delivery_type: form.get("delivery_type"),
    fulfillment_mode: form.get("fulfillment_mode"),
    requested_at: form.get("requested_at") || "",
    comment: form.get("comment") || "",
    receipt_email: "demo-checkout@invalid.example"
  });
  if (!request.success) return { status: "error", message: request.error.issues[0]?.message ?? "Проверьте заказ." };
  const order = request.data;
  if (order.delivery_type !== "pickup") return { status: "error", message: "В демоверсии доступен только самовывоз." };
  if (order.fulfillment_mode === "scheduled") {
    const time = validateSameDayMoscowRequestedAt(order.requested_at || "");
    if (!time.ok) return { status: "error", message: time.message };
  }

  try {
    const [settings, products] = await Promise.all([
      getSiteSettings(),
      getActiveProductsByIds(order.cart.map(line => line.product_id))
    ]);
    if (!settings.pickup_enabled) return { status: "error", message: "Самовывоз временно недоступен." };
    const { items, issues } = prepareRepeatOrder(order.cart.map(line => ({
      id: line.product_id,
      product_id: line.product_id,
      product_name: "",
      quantity: line.quantity,
      item_note: line.note,
      modifiers: [],
      configuration_snapshot: line
    })), products);
    if (issues.length) return { status: "error", message: "Состав меню изменился. Проверьте блюда и добавки в корзине." };
    const total = items.reduce((sum, item) =>
      sum + getConfiguredCartUnitPrice(item.product, item.customization) * item.quantity, 0);
    return {
      status: "success",
      stagingPreview: true,
      message: `По текущему меню заказ стоит ${formatRub(total, 2)}. Оплата и отправка на кухню отключены. Блюда остались в корзине.`
    };
  } catch {
    return { status: "error", message: "Не удалось проверить меню. Попробуйте ещё раз." };
  }
}
