"use client";

import { Pencil, Save } from "lucide-react";
import Link from "next/link";
import { createContext, useActionState, useContext, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { updateExtraPriceAction } from "./actions";

type Drafts = Record<string, string>;
const PriceDraftsContext = createContext<{ drafts: Drafts; setDrafts: Dispatch<SetStateAction<Drafts>> } | null>(null);

export function ExtraPriceDrafts({ children }: { children: ReactNode }) {
  const [drafts, setDrafts] = useState<Drafts>({});
  const count = Object.keys(drafts).length;

  return (
    <PriceDraftsContext.Provider value={{ drafts, setDrafts }}>
      {count ? <p role="status" className="px-4 pt-3 text-sm font-semibold text-karimoff-muted">Несохранённых цен: {count}</p> : null}
      {children}
    </PriceDraftsContext.Provider>
  );
}

export function ExtraPriceEditor({ ingredientId, name, label, unit, price }: {
  ingredientId: string;
  name: string;
  label: string;
  unit: string;
  price: string;
}) {
  const context = useContext(PriceDraftsContext);
  if (!context) throw new Error("ExtraPriceDrafts provider is required");

  const key = JSON.stringify([ingredientId, label, unit]);
  const { drafts, setDrafts } = context;
  const [result, submit, pending] = useActionState(async (_previous: Awaited<ReturnType<typeof updateExtraPriceAction>> | null, data: FormData) => {
    const result = await updateExtraPriceAction(data);
    if (result.ok) {
      setDrafts((current) => {
        // Filtering can remount this row while its previous save is still pending.
        if (current[key] !== data.get("price")) return current;
        const next = { ...current };
        delete next[key];
        return next;
      });
    }
    return result;
  }, null);

  return (
    <>
      <form action={submit} className="flex items-center gap-1">
        <input type="hidden" name="ingredient_id" value={ingredientId} />
        <input type="hidden" name="label" value={label} />
        <label className="min-w-0 flex-1">
          <span className="sr-only">Цена для гостя: {label}, ₽</span>
          <input name="price" required inputMode="decimal" readOnly={pending} value={drafts[key] ?? price} onChange={(event) => {
            const value = event.target.value;
            setDrafts((current) => {
              const next = { ...current };
              if (value === price) delete next[key];
              else next[key] = value;
              return next;
            });
          }} className="h-10 w-full rounded-md border border-karimoff-line bg-white px-2 text-sm tabular-nums" />
        </label>
        <button type="submit" disabled={pending} title="Сохранить цену для всех блюд" aria-label={`Сохранить цену: ${label}`} className="admin-primary-button !h-10 !min-h-0 !w-10 shrink-0 !rounded-md !p-0">
          <Save size={16} aria-hidden="true" />
        </button>
        <Link href={`/admin/ingredients/${ingredientId}/edit`} title="Закупочная стоимость ингредиента" aria-label={`Редактировать ингредиент: ${name}`} className="grid h-10 w-10 shrink-0 place-items-center rounded-md border border-karimoff-line hover:text-karimoff-orange">
          <Pencil size={16} aria-hidden="true" />
        </Link>
      </form>
      {result?.ok && !(key in drafts) ? <p role="status" className="mt-1 text-xs text-[var(--admin-success-text)]">Цена сохранена</p> : null}
      {result?.ok === false ? <p role="alert" className="mt-1 text-xs text-[var(--admin-danger-text)]">{result.message}</p> : null}
    </>
  );
}
