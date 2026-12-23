"use client";

import { Heart } from "lucide-react";
import { createContext, useContext, useOptimistic, useState, useTransition } from "react";
import { setFavouriteAction } from "@/app/actions/favourites";
import type { GuestMenu } from "@/lib/guest-menu";

export const GuestMenuContext = createContext<GuestMenu | null>(null);

export function FavouriteButton({ id, name, overlay = false }: { id: string; name: string; overlay?: boolean }) {
  const guest = useContext(GuestMenuContext);
  const [saved, setSaved] = useOptimistic(guest?.favouriteIds?.includes(id) ?? false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (!guest?.favouriteIds) return null;

  function toggle() {
    const next = !saved;
    setError(null);
    startTransition(async () => {
      setSaved(next);
      try {
        setError(await setFavouriteAction(id, next));
      } catch {
        setError("Проверьте соединение и попробуйте ещё раз.");
      }
    });
  }

  return (
    <div className={overlay ? "absolute right-2 top-2 z-[1] sm:right-3 sm:top-3" : "relative shrink-0"}>
      <button type="button" className="public-icon-button disabled:cursor-wait"
        title={saved ? "Убрать из избранного" : "Добавить в избранное"}
        aria-label={`Избранное · ${name}`} aria-pressed={saved} disabled={pending} onClick={toggle}>
        <Heart size={19} className={saved ? "text-karimoff-orange-contrast" : ""} fill={saved ? "currentColor" : "none"} aria-hidden />
      </button>
      {error && <p role="alert" className="absolute right-0 top-full z-10 mt-1 w-36 rounded-lg bg-white p-2 text-xs font-bold text-karimoff-black shadow-card">{error}</p>}
    </div>
  );
}
