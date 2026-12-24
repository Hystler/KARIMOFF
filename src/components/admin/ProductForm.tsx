"use client";

import { useState, type ReactNode } from "react";
import type { Product } from "@/lib/product-types";
import { adminProductCategoryOptions } from "@/lib/product-categories";

type ProductFormProps = {
  action: (formData: FormData) => void | Promise<void>;
  product?: Product | null;
  submitLabel: string;
  compositionEditor?: ReactNode;
};

export function ProductForm({ action, product, submitLabel, compositionEditor }: ProductFormProps) {
  const [dirty, setDirty] = useState(false);
  const currentCategory = product?.category ?? "Бургеры";
  const categoryOptions = adminProductCategoryOptions.includes(currentCategory)
    ? adminProductCategoryOptions
    : [currentCategory, ...adminProductCategoryOptions];

  return (
    <form action={action} onChange={() => setDirty(true)} className="mt-8 grid gap-5 rounded-lg border border-karimoff-line bg-white p-5 shadow-card sm:p-7">
      {product ? <input type="hidden" name="id" value={product.id} /> : null}

      <div className="grid gap-5 md:grid-cols-2">
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          Название
          <input
            name="name"
            required
            defaultValue={product?.name ?? ""}
            className="min-h-12 rounded-lg border border-karimoff-line bg-white px-4 py-3 text-sm outline-none transition focus:border-karimoff-orange"
            placeholder="Название позиции"
          />
        </label>
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          Slug
          <input
            name="slug"
            required
            defaultValue={product?.slug ?? ""}
            className="min-h-12 rounded-lg border border-karimoff-line bg-white px-4 py-3 text-sm outline-none transition focus:border-karimoff-orange"
            placeholder="nazvanie-pozitsii"
          />
        </label>
      </div>

      <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
        Короткое описание для гостя
        <textarea
          name="description"
          rows={4}
          defaultValue={product?.description ?? ""}
          className="resize-none rounded-lg border border-karimoff-line bg-white px-4 py-3 text-sm leading-6 outline-none transition focus:border-karimoff-orange"
          placeholder="Честно опишите вкус и особенности блюда в 1–3 предложениях"
        />
        <span className="text-xs font-medium leading-5 text-karimoff-muted">
          Это текст для карточки и страницы товара. Фактический состав редактируется отдельно в блоке «Состав и себестоимость».
        </span>
      </label>

      <div className="grid gap-5 md:grid-cols-3">
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          Категория
          <select
            name="category"
            required
            defaultValue={product?.category ?? "Бургеры"}
            className="rounded-lg border border-karimoff-line bg-white px-4 py-3 text-sm outline-none transition focus:border-karimoff-orange"
          >
            {categoryOptions.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          Цена, ₽
          <input
            name="price"
            required
            type="number"
            min="0"
            step="1"
            defaultValue={product?.price ?? 0}
            className="rounded-lg border border-karimoff-line bg-white px-4 py-3 text-sm outline-none transition focus:border-karimoff-orange"
          />
        </label>
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          Порядок
          <input
            name="sort_order"
            required
            type="number"
            min="0"
            step="1"
            defaultValue={product?.sort_order ?? 100}
            className="rounded-lg border border-karimoff-line bg-white px-4 py-3 text-sm outline-none transition focus:border-karimoff-orange"
          />
        </label>
      </div>

      <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
        Ссылка на фото
        <input
          name="image_url"
          defaultValue={product?.image_url ?? ""}
          className="rounded-lg border border-karimoff-line bg-white px-4 py-3 text-sm outline-none transition focus:border-karimoff-orange"
          placeholder="/assets/products/photo.webp или https://…"
        />
        {!product ? (
          <span className="text-xs leading-5 text-karimoff-muted">
            Несколько фото можно добавить после создания товара на странице редактирования.
          </span>
        ) : (
          <span className="text-xs leading-5 text-karimoff-muted">
            Фото по ссылке видно в меню, пока в разделе «Фотографии товара» нет загруженных снимков.
          </span>
        )}
      </label>

      <div className="grid gap-5 md:grid-cols-2">
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          Вес / объём порции
          <input
            name="weight"
            defaultValue={product?.weight ?? ""}
            className="rounded-lg border border-karimoff-line bg-white px-4 py-3 text-sm outline-none transition focus:border-karimoff-orange"
            placeholder="Например, 320 г"
          />
        </label>
        <label className="grid gap-2 text-sm font-semibold text-karimoff-black">
          Аллергены
          <input
            name="allergens"
            defaultValue={product?.allergens?.join(", ") ?? ""}
            className="rounded-lg border border-karimoff-line bg-white px-4 py-3 text-sm outline-none transition focus:border-karimoff-orange"
            placeholder="Заполняйте только подтверждённые сведения"
          />
          <span className="text-xs font-medium leading-5 text-amber-700">
            Если точный перечень не подтверждён, оставьте поле пустым. Не генерируйте аллергены автоматически.
          </span>
        </label>
      </div>

      {compositionEditor ?? (
        <div className="rounded-lg border border-karimoff-line bg-karimoff-cream px-4 py-4">
          <p className="text-sm font-bold text-karimoff-black">КБЖУ рассчитывается автоматически</p>
          <p className="mt-1 text-xs font-medium leading-5 text-karimoff-muted">
            Измените рецептуру ниже: значения складываются из КБЖУ ингредиентов и их количества.
          </p>
        </div>
      )}

      <label className="flex items-center gap-3 text-sm font-semibold text-karimoff-black">
        <input
          name="is_active"
          type="checkbox"
          defaultChecked={product?.is_active ?? true}
          className="h-5 w-5 accent-karimoff-orange"
        />
        Показывать на сайте
      </label>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <button
          type="submit"
          className="min-h-12 w-full rounded-full border border-karimoff-orange bg-karimoff-orange px-6 py-3 text-sm font-bold text-white shadow-[0_14px_30px_rgba(112,66,211,0.2)] transition hover:-translate-y-0.5 hover:bg-[#5d31b6] active:translate-y-0 sm:w-auto"
        >
          {submitLabel}
        </button>
        {dirty ? <p role="status" className="text-sm font-medium text-karimoff-muted">Есть несохранённые правки товара</p> : null}
      </div>
    </form>
  );
}
