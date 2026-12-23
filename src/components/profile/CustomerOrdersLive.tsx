"use client";

import { BRAND_NAME } from "@/lib/brand";
import { Check, ChevronRight, Circle, ShoppingBag, Wifi } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CustomerOrder, CustomerOrderStatus } from "@/lib/customer-orders";
import { isActiveOrder, isStaleActiveOrder } from "@/lib/order-recency";
import { RepeatOrderButton } from "./RepeatOrderButton";

type OrderPresentation = {
  description: string;
  label: string;
  tone: "amber" | "emerald" | "muted" | "orange" | "red";
};

const toneClasses = {
  amber: "profile-order-warning",
  emerald: "profile-order-success",
  muted: "profile-order-muted",
  orange: "profile-order-active",
  red: "profile-order-danger"
} as const;

const pickupProgressSteps = ["Принят", "Готовим", "Готов", "Выдан"];
const deliveryProgressSteps = ["Оплачен", "Готовится", "Готов", "Курьер в пути", "Доставлен"];

function formatDate(date: string) {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Moscow"
  }).format(new Date(date));
}

function formatPrice(value: number) {
  return new Intl.NumberFormat("ru-RU").format(value);
}

function presentation(order: CustomerOrder): OrderPresentation {
  if (order.status === "cancelled" || order.kitchen_status === "cancelled" || order.delivery_status === "cancelled") {
    return { label: "Отменён", description: "Заказ отменён.", tone: "red" };
  }
  if (order.payment_status === "failed" || order.payment_status === "cancelled") {
    return { label: "Оплата не прошла", description: "Эта попытка оплаты завершена без списания.", tone: "red" };
  }
  if (order.payment_status === "pending") {
    return { label: "Ожидает оплаты", description: "Платёж ещё не подтверждён, на кухню заказ не передан.", tone: "amber" };
  }
  if (order.payment_status === "refunded") {
    return { label: "Возвращён", description: "Оплата по заказу возвращена.", tone: "muted" };
  }
  if (order.delivery_type === "delivery" && order.delivery_status === "courier_in_transit") {
    return { label: "Курьер в пути", description: "Заказ у курьера и направляется к вам.", tone: "emerald" };
  }
  if (order.delivery_type === "delivery" && order.delivery_status === "delivered") {
    return { label: "Доставлен", description: "Заказ доставлен. Спасибо!", tone: "emerald" };
  }
  if (isStaleActiveOrder(order) && order.status !== "completed") {
    return { label: "Архивный", description: "Дата заказа уже прошла.", tone: "muted" };
  }
  if (order.delivery_type === "delivery" && order.delivery_status === "ready") {
    return { label: "Заказ готов", description: "Заказ готов и ожидает передачи курьеру.", tone: "emerald" };
  }
  if (order.delivery_type === "delivery" && order.delivery_status === "preparing") {
    return { label: "Готовится", description: "Кухня уже готовит ваш заказ.", tone: "orange" };
  }
  if (order.delivery_type === "delivery" && order.delivery_status === "paid") {
    return { label: "Оплачен", description: "Оплата подтверждена, заказ передан в работу.", tone: "orange" };
  }
  if (order.kitchen_status === "handed_to_courier") {
    return { label: "Передан курьеру", description: "Курьер забрал заказ и везёт его вам.", tone: "emerald" };
  }
  if (order.kitchen_status === "handed_out") {
    return order.delivery_type === "delivery"
      ? { label: "Доставлен", description: "Заказ доставлен. Спасибо!", tone: "emerald" }
      : { label: "Выдан", description: "Заказ передан вам. Спасибо!", tone: "emerald" };
  }
  if (order.status === "completed") {
    return { label: "Завершён", description: "Заказ завершён. Спасибо!", tone: "emerald" };
  }
  if (order.kitchen_status === "ready") {
    return { label: "Готов к выдаче", description: `Можно забирать заказ в ${BRAND_NAME}.`, tone: "emerald" };
  }
  if (order.kitchen_status === "cooking") {
    return { label: "Готовим", description: "Кухня уже готовит ваш заказ.", tone: "orange" };
  }
  return { label: "Заказ принят", description: order.payment_status === "not_required" ? "Заказ передан на кухню." : "Оплата подтверждена, заказ передан на кухню.", tone: "orange" };
}

