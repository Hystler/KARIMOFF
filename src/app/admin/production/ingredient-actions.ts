"use server";

import { revalidatePath } from "next/cache";
import { getAdminActorHash, isAdminAuthenticated } from "@/lib/admin-auth";
import { writeAuditLog } from "@/lib/audit";
import { createDatabaseServerClient } from "@/lib/database/server";
import { ingredientFormSchema, ingredientPriceSchema } from "@/lib/ingredient-schema";
import { getAdminIngredientById, type Ingredient } from "@/lib/ingredients";
import { getPostgresSql } from "@/lib/postgres/server";

const purchaseUnits = {
  g: { unit: "g", factor: 1 },
  kg: { unit: "g", factor: 1000 },
  ml: { unit: "ml", factor: 1 },
  l: { unit: "ml", factor: 1000 },
  pcs: { unit: "pcs", factor: 1 }
} as const;

function cleanName(name: string) {
  return name.trim().replace(/\s+/gu, " ");
}

function decimal(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || !/^\d+(?:[.,]\d+)?$/.test(value.trim())) return NaN;
  return Number(value.trim().replace(",", "."));
}

type Result = { ingredient: Ingredient } | { error: string };

export async function createProductionIngredientAction(formData: FormData): Promise<Result> {
  if (!await isAdminAuthenticated()) return { error: "Сессия закончилась. Войдите заново, чтобы сохранить ингредиент." };
  const database = createDatabaseServerClient();
  if (!database) return { error: "База данных недоступна." };

  const existingId = formData.get("existing_id");
  const kind = formData.get("kind");
  if (kind !== "raw" && kind !== "output") return { error: "Выберите вид ингредиента." };

  const raw = kind === "raw";
  const packageMode = formData.get("price_mode") === "package";
  const purchaseUnit = formData.get("unit");
  const quantity = packageMode ? decimal(formData.get("quantity")) : 1;
  const price = raw ? decimal(formData.get("price")) : 0;
  const conversion = typeof purchaseUnit === "string" && Object.hasOwn(purchaseUnits, purchaseUnit)
    ? purchaseUnits[purchaseUnit as keyof typeof purchaseUnits]
    : undefined;
  const packageSize = raw && conversion ? quantity * conversion.factor : null;
  const cost = packageSize ? price / packageSize : 0;
  if (raw && (!packageSize || !Number.isFinite(packageSize))) return { error: "Укажите размер упаковки больше нуля." };
  if (raw && (!Number.isFinite(price) || price <= 0 || !Number.isFinite(cost) || cost <= 0)) {
    return { error: "Укажите закупочную цену больше нуля." };
  }

  if (existingId !== null) {
    if (!raw) return { error: "Выберите сырьё." };
    const parsedPrice = ingredientPriceSchema.safeParse({
      id: existingId,
      package_size: packageSize,
      package_price: price,
      waste_percent: 0
    });
    if (!parsedPrice.success) return { error: parsedPrice.error.issues[0].message };
    const { ingredient: existing } = await getAdminIngredientById(parsedPrice.data.id);
    if (!existing?.is_active) return { error: "Ингредиент недоступен." };
    if (conversion?.unit !== existing.unit) return { error: "Выберите единицу закупки, подходящую для этого сырья." };
    const priceFields = { package_size: packageSize, package_price: price, cost_per_unit: cost };
    const { data, error } = await database.from("ingredients").update(priceFields)
      .eq("id", existing.id)
      .eq("unit", existing.unit)
      .eq("is_active", true)
      .eq("cost_per_unit", 0)
      .select("updated_at")
      .maybeSingle();

    if (error) return { error: "Не удалось сохранить цену. Попробуйте ещё раз." };
    if (!data) return { error: "У сырья уже есть цена или его данные изменились. Обновите страницу." };

    await writeAuditLog({
      action: "ingredient.price_update",
      actorRefHash: getAdminActorHash(),
      actorType: "admin",
      entityId: existing.id,
      entityType: "ingredient",
      metadata: priceFields,
      sourcePath: "/admin/production"
    });
    revalidateIngredientViews();
    return { ingredient: { ...existing, ...priceFields, updated_at: data.updated_at ? String(data.updated_at) : null } };
  }

  const name = formData.get("name");
  const parsed = ingredientFormSchema.safeParse({
    name: typeof name === "string" ? cleanName(name) : "",
    unit: raw ? conversion?.unit : purchaseUnit,
    waste_percent: 0,
    sort_order: 100,
    is_active: true
  });
  if (!parsed.success) {
    const [issue] = parsed.error.issues;
    return { error: issue.path[0] === "name" ? issue.message : "Выберите единицу измерения." };
  }

  const fields = {
    ...parsed.data,
    category: null,
    cost_per_unit: cost,
    package_size: packageSize,
    package_price: raw ? price : null,
    nutrition_basis_quantity: parsed.data.unit === "pcs" ? 1 : 100,
    calories_kcal: null,
    proteins_g: null,
    fats_g: null,
    carbohydrates_g: null
  };

  const result = await getPostgresSql().begin(async (sql): Promise<Result> => {
    // Serialize concurrent quick-adds of the same name without blocking stock updates.
    const normalizedName = fields.name.toLocaleLowerCase("ru");
    await sql`select pg_advisory_xact_lock(hashtextextended(${"ingredient:" + normalizedName}, 0))`;
    const names = await sql<{ name: string | null; is_active: boolean | null }[]>`
      select name, is_active from public.ingredients
    `;
    const matches = names.filter((row) => cleanName(row.name ?? "").toLocaleLowerCase("ru") === normalizedName);
    if (matches.length) {
      return {
        error: matches.some((row) => row.is_active !== false)
          ? "Ингредиент с таким названием уже есть. Выберите его в списке."
          : "Ингредиент с таким названием в архиве. Восстановите его в разделе «Ингредиенты»."
      };
    }

    const [row] = await sql<Pick<Ingredient, "id" | "created_at" | "updated_at">[]>`
      insert into public.ingredients ${sql(fields)}
      returning id, created_at::text, updated_at::text
    `;
    return { ingredient: { ...fields, ...row } };
  }).catch((): Result => ({ error: "Не удалось сохранить ингредиент. Попробуйте ещё раз." }));

  if ("error" in result) return result;

  await writeAuditLog({
    action: "ingredient.create",
    actorRefHash: getAdminActorHash(),
    actorType: "admin",
    entityId: result.ingredient.id,
    entityType: "ingredient",
    metadata: { name: fields.name, unit: fields.unit, kind },
    sourcePath: "/admin/production"
  });

  revalidateIngredientViews();
  return result;
}

function revalidateIngredientViews() {
  for (const path of ["/admin/ingredients", "/admin/ingredients/prices", "/admin/products", "/admin/economics", "/admin/inventory"]) {
    revalidatePath(path);
  }
}
