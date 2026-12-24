"use client";

import { useActionState, useEffect, useRef, useState, type ChangeEvent } from "react";
import { salaryRangeMessage, type VacancyFormError } from "@/lib/vacancy-schema";
import { BRAND_NAME } from "@/lib/brand";
import type { Vacancy } from "@/lib/vacancies";

type VacancyFormProps = {
  action: (previous: VacancyFormError | null, formData: FormData) => Promise<VacancyFormError>;
  submitLabel: string;
  vacancy?: Vacancy | null;
};

const salaryUnits = [
  { value: "hour", label: "в час" },
  { value: "shift", label: "за смену" },
  { value: "month", label: "в месяц" }
];

export function VacancyForm({ action, submitLabel, vacancy }: VacancyFormProps) {
  const [failure, save, pending] = useActionState(action, null);
  const [dismissed, setDismissed] = useState<VacancyFormError | null>(null);
  const [draft, setDraft] = useState<Partial<Record<keyof Vacancy, string>>>({});
  const [active, setActive] = useState(vacancy?.is_active ?? true);
  const form = useRef<HTMLFormElement>(null);

  const value = (name: keyof Vacancy, fallback = "") => draft[name] ?? String(vacancy?.[name] ?? fallback);
  const from = value("salary_from");
  const to = value("salary_to");
  const inverted = Boolean(from && to && Number(from) > Number(to));
  const error: VacancyFormError | null = inverted ? { field: "salary_to", message: salaryRangeMessage }
    : failure !== dismissed ? failure : null;

  useEffect(() => {
    if (failure?.field) {
      const input = form.current?.elements.namedItem(failure.field);
      if (input instanceof HTMLElement) input.focus();
    }
  }, [failure]);

  const edit = (name: keyof Vacancy, next: string) => {
    setDraft(previous => ({ ...previous, [name]: next }));
    if (!failure?.field || name === failure.field || (failure.field === "salary_to" && name === "salary_from")) {
      setDismissed(failure);
    }
  };
  const field = (name: keyof Vacancy, fallback = "") => ({
    name,
    value: value(name, fallback),
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      edit(name, event.target.value),
    "aria-invalid": error?.field === name || undefined,
    "aria-describedby": error?.field === name ? "vacancy-error" : undefined
  });
  const suggestedSlug = error?.suggestedSlug;
  const warning = error && (
    <span id="vacancy-error" role="alert" className="block text-sm font-semibold text-[var(--admin-danger-text)]">
      {error.message}
    </span>
  );

  return (
    <form ref={form} action={save} aria-busy={pending} onReset={event => event.preventDefault()}
      className="mt-8 grid gap-5 rounded-lg border border-karimoff-line bg-white p-5 shadow-card sm:p-7 [&_[aria-invalid=true]]:border-[var(--admin-danger-text)]">
      {vacancy ? <input type="hidden" name="id" value={vacancy.id} /> : null}

      <div className="grid gap-5 md:grid-cols-2">
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          Название
          <input {...field("title")} required className="rounded-lg border border-karimoff-line bg-white px-4 py-3 outline-none transition focus:border-karimoff-orange focus:shadow-[0_0_0_4px_rgba(112,66,211,0.10)]" placeholder="Повар" />
        </label>
        <div className="grid gap-2 text-sm font-semibold text-karimoff-black">
          <label htmlFor="vacancy-slug">Адрес вакансии</label>
          <input id="vacancy-slug" {...field("slug")} required maxLength={140} className="min-w-0 rounded-lg border border-karimoff-line bg-white px-4 py-3 outline-none transition focus:border-karimoff-orange" placeholder="cook" />
          {error?.field === "slug" && warning}
          {error?.field === "slug" && suggestedSlug && (
            <button type="button" className="w-fit text-left text-[var(--admin-accent-text)] underline [overflow-wrap:anywhere]"
              onClick={() => edit("slug", suggestedSlug)}>
              Использовать {suggestedSlug}
            </button>
          )}
        </div>
      </div>

      <div className="grid gap-5 md:grid-cols-3">
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          Отдел
          <input {...field("department")} className="rounded-lg border border-karimoff-line bg-white px-4 py-3 outline-none transition focus:border-karimoff-orange" placeholder="Кухня" />
        </label>
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          Занятость
          <input {...field("employment_type")} className="rounded-lg border border-karimoff-line bg-white px-4 py-3 outline-none transition focus:border-karimoff-orange" placeholder="Сменный график" />
        </label>
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          Локация
          <input {...field("location")} className="rounded-lg border border-karimoff-line bg-white px-4 py-3 outline-none transition focus:border-karimoff-orange" placeholder={`Точка ${BRAND_NAME}`} />
        </label>
      </div>

      <div className="grid gap-5 md:grid-cols-4">
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          Зарплата от
          <input {...field("salary_from")} type="number" min="0" step="1" className="rounded-lg border border-karimoff-line bg-white px-4 py-3 outline-none transition focus:border-karimoff-orange" placeholder="450" />
        </label>
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          Зарплата до
          <input {...field("salary_to")} type="number" min="0" step="1" className="rounded-lg border border-karimoff-line bg-white px-4 py-3 outline-none transition focus:border-karimoff-orange" />
          {error?.field === "salary_to" && warning}
        </label>
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          Единица
          <select {...field("salary_unit", "hour")} className="rounded-lg border border-karimoff-line bg-white px-4 py-3 outline-none transition focus:border-karimoff-orange">
            {salaryUnits.map((unit) => (
              <option key={unit.value} value={unit.value}>
                {unit.label}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          Порядок
          <input {...field("sort_order", "100")} type="number" min="0" step="1" className="rounded-lg border border-karimoff-line bg-white px-4 py-3 outline-none transition focus:border-karimoff-orange" />
        </label>
      </div>

      <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
        График
        <input {...field("schedule")} className="rounded-lg border border-karimoff-line bg-white px-4 py-3 outline-none transition focus:border-karimoff-orange" placeholder="2/2, гибкий, по договорённости" />
      </label>

      <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
        Короткое описание
        <textarea {...field("description")} rows={4} className="resize-none rounded-lg border border-karimoff-line bg-white px-4 py-3 leading-6 outline-none transition focus:border-karimoff-orange" placeholder="Коротко о роли" />
      </label>

      <div className="grid gap-5 md:grid-cols-3">
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          Требования
          <textarea {...field("requirements")} rows={5} className="resize-none rounded-lg border border-karimoff-line bg-white px-4 py-3 leading-6 outline-none transition focus:border-karimoff-orange" />
        </label>
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          Обязанности
          <textarea {...field("responsibilities")} rows={5} className="resize-none rounded-lg border border-karimoff-line bg-white px-4 py-3 leading-6 outline-none transition focus:border-karimoff-orange" />
        </label>
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          Условия
          <textarea {...field("benefits")} rows={5} className="resize-none rounded-lg border border-karimoff-line bg-white px-4 py-3 leading-6 outline-none transition focus:border-karimoff-orange" />
        </label>
      </div>

      <label className="flex items-center gap-3 rounded-lg border border-karimoff-line px-4 py-3 text-sm font-semibold text-karimoff-black">
        <input name="is_active" type="checkbox" checked={active} onChange={event => setActive(event.target.checked)} className="h-5 w-5 accent-karimoff-orange" />
        Показывать на сайте
      </label>

      {error && error.field !== "slug" && error.field !== "salary_to" && warning}
      <button type="submit" disabled={pending || inverted} className="w-fit disabled:cursor-not-allowed disabled:opacity-60 rounded-full border border-karimoff-orange bg-karimoff-orange px-6 py-4 text-sm font-bold text-white shadow-[0_16px_34px_rgba(112,66,211,0.2)] transition hover:-translate-y-0.5 hover:bg-[#5d31b6] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-karimoff-orange active:translate-y-0">
        {pending ? "Сохраняем…" : submitLabel}
      </button>
    </form>
  );
}
