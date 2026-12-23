"use client";

import type { ChangeEvent, FormEvent } from "react";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Upload } from "lucide-react";

type ProductImageUploadFormProps = {
  productId: string;
};

const MAX_FILES = 5;
const MAX_FILE_SIZE = 3 * 1024 * 1024;
const MAX_TOTAL_SIZE = 12 * 1024 * 1024;

function selectionError(files: File[]) {
  if (files.length > MAX_FILES) return `За один раз можно загрузить максимум ${MAX_FILES} фото.`;
  if (files.some(file => file.size > MAX_FILE_SIZE)) return "Размер каждого фото должен быть не больше 3 МБ.";
  if (files.reduce((sum, file) => sum + file.size, 0) > MAX_TOTAL_SIZE) return "Общий размер фото превышает 12 МБ.";
  return null;
}

function checkImageDimensions(file: File) {
  return new Promise<string | null>((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();

    image.onload = () => {
      const ratio = image.naturalWidth / image.naturalHeight;
      URL.revokeObjectURL(objectUrl);

      if (image.naturalWidth < 900 || image.naturalHeight < 900) {
        resolve("Низкое разрешение. На большом экране фото может выглядеть размытым.");
        return;
      }

      if (ratio < 0.65 || ratio > 1.45) {
        resolve("Проверьте кадрирование. Часть фото может обрезаться в меню.");
        return;
      }

      resolve(null);
    };

    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve("Не удалось проверить размер изображения.");
    };

    image.src = objectUrl;
  });
}

export function ProductImageUploadForm({ productId }: ProductImageUploadFormProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const error = selectionError(files);
  const [message, setMessage] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [isUploading, setIsUploading] = useState(false);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const next = Array.from(event.target.files ?? []);
    setFiles(next);
    setMessage(null);
    setWarnings([]);
    if (!next.length || selectionError(next)) return;

    const nextWarnings = new Set<string>();
    for (const file of next) {
      const warning = await checkImageDimensions(file);
      if (inputRef.current?.files?.[0] !== next[0]) return;
      if (warning) nextWarnings.add(warning);
    }
    setWarnings([...nextWarnings]);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!files.length || error || isUploading) return;
    setMessage(null);

    const formData = new FormData();
    files.forEach((file) => formData.append("images", file));
    setIsUploading(true);

    try {
      const response = await fetch(`/api/admin/products/${productId}/images`, {
        body: formData,
        method: "POST"
      });
      const result = (await response.json()) as { error?: string; ok?: boolean; uploaded?: number };

      if (!response.ok || !result.ok) {
        setMessage(result.error ?? "Не удалось загрузить фото.");
        return;
      }

      setMessage(`Загружено фото — ${result.uploaded ?? files.length}.`);
      setFiles([]);
      setWarnings([]);

      if (inputRef.current) {
        inputRef.current.value = "";
      }

      router.refresh();
    } catch {
      setMessage("Не удалось загрузить фото. Проверьте соединение и попробуйте ещё раз.");
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="admin-inset-surface mt-5 grid gap-3 rounded-xl border border-dashed border-karimoff-line p-4">
      <div className="grid items-center gap-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
        <label className="admin-secondary-button relative cursor-pointer overflow-hidden focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-karimoff-orange-contrast">
          <ImagePlus size={17} aria-hidden />
          Выбрать фото
          <input
            ref={inputRef}
            name="images"
            type="file"
            accept="image/*"
            multiple
            disabled={isUploading}
            onChange={handleFileChange}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-wait"
          />
        </label>
        <span className="min-w-0 text-sm leading-5 text-karimoff-muted" aria-live="polite">
          {files.length > 0 && (
            <strong className="block truncate text-karimoff-black" title={files.map(file => file.name).join(", ")}>
              {files.length === 1 ? files[0].name : `Выбрано фото — ${files.length}`}
            </strong>
          )}
          До {MAX_FILES} фото по 3 МБ, всего до 12 МБ
        </span>
        <button type="submit" className="admin-primary-button" disabled={isUploading || !files.length || Boolean(error)}>
          <Upload size={16} aria-hidden />
          {isUploading ? "Загружаем…" : "Загрузить"}
        </button>
      </div>
      {error || warnings.length ? (
        <div role="status" className="grid gap-1 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold leading-5 text-amber-800 [overflow-wrap:anywhere]">
          {error || warnings.map(warning => (
            <p key={warning}>{warning}</p>
          ))}
        </div>
      ) : null}
      {message ? (
        <div role="status" className="rounded-lg border border-karimoff-line bg-white px-4 py-3 text-sm font-semibold text-karimoff-muted [overflow-wrap:anywhere]">
          {message}
        </div>
      ) : null}
    </form>
  );
}
