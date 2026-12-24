"use client";

import { useActionState, useState } from "react";
import type { OperatingWindow } from "@/lib/analytics/operating-hours";
import { updateLocationHoursAction } from "./actions";

export function LocationHoursForm({ id, name, schedule }: { id: string; name: string; schedule: OperatingWindow | null }) {
  const [result, save, pending] = useActionState(updateLocationHoursAction, null);
  const [edited, setEdited] = useState(false);
  return (
    <form action={save} aria-label={`Часы работы · ${name}`} onReset={event => event.preventDefault()}
      onChange={() => setEdited(true)} onSubmit={() => setEdited(false)}
      className="border-t border-karimoff-line pt-4">
      <input type="hidden" name="location_id" value={id} />
      <fieldset disabled={pending} className="flex min-w-0 flex-wrap items-end gap-3">
        <strong className="w-full pb-2 md:w-auto md:flex-1">{name}</strong>
        {(["from", "to"] as const).map(key => (
          <label key={key} className="grid min-w-0 grow gap-1 text-sm font-semibold md:grow-0">
            {key === "from" ? "Открытие" : "Закрытие"}
            <input type="time" name={key} defaultValue={schedule?.[key] ?? ""}
              className="min-h-11 min-w-0 rounded-lg border border-karimoff-line bg-white px-3" />
          </label>
        ))}
        <button type="submit" className="admin-secondary-button min-h-11">
          {pending ? "Сохраняем…" : "Сохранить график"}
        </button>
      </fieldset>
      {!edited && !pending && result?.error && <p role="alert" className="mt-2 text-sm text-[var(--admin-danger-text)]">{result.error}</p>}
      {!edited && !pending && result?.saved && <p role="status" className="mt-2 text-sm text-[var(--admin-success-text)]">График сохранён.</p>}
    </form>
  );
}
