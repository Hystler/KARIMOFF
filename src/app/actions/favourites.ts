"use server";

import { assertTrustedRequestOrigin } from "@/lib/security/csrf";
import { refresh } from "next/cache";
import { z } from "zod";
import { getCurrentCustomer } from "@/lib/customer-auth";
import { getPostgresSql } from "@/lib/postgres/server";
import { isPublicMenuProduct } from "@/lib/products";

export async function setFavouriteAction(productId: string, saved: boolean): Promise<string | null> {
  await assertTrustedRequestOrigin();
  if (!z.guid().safeParse(productId).success || typeof saved !== "boolean") return "Проверьте выбранное блюдо.";
  const guest = await getCurrentCustomer();
  if (!guest) return "Войдите в профиль ещё раз.";
  try {
    const sql = getPostgresSql();
    if (saved) {
      const [product] = await sql<{ category: string }[]>`
        select category from public.products where id = ${productId}::uuid and is_active
      `;
      if (!product || !isPublicMenuProduct(product)) return "Этого блюда сейчас нет в меню.";
      await sql`
        insert into public.customer_favourites(customer_id, product_id)
        values (${guest.id}::uuid, ${productId}::uuid) on conflict do nothing
      `;
    } else {
      await sql`
        delete from public.customer_favourites
        where customer_id = ${guest.id}::uuid and product_id = ${productId}::uuid
      `;
    }
  } catch {
    return "Не удалось обновить избранное. Попробуйте ещё раз.";
  }
  refresh();
  return null;
}
