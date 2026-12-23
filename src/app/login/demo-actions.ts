"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentCustomer, setCustomerSession } from "@/lib/customer-auth";
import { demoGuestDestination, localDemoOrigin } from "@/lib/demo-guest";
import { getPostgresSql } from "@/lib/postgres/server";

export async function enterDemoGuest(_previous: string | null, formData: FormData) {
  const site = localDemoOrigin(process.env);
  const request = await headers();
  if (!site || request.get("host") !== new URL(site).host || request.get("origin") !== site) {
    return "Вход доступен только в локальной демоверсии.";
  }

  try {
    if (!await getCurrentCustomer()) {
      // The identity is fixed by scripts/demo/analytics.sql. No client-supplied account identifier.
      const sql = getPostgresSql();
      const [guest] = await sql<{ id: string }[]>`
        select c.id
        from public.customers c join public.user_identities u on u.user_id = c.id
        where current_database() = 'acore_demo' and exists (
            select from pg_catalog.pg_tables where schemaname = 'demo' and tablename = 'history'
          )
          and c.id = md5('guest:regular-36')::uuid and c.phone ~ '^7000[0-9]{7}$'
          and u.provider = 'phone' and u.provider_user_id = 'demo-' || c.id::text
          and not exists (select from public.user_identities i where i.user_id = c.id
            and i.provider_user_id is distinct from 'demo-' || c.id::text)
      `;
      if (!guest) return "Демопрофиль пока не подготовлен. Откройте меню или попробуйте позже.";
      await setCustomerSession(guest.id);
    }
  } catch {
    return "Не удалось открыть демопрофиль. Попробуйте ещё раз.";
  }

  redirect(demoGuestDestination(formData.get("returnTo")));
}