function completedStep(order: CustomerOrder) {
  if (order.delivery_type === "delivery") {
    if (order.delivery_status === "delivered" || order.kitchen_status === "handed_out") return 4;
    if (order.delivery_status === "courier_in_transit" || order.kitchen_status === "handed_to_courier") return 3;
    if (order.delivery_status === "ready" || order.kitchen_status === "ready") return 2;
    if (order.delivery_status === "preparing" || order.kitchen_status === "cooking") return 1;
    return 0;
  }
  if (order.kitchen_status === "handed_out") return 3;
  if (order.kitchen_status === "handed_to_courier") return 3;
  if (order.kitchen_status === "ready") return 2;
  if (order.kitchen_status === "cooking") return 1;
  return 0;
}

function OrderProgress({ order }: { order: CustomerOrder }) {
  if (!isActiveOrder(order) || !["paid", "partially_refunded"].includes(order.payment_status)) {
    return null;
  }
  const active = completedStep(order);
  const isDelivery = order.delivery_type === "delivery";
  const steps = isDelivery ? deliveryProgressSteps : pickupProgressSteps;
  return (
    <ol className={`mt-5 grid ${isDelivery ? "grid-cols-5" : "grid-cols-4"} gap-1`} aria-label="Статус приготовления и доставки">
      {steps.map((step, index) => {
        const done = index <= active;
        return (
          <li key={step} className="min-w-0 text-center">
            <span className={`profile-progress-dot ${done ? "is-complete" : ""}`}>
              {done ? <Check size={15} aria-hidden="true" /> : <Circle size={11} aria-hidden="true" />}
            </span>
            <span className={`mt-2 block text-[10px] font-bold sm:text-xs ${done ? "" : "profile-muted"}`}>{step}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function CustomerOrdersLive({
  initialOrders,
  preview = false,
  live = true
}: {
  initialOrders: CustomerOrder[];
  preview?: boolean;
  live?: boolean;
}) {
  const router = useRouter();
  const firstOrderId = initialOrders[0]?.id;
  const refreshedOrderId = useRef<string | null>(null);
  const [orders, setOrders] = useState(initialOrders);
  const [connection, setConnection] = useState<"live" | "refreshing" | "offline">("live");
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlight.current || document.visibilityState === "hidden") return;
    inFlight.current = true;
    setConnection("refreshing");
    try {
      const response = await fetch("/api/customer/orders", {
        cache: "no-store",
        credentials: "same-origin"
      });
      const payload = await response.json().catch(() => null) as {
        ok?: boolean;
        orders?: CustomerOrderStatus[];
      } | null;
      if (!response.ok || !payload?.ok || !Array.isArray(payload.orders)) {
        setConnection("offline");
        return;
      }
      const latestOrderId = payload.orders[0]?.id;
      if (latestOrderId && latestOrderId !== firstOrderId && latestOrderId !== refreshedOrderId.current) {
        refreshedOrderId.current = latestOrderId;
        router.refresh();
      }
      const statusById = new Map(payload.orders.map((order) => [order.id, order]));
      setOrders((current) => current.map((order) => {
        const status = statusById.get(order.id);
        return status ? { ...order, ...status } : order;
      }));
      setConnection("live");
    } catch {
      setConnection("offline");
    } finally {
      inFlight.current = false;
    }
  }, [firstOrderId, router]);

  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => void refresh(), 5_000);
    const resume = () => void refresh();
    const visible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("focus", resume);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", resume);
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [refresh, live]);

  const activeOrder = orders.find(isActiveOrder);
  const visibleOrders = useMemo(() => {
    if (!preview) return orders;
    const preferred = activeOrder ?? orders[0];
    return preferred ? [preferred] : [];
  }, [orders, preview, activeOrder]);

  return (
    <section className="profile-surface profile-border profile-card p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-black">{preview ? activeOrder ? "Ваш заказ" : "Последний заказ" : "История заказов"}</h2>
        {preview ? <Link href="/profile/orders" className="profile-text-link">Все заказы <ChevronRight size={16} /></Link> : null}
        {live && !preview && visibleOrders.length > 0 ? (
          <button type="button" onClick={() => void refresh()} className="profile-live-status inline-flex items-center gap-2 text-xs font-bold" data-offline={connection === "offline" || undefined} disabled={connection === "refreshing"}>
            <Wifi size={15} aria-hidden="true" />
            <span role="status">{connection === "offline" ? "Повторить обновление" : "Статусы обновляются"}</span>
          </button>
        ) : null}
      </div>

      {visibleOrders.length === 0 ? (
        <div className="profile-empty mt-4 flex-col items-start sm:flex-row sm:items-center">
          <ShoppingBag size={26} aria-hidden="true" className="profile-muted shrink-0" />
          <div className="flex-1"><p className="font-bold">Заказов пока нет</p><p className="profile-muted mt-1 text-sm">Выберите что-нибудь вкусное в меню.</p></div>
          <Link href="/menu" className="public-button-primary public-button-compact shrink-0">В меню</Link>
        </div>
      ) : (
        <div className="profile-order-list mt-4 grid gap-4">
          {preview && activeOrder && connection === "offline" && <p className="profile-muted text-xs" role="status">Статус обновится при восстановлении связи.</p>}
          {visibleOrders.map((order) => {
            const state = presentation(order);
            const canRepeat = ["paid", "partially_refunded", "refunded"].includes(order.payment_status);
            return (
              <article key={order.id} className="profile-border profile-order-item border-t pt-4">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-black">Заказ {order.display_number}</h3>
                      <span aria-live={isActiveOrder(order) ? "polite" : undefined} className={`profile-order-state rounded-full px-3 py-1 text-xs font-bold ${toneClasses[state.tone]}`}>{state.label}</span>
                    </div>
                    <p className="profile-muted mt-1 text-xs font-semibold">{formatDate(order.created_at)} · {order.delivery_type === "delivery" ? "Доставка" : "Самовывоз"}</p>
                    {order.fulfillment_mode === "scheduled" && order.requested_at && <p className="profile-muted mt-1 text-xs">К {formatDate(order.requested_at)}</p>}
                    {order.delivery_type === "delivery" ? (
                      <div className="profile-muted mt-2 text-sm leading-5">
                        {order.address ? <p>{order.address}</p> : null}
                        <p>Доставка: {order.delivery_fee ? `${formatPrice(order.delivery_fee)} ₽` : "бесплатно"}</p>
                      </div>
                    ) : null}
                    <p className="profile-muted mt-2 text-sm leading-5">{state.description}</p>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 sm:flex-col sm:items-end">
                    <p className="font-heading text-xl font-black tabular-nums">{formatPrice(order.total)} ₽</p>
                    {canRepeat && (!preview || !isActiveOrder(order)) && order.items.length > 0 ? <RepeatOrderButton orderId={order.id} /> : null}
                  </div>
                </div>

                <OrderProgress order={order} />

                <div className="profile-order-items profile-border mt-4 grid gap-2 border-t pt-3">
                  {(preview ? order.items.slice(0, 3) : order.items).map((item) => (
                    <div key={item.id}>
                      <p className="profile-muted text-sm leading-5">
                        {item.product_name} × {item.quantity} — {formatPrice(item.line_total)} ₽
                      </p>
                      {item.modifiers.map((modifier) => (
                        <p key={modifier.id} className="profile-accent text-xs font-semibold">
                          {modifier.modifier_type === "remove" ? "Без" : modifier.modifier_type === "replace" ? "Замена" : "Добавить"}: {modifier.ingredient_name}
                        </p>
                      ))}
                    </div>
                  ))}
                  {preview && order.items.length > 3 && <Link href="/profile/orders" className="profile-text-link text-xs">Весь состав заказа <ChevronRight size={14} /></Link>}
                </div>

                {order.fiscal_status === "failed" ? (
                  <p className="profile-order-warning mt-4 rounded-md px-3 py-2 text-xs font-semibold">
                    Оплата подтверждена. Регистрацию электронного чека проверяет команда {BRAND_NAME}.
                  </p>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
