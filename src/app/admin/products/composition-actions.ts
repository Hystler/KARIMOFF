"use server";

import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import { createDatabaseServerClient } from "@/lib/database/server";
import { ingredientUnitSchema, productIngredientFormSchema } from "@/lib/ingredient-schema";
import { convertProductionQuantity, productionUnitFamily, productionUnitLabels } from "@/lib/production-calculations";

const identifierSchema = z.guid();
type CompositionResult = { ok: true } | { ok: false; message: string };

async function requireAdmin() {
  if (!(await isAdminAuthenticated())) redirect("/admin/login");
}

function revalidateProductComposition(productId: string) {
  updateTag("karimoff-analytics");
  revalidatePath(`/admin/products/${productId}/edit`);
  revalidatePath("/admin/economics");
}

function compositionSaveError(message: string) {
  if (message.includes("product_ingredients_station_check")) return "Выберите допустимую кухонную станцию.";
  if (message.includes("Единица состава")) return "Единица учёта изменилась. Обновите страницу и проверьте количества.";
  return "Не удалось сохранить строку состава.";
}

async function saveProductIngredient(formData: FormData, existing: boolean): Promise<CompositionResult> {
  const id = identifierSchema.safeParse(formData.get("id"));
  if (existing && !id.success) return { ok: false, message: "Не найдена строка состава." };

  const parsed = productIngredientFormSchema.safeParse({
    product_id: formData.get("product_id"),
    ingredient_id: formData.get("ingredient_id"),
    quantity: formData.get("quantity"),
    unit: formData.get("unit"),
    sort_order: formData.get("sort_order") || 100,
    is_removable: formData.get("is_removable") === "on",
    is_extra_available: formData.get("is_extra_available") === "on",
    extra_quantity: formData.get("extra_quantity") || 0,
    extra_price: formData.get("extra_price") || 0,
    max_extra_quantity: formData.get("max_extra_quantity") || 1,
    preparation_step: formData.get("preparation_step") || "",
    preparation_note: formData.get("preparation_note") || "",
    preparation_image_url: formData.get("preparation_image_url") || "",
    station: formData.get("station") || "",
    preparation_time_seconds: formData.get("preparation_time_seconds") || 0
  });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Проверьте состав." };

  const database = createDatabaseServerClient();
  if (!database) return { ok: false, message: "База данных не подключена." };
  const { product_id: productId, ...line } = parsed.data;
  const { data: ingredient, error: ingredientError } = await database
    .from("ingredients").select("unit").eq("id", line.ingredient_id).maybeSingle();
  const ingredientUnit = ingredientUnitSchema.safeParse(ingredient?.unit);
  if (ingredientError || !ingredientUnit.success) return { ok: false, message: "Не удалось найти единицу учёта ингредиента." };
  if (productionUnitFamily(line.unit) !== productionUnitFamily(ingredientUnit.data)) {
    return { ok: false, message: `Выберите единицу, совместимую с «${productionUnitLabels[ingredientUnit.data]}».` };
  }
  const quantity = convertProductionQuantity(line.quantity, line.unit, ingredientUnit.data);
  const extraQuantity = convertProductionQuantity(line.extra_quantity, line.unit, ingredientUnit.data);
  if (!Number.isFinite(quantity) || !Number.isFinite(extraQuantity)) {
    return { ok: false, message: "Проверьте количество ингредиента." };
  }

  const row = {
    ...line,
    unit: ingredientUnit.data,
    quantity,
    extra_quantity: extraQuantity,
    preparation_step: line.preparation_step || null,
    preparation_note: line.preparation_note || null,
    preparation_image_url: line.preparation_image_url || null,
    station: line.station || null,
    preparation_time_seconds: line.preparation_time_seconds || null
  };
  const mutation = existing && id.success
    ? database.from("product_ingredients").update(row).eq("id", id.data).eq("product_id", productId)
    : database.from("product_ingredients").insert({ ...row, product_id: productId });
  const { data, error } = await mutation.select("id").maybeSingle();

  if (error || !data) return { ok: false, message: compositionSaveError(error?.message ?? "") };
  revalidateProductComposition(productId);
  return { ok: true };
}

export async function addProductIngredientAction(formData: FormData) {
  await requireAdmin();
  return saveProductIngredient(formData, false);
}

export async function updateProductIngredientAction(formData: FormData) {
  await requireAdmin();
  return saveProductIngredient(formData, true);
}

export async function deleteProductIngredientAction(formData: FormData): Promise<CompositionResult> {
  await requireAdmin();

  const id = identifierSchema.safeParse(formData.get("id"));
  const productId = identifierSchema.safeParse(formData.get("product_id"));
  if (!id.success || !productId.success) return { ok: false, message: "Не найдена строка состава." };

  const database = createDatabaseServerClient();
  if (!database) return { ok: false, message: "База данных не подключена." };

  const { data, error } = await database.from("product_ingredients").delete()
    .eq("id", id.data).eq("product_id", productId.data).select("id").maybeSingle();
  if (error || !data) return { ok: false, message: "Не удалось удалить строку состава." };

  revalidateProductComposition(productId.data);
  return { ok: true };
}
