import { z } from "zod";

export const itemSchema = z.object({
  product_id: z.guid(),
  quantity: z.number().int().min(1).max(20),
  removed_ingredient_ids: z.array(z.guid()).max(50).default([]),
  extras: z
    .array(
      z.object({
        ingredient_id: z.guid(),
        quantity: z.number().int().min(1).max(20)
      })
    )
    .max(30)
    .default([]),
  modifier_option_ids: z.array(z.string().uuid()).max(20).default([]),
  note: z.string().trim().max(300).default("")
});
