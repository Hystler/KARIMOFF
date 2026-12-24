"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useCart } from "@/components/cart/CartProvider";
import type { RepeatOrderResult } from "@/lib/repeat-order";

export function RepeatOrderButton({ orderId }: { orderId: string }) {
  const router = useRouter();
  const { replaceCart, tryRepeatOrderInEmptyCart } = useCart();
  const pending = useRef(false);
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prepared, setPrepared] = useState<RepeatOrderResult | null>(null);

  async function repeatOrder() {
    if (pending.current) return;
    pending.current = true;
    setIsPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/customer/orders/${encodeURIComponent(orderId)}/repeat`, {
        cache: "no-store", credentials: "same-origin"
      });
      const payload = await response.json() as RepeatOrderResult & { ok?: boolean; error?: string };
      if (!response.ok || !payload.ok || !Array.isArray(payload.items) || !Array.isArray(payload.issues)) {
        throw new Error(payload.error || "Не удалось повторить заказ. Попробуйте ещё раз.");
      }
      if (!payload.items.length) throw new Error("Позиции из прошлого заказа сейчас недоступны.");
      if (await tryRepeatOrderInEmptyCart(payload.items, payload.issues)) router.push("/checkout");
      else setPrepared({ items: payload.items, issues: payload.issues });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось повторить заказ. Попробуйте ещё раз.");
    } finally {
      pending.current = false;
      setIsPending(false);
    }
  }

  async function applyOrder(mode: "add" | "replace") {
    if (!prepared || pending.current) return;
    pending.current = true;
    setIsPending(true);
    setError(null);
    try {
      await replaceCart(prepared.items, prepared.issues, mode);
      setPrepared(null);
      router.push("/checkout");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось повторить заказ. Попробуйте ещё раз.");
    } finally {
      pending.current = false;
      setIsPending(false);
    }
  }

  return (
    <div className="max-w-xs">
      {prepared ? (
        <fieldset className="grid gap-2 rounded-lg border border-karimoff-line p-3 text-xs">
          <legend className="px-1 font-bold">В корзине уже есть блюда</legend>
          <p>Что сделать с позициями из прошлого заказа?</p>
          <button type="button" onClick={() => void applyOrder("add")} disabled={isPending} className="public-button-primary min-h-10 px-3">
            Добавить к корзине
          </button>
          <button type="button" onClick={() => void applyOrder("replace")} disabled={isPending} className="public-button-secondary min-h-10 px-3">
            Заменить корзину
          </button>
          <button type="button" onClick={() => { setPrepared(null); setError(null); }} disabled={isPending} className="public-button-secondary min-h-10 px-3">
            Отмена
          </button>
        </fieldset>
      ) : <button type="button" onClick={() => void repeatOrder()} disabled={isPending}
        className="public-button-primary min-h-10 px-4 py-2.5 text-xs">
        {isPending ? "Проверяем состав…" : "Повторить заказ"}
      </button>}
      {error ? <p role="alert" className="profile-danger mt-2 text-xs leading-5">{error}</p> : null}
    </div>
  );
}
