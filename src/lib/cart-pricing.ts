import type { CartCustomization } from "@/components/cart/CartProvider";
import type { Product } from "./product-types";

export function getConfiguredCartUnitPrice(product: Pick<Product, "price" | "modifier_groups">, customization: CartCustomization) {
  const extras = customization.extras.reduce(
    (sum, extra) => sum + extra.unit_price * extra.quantity,
    0
  );
  const selectedOptions = new Map(
    (product.modifier_groups ?? []).flatMap((group) =>
      group.options.map((option) => [option.id, option] as const)
    )
  );
  const groups = customization.modifierOptionIds.reduce(
    (sum, optionId) => sum + (selectedOptions.get(optionId)?.price_delta ?? 0),
    0
  );

  return product.price + extras + groups;
}
