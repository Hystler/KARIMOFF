import "server-only";

import { cache } from "react";
import { getCurrentCustomer } from "@/lib/customer-auth";
import { getPostgresSql } from "@/lib/postgres/server";
import { isPublicMenuProduct } from "@/lib/products";

export type GuestMenu = { name: string; favouriteIds: string[] | null };

// Request-scoped. The browser needs no customer id, phone or date of birth to render the menu.
export const getGuestMenu = cache(async (): Promise<GuestMenu | null> => {
  const guest = await getCurrentCustomer();
  if (!guest) return null;
  try {
    const sql = getPostgresSql();
    const rows = await sql<{ id: string; category: string }[]>`
      select p.id, p.category
      from public.customer_favourites f join public.products p on p.id = f.product_id
      where f.customer_id = ${guest.id}::uuid and p.is_active
      order by f.created_at desc, p.id
    `;
    return { name: guest.name, favouriteIds: rows.filter(isPublicMenuProduct).map(row => row.id) };
  } catch {
    // A failure in bookmarks should not block an order or hide the signed-in state.
    return { name: guest.name, favouriteIds: null };
  }
});
