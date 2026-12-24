"use server";

import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { getAdminActorHash, getCurrentStaff, isAdminAuthenticated } from "@/lib/admin-auth";
import { z } from "zod";
import { readOperatingWindow } from "@/lib/analytics/operating-hours";
import { getPostgresSql } from "@/lib/postgres/server";
import { writeAuditLog } from "@/lib/audit";
import { normalizeRussianPhone } from "@/lib/phone";
import { siteSettingsSchema } from "@/lib/settings-schema";
import { sanitizePublicContactPhone } from "@/lib/settings";
import { uploadImageToStorage } from "@/lib/storage-images";
import { createDatabaseServerClient } from "@/lib/database/server";

async function requireAdmin() {
  const isAuthed = await isAdminAuthenticated();

  if (!isAuthed) {
    redirect("/admin/login");
  }
}

const heroImageKeys = [
  "home_hero_image_url",
  "menu_hero_image_url",
  "business_hero_image_url",
  "careers_hero_image_url",
  "franchise_hero_image_url",
  "about_hero_image_url"
] as const;

const heroStorageKeys: Record<(typeof heroImageKeys)[number], string> = {
  home_hero_image_url: "home",
  menu_hero_image_url: "menu",
  business_hero_image_url: "business",
  careers_hero_image_url: "careers",
  franchise_hero_image_url: "franchise",
  about_hero_image_url: "about"
};

async function resolveHeroImageValue(formData: FormData, key: (typeof heroImageKeys)[number]) {
  if (formData.get(`clear_${key}`) === "on") {
    return null;
  }

  const file = formData.get(`${key}_file`);

  if (file instanceof File && file.size > 0) {
    const uploaded = await uploadImageToStorage({
      bucket: "hero",
      file,
      path: `${heroStorageKeys[key]}.webp`,
      upsert: true
    });

    if (uploaded.error) {
      redirect(`/admin/settings?error=${encodeURIComponent(uploaded.error)}`);
    }

    return uploaded.url;
  }

  const value = String(formData.get(key) || "").trim();
  return value || null;
}

function normalizeOptionalPhone(value: string | undefined) {
  if (!value) {
    return null;
  }

  const normalized = normalizeRussianPhone(value);
  return normalized === "+7" ? null : normalized;
}

export async function updateSiteSettingsAction(formData: FormData) {
  await requireAdmin();

  const parsed = siteSettingsSchema.safeParse({
    site_name: formData.get("site_name"),
    phone: formData.get("phone"),
    address: formData.get("address"),
    working_hours: formData.get("working_hours"),
    delivery_enabled: formData.get("delivery_enabled") === "on",
    pickup_enabled: formData.get("pickup_enabled") === "on",
    theme: formData.get("theme"),
    loyalty_enabled: formData.get("loyalty_enabled") === "on",
    loyalty_percent: formData.get("loyalty_percent"),
    loyalty_redemption_limit_percent: formData.get("loyalty_redemption_limit_percent"),
    hero_title: formData.get("hero_title"),
    hero_subtitle: formData.get("hero_subtitle"),
    home_hero_image_url: formData.get("home_hero_image_url"),
    menu_hero_image_url: formData.get("menu_hero_image_url"),
    business_hero_image_url: formData.get("business_hero_image_url"),
    careers_hero_image_url: formData.get("careers_hero_image_url"),
    franchise_hero_image_url: formData.get("franchise_hero_image_url"),
    about_hero_image_url: formData.get("about_hero_image_url"),
    telegram_url: formData.get("telegram_url"),
    tiktok_url: formData.get("tiktok_url")
  });

  if (!parsed.success) {
    redirect(`/admin/settings?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Проверьте поля")}`);
  }

  const database = createDatabaseServerClient();

  if (!database) {
    redirect("/admin/settings?error=database");
  }

  const heroImageValues = Object.fromEntries(
    await Promise.all(heroImageKeys.map(async (key) => [key, await resolveHeroImageValue(formData, key)]))
  );

  const { error } = await database.from("site_settings").upsert(
    {
      id: "main",
      ...parsed.data,
      phone: sanitizePublicContactPhone(normalizeOptionalPhone(parsed.data.phone)),
      address: parsed.data.address || null,
      working_hours: parsed.data.working_hours || null,
      telegram_url: parsed.data.telegram_url || null,
      tiktok_url: parsed.data.tiktok_url || null,
      hero_title: parsed.data.hero_title || null,
      hero_subtitle: parsed.data.hero_subtitle || null,
      ...heroImageValues
    },
    { onConflict: "id" }
  );

  if (error) {
    redirect(`/admin/settings?error=${encodeURIComponent(error.message)}`);
  }

  await writeAuditLog({
    action: "site_settings.update",
    actorRefHash: getAdminActorHash(),
    actorType: "admin",
    entityId: "main",
    entityType: "site_settings",
    metadata: {
      delivery_enabled: parsed.data.delivery_enabled,
      loyalty_enabled: parsed.data.loyalty_enabled,
      loyalty_redemption_limit_percent: parsed.data.loyalty_redemption_limit_percent,
      pickup_enabled: parsed.data.pickup_enabled,
      theme: parsed.data.theme
    },
    sourcePath: "/admin/settings"
  });
  updateTag("karimoff-analytics");
  revalidatePath("/admin/loyalty");
  revalidatePath("/legal/loyalty");
  revalidatePath("/");
  revalidatePath("/menu");
  revalidatePath("/business");
  revalidatePath("/careers");
  revalidatePath("/franchise");
  revalidatePath("/about");
  revalidatePath("/", "layout");
  revalidatePath("/admin/settings");
  redirect("/admin/settings?saved=1");
}

export async function updateLocationHoursAction(
  _previous: { error?: string; saved?: boolean } | null,
  formData: FormData
) {
  const staff = await getCurrentStaff();
  if (!staff || !["owner", "admin"].includes(staff.role)) redirect("/admin/login");
  const id = z.guid().safeParse(formData.get("location_id"));
  if (!id.success) return { error: "Выберите действующую точку." };
  const from = formData.get("from");
  const to = formData.get("to");
  const schedule = readOperatingWindow({ from, to });
  if (!schedule && (from !== "" || to !== "")) {
    return { error: "Укажите и открытие, и закрытие или очистите оба поля." };
  }
  const sql = getPostgresSql();
  try {
    const rows = await sql`
      update public.order_locations
      set metadata = case when ${schedule === null}
        then coalesce(metadata, '{}'::jsonb) - 'operating_hours'
        else jsonb_set(coalesce(metadata, '{}'::jsonb), '{operating_hours}', ${sql.json(schedule)}::jsonb)
      end
      where id = ${id.data}::uuid and is_active
      returning id
    `;
    if (!rows.length) return { error: "Точка недоступна. Обновите страницу." };
  } catch {
    return { error: "Не удалось сохранить часы работы. Повторите попытку." };
  }
  updateTag("karimoff-analytics");
  revalidatePath("/admin/settings");
  revalidatePath("/admin/analytics", "layout");
  await writeAuditLog({
    action: "order_location.hours.update",
    actorRefHash: getAdminActorHash(),
    actorType: "admin",
    entityId: id.data,
    entityType: "order_location",
    metadata: { schedule },
    sourcePath: "/admin/settings"
  });
  return { saved: true };
}
