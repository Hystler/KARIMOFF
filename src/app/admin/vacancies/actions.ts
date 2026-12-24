"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import { createDatabaseServerClient } from "@/lib/database/server";
import { vacancyFormSchema, type VacancyFormError, type VacancyFormInput } from "@/lib/vacancy-schema";

async function requireAdmin() {
  const isAuthed = await isAdminAuthenticated();

  if (!isAuthed) {
    redirect("/admin/login");
  }
}

function getDatabaseOrRedirect() {
  const database = createDatabaseServerClient();

  if (!database) {
    redirect("/admin/vacancies?error=database");
  }

  return database;
}

function getVacancyId(formData: FormData) {
  const id = String(formData.get("id") || "");

  if (!id) {
    redirect("/admin/vacancies?error=missing_id");
  }

  return id;
}

function parseVacancyForm(formData: FormData) {
  return vacancyFormSchema.safeParse({
    title: formData.get("title"),
    slug: formData.get("slug"),
    department: formData.get("department"),
    employment_type: formData.get("employment_type"),
    salary_from: formData.get("salary_from") || undefined,
    salary_to: formData.get("salary_to") || undefined,
    salary_unit: formData.get("salary_unit") || "hour",
    location: formData.get("location"),
    schedule: formData.get("schedule"),
    description: formData.get("description"),
    requirements: formData.get("requirements"),
    responsibilities: formData.get("responsibilities"),
    benefits: formData.get("benefits"),
    sort_order: formData.get("sort_order") || 100,
    is_active: formData.get("is_active") === "on"
  });
}

function nullableText(value: string | undefined) {
  return value && value.length > 0 ? value : null;
}

function nullableNumber(value: number | undefined) {
  return value === undefined || Number.isNaN(value) ? null : value;
}

function toPayload(data: VacancyFormInput) {
  return {
    title: data.title,
    slug: data.slug,
    department: nullableText(data.department),
    employment_type: nullableText(data.employment_type),
    salary_from: nullableNumber(data.salary_from),
    salary_to: nullableNumber(data.salary_to),
    salary_unit: data.salary_unit || "hour",
    location: nullableText(data.location),
    schedule: nullableText(data.schedule),
    description: nullableText(data.description),
    requirements: nullableText(data.requirements),
    responsibilities: nullableText(data.responsibilities),
    benefits: nullableText(data.benefits),
    sort_order: data.sort_order,
    is_active: data.is_active
  };
}

function revalidateVacancyViews() {
  revalidatePath("/admin");
  revalidatePath("/admin/vacancies");
  revalidatePath("/careers");
}

async function saveVacancy(formData: FormData, id?: string): Promise<VacancyFormError> {
  const parsed = parseVacancyForm(formData);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { field: String(issue?.path[0] ?? ""), message: issue?.message ?? "Проверьте поля." };
  }

  const database = createDatabaseServerClient();
  if (!database) return { message: "Нет подключения к базе. Попробуйте сохранить ещё раз." };

  const payload = toPayload(parsed.data);
  const { error } = id
    ? await database.from("vacancies").update(payload).eq("id", id).select("id").single()
    : await database.from("vacancies").insert(payload);

  if (error?.code === "23505") {
    const candidates = Array.from({ length: 20 }, (_, index) => {
      const suffix = `-${index + 2}`;
      return parsed.data.slug.slice(0, 140 - suffix.length) + suffix;
    });
    const lookup = await database.from("vacancies").select("slug").in("slug", candidates);
    const taken = new Set(Array.isArray(lookup.data) ? lookup.data.map(row => String(row.slug)) : []);
    return {
      field: "slug",
      message: "Этот адрес уже занят. Укажите другой.",
      suggestedSlug: lookup.error ? undefined : candidates.find(value => !taken.has(value))
    };
  }
  if (error) return { message: "Не удалось сохранить вакансию. Проверьте данные и повторите попытку." };

  revalidateVacancyViews();
  redirect("/admin/vacancies?saved=1");
}

export async function createVacancyAction(_previous: VacancyFormError | null, formData: FormData) {
  await requireAdmin();
  return saveVacancy(formData);
}

export async function updateVacancyAction(_previous: VacancyFormError | null, formData: FormData) {
  await requireAdmin();
  return saveVacancy(formData, getVacancyId(formData));
}

export async function toggleVacancyActiveAction(formData: FormData) {
  await requireAdmin();

  const id = getVacancyId(formData);
  const nextActive = String(formData.get("next_active") || "") === "true";
  const database = getDatabaseOrRedirect();
  const { error } = await database.from("vacancies").update({ is_active: nextActive }).eq("id", id);

  if (error) {
    redirect("/admin/vacancies?error=save_failed");
  }

  revalidateVacancyViews();
  redirect("/admin/vacancies?saved=1");
}

export async function deleteVacancyAction(formData: FormData) {
  await requireAdmin();

  const id = getVacancyId(formData);
  const database = getDatabaseOrRedirect();
  const { error } = await database.from("vacancies").delete().eq("id", id);

  if (error) {
    redirect("/admin/vacancies?error=delete_failed");
  }

  revalidateVacancyViews();
  redirect("/admin/vacancies?deleted=1");
}
