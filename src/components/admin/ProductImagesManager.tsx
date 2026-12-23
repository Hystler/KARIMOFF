import { ConfirmSubmitButton } from "@/components/admin/ConfirmSubmitButton";
import { ProductImageUploadForm } from "@/components/admin/ProductImageUploadForm";
import { getProductImageUrl } from "@/lib/product-image-url";
import type { ProductImage } from "@/lib/product-types";
import {
  deleteProductImageAction,
  setPrimaryProductImageAction,
  updateProductImageAction
} from "@/app/admin/products/actions";

type ProductImagesManagerProps = {
  images: ProductImage[];
  imageUrl: string | null;
  productId: string;
  productName: string;
};

export function ProductImagesManager({ images, imageUrl, productId, productName }: ProductImagesManagerProps) {
  const currentPhoto = !images.length && imageUrl && !imageUrl.includes("/assets/products/placeholder-")
    ? getProductImageUrl(imageUrl) : null;

  return (
    <section className="mt-8 rounded-lg border border-karimoff-line bg-white p-5 shadow-card sm:p-7">
      <div className="flex items-start gap-4">
        {currentPhoto && (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img src={currentPhoto} alt={`Сейчас в меню — ${productName}`} width={88} height={88}
            className="size-16 shrink-0 rounded-xl border border-karimoff-line object-cover sm:size-[88px]" />
        )}
        <div>
          <h2 className="text-2xl font-black leading-tight">Фотографии товара</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-karimoff-muted">
            {currentPhoto && "В меню видно фото по ссылке. "}
            Выберите снимок 1200×1200 или 1600×1200 пикселей с блюдом по центру.
          </p>
        </div>
      </div>

      <ProductImageUploadForm productId={productId} />

      {images.length > 0 && (
        <div className="mt-5 grid gap-4">
          {images.map((image) => (
            <article key={image.id} className="admin-inset-surface grid gap-4 rounded-lg border border-karimoff-line p-4 md:grid-cols-[180px_minmax(0,1fr)]">
              <div className="relative aspect-[4/3] overflow-hidden rounded-lg border border-karimoff-line bg-white">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={getProductImageUrl(image.image_url) ?? undefined}
                  alt={image.alt ?? productName}
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="grid gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {image.is_primary ? (
                    <span className="rounded-full bg-karimoff-orange px-3 py-1 text-xs font-black text-white">Главное фото</span>
                  ) : (
                    <form action={setPrimaryProductImageAction}>
                      <input type="hidden" name="id" value={productId} />
                      <input type="hidden" name="image_id" value={image.id} />
                      <button
                        type="submit"
                        className="rounded-full border border-karimoff-orange px-3 py-1.5 text-xs font-bold text-karimoff-orange transition hover:bg-karimoff-orange hover:text-white"
                      >
                        Сделать главным
                      </button>
                    </form>
                  )}
                  <span className="text-xs font-semibold text-karimoff-muted">Порядок: {image.sort_order}</span>
                </div>

                <form action={updateProductImageAction} className="grid gap-3 md:grid-cols-[1fr_140px_auto] md:items-end">
                  <input type="hidden" name="id" value={productId} />
                  <input type="hidden" name="image_id" value={image.id} />
                  <label className="grid gap-2 text-sm font-semibold">
                    Alt-текст
                    <input
                      name="alt"
                      defaultValue={image.alt ?? ""}
                      className="rounded-lg border border-karimoff-line bg-white px-4 py-3 text-sm outline-none focus:border-karimoff-orange"
                      placeholder={productName}
                    />
                  </label>
                  <label className="grid gap-2 text-sm font-semibold">
                    Порядок
                    <input
                      name="sort_order"
                      type="number"
                      step="1"
                      defaultValue={image.sort_order}
                      className="rounded-lg border border-karimoff-line bg-white px-4 py-3 text-sm outline-none focus:border-karimoff-orange"
                    />
                  </label>
                  <button
                    type="submit"
                    className="rounded-full border border-karimoff-line bg-white px-4 py-3 text-sm font-bold text-karimoff-black transition hover:border-karimoff-orange hover:text-karimoff-orange"
                  >
                    Сохранить
                  </button>
                </form>

                <form action={deleteProductImageAction}>
                  <input type="hidden" name="id" value={productId} />
                  <input type="hidden" name="image_id" value={image.id} />
                  <ConfirmSubmitButton
                    message={`Удалить фото товара «${productName}»?`}
                    className="rounded-full border border-red-200 px-4 py-2.5 text-sm font-bold text-red-600 transition hover:bg-red-50"
                  >
                    Удалить фото
                  </ConfirmSubmitButton>
                </form>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
