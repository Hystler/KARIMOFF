"use client";

import { DemoRoleSwitcher } from "./DemoRoleSwitcher";
import { useDemoDining } from "./DemoTableService";
import type { DemoRole } from "@/lib/demo-roles";
import { BRAND_NAME } from "@/lib/brand";
import { useActionState, useCallback, useEffect, useMemo, useState } from "react";
import { BrandWordmark } from "@/components/Logo";
import styles from "./PosWorkspace.module.css";
import {
  Armchair,
  CheckCircle2,
  ChevronDown,
  ChefHat,
  CirclePlus,
  CreditCard,
  LayoutGrid,
  Minus,
  Pencil,
  Plus,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  TestTube2,
  Trash2,
  UserRound
} from "lucide-react";
import {
  createPosOrderAction
} from "@/app/pos/actions";
import { PosProductCustomizer } from "@/components/operations/PosProductCustomizer";
import { PosLoyaltyIdentifier, type PosLoyaltyCustomer } from "@/components/operations/PosLoyaltyIdentifier";
import { getProductImageUrl } from "@/lib/product-image-url";
import {
  initialPosOrderActionState,
  type PosOrderActionState
} from "@/lib/order-flow/pos-action-state";
import {
  addPosCartLine,
  canQuickAddProduct,
  defaultPosCustomization,
  getPosLineUnitPrice,
  serializePosCart,
  type PosCartCustomization,
  type PosCartLine
} from "@/lib/order-flow/pos-cart";
import type { OrderLocation } from "@/lib/order-flow/types";
import type { TerminalBridgeDevice } from "@/lib/integrations/evotor/terminal-bridge";
import type { PublicComposition } from "@/lib/products";
import { menuSearch } from "@/lib/menu-search";
import type { Product } from "@/lib/product-types";
import { getCustomizedServing } from "@/lib/product-serving";

function formatRub(value: number) {
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 }).format(value);
}

function productImage(product: Product) {
  return getProductImageUrl(product.image_url || "/assets/products/placeholder-burger.svg");
}

function isCustomizable(product: Product) {
  return Boolean(product.modifier_options?.some((option) => option.is_removable || option.is_extra_available)) ||
    Boolean(product.modifier_groups?.length);
}

function lineLabels(line: PosCartLine) {
  const ingredients = new Map(
    (line.product.modifier_options ?? []).map((option) => [option.ingredient_id, option.name])
  );
  const options = new Map(
    (line.product.modifier_groups ?? []).flatMap((group) =>
      group.options.map((option) => [option.id, option] as const)
    )
  );
  return [
    ...line.customization.removedIngredientIds.map((id) => `БЕЗ ${ingredients.get(id) ?? "ингредиента"}`),
    ...line.customization.extras.map((extra) =>
      `+ ${ingredients.get(extra.ingredientId) ?? "добавка"}${extra.quantity > 1 ? ` ×${extra.quantity}` : ""}`
    ),
    ...line.customization.modifierOptionIds
      .map((id) => options.get(id)?.label)
      .filter((label): label is string => Boolean(label))
  ];
}

type TerminalPaymentView = {
  intentId: string;
  orderId: string;
  displayNumber: string | null;
  status: "queued" | "processing" | "fiscal_pending" | "paid" | "failed" | "cancelled" | "unknown";
  amount: number;
  result: Record<string, unknown>;
};

export function PosWorkspace({
  products,
  details,
  locations,
  initialTerminals,
  initialLocationId,
  initialIdempotencyKey,
  staffName,
  demoRole,
  initialVisit,
  showOverview,
  testMode,
  paymentsEnabled,
  initialPayment
}: {
  products: Product[];
  details: Map<string, PublicComposition>;
  locations: OrderLocation[];
  initialTerminals: TerminalBridgeDevice[];
  initialLocationId: string;
  initialIdempotencyKey: string;
  staffName: string;
  demoRole?: DemoRole;
  initialVisit?: string;
  showOverview: boolean;
  testMode: boolean;
  paymentsEnabled: boolean;
  initialPayment: TerminalPaymentView | null;
}) {
  const [cart, setCart] = useState<PosCartLine[]>([]);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("Все");
  const [guest, setGuest] = useState({
    orderVersion: 0,
    name: "Гость",
    loyaltyCustomer: null as PosLoyaltyCustomer | null,
    comment: ""
  });
  const [idempotencyKey, setIdempotencyKey] = useState(initialIdempotencyKey);
  const [payment, setPayment] = useState<TerminalPaymentView | null>(null);
  const [recoveryPayment, setRecoveryPayment] = useState<TerminalPaymentView | null>(initialPayment);
  const [locationId, setLocationId] = useState(initialLocationId);
  const [terminals, setTerminals] = useState(initialTerminals);
  const [terminalId, setTerminalId] = useState("");
  const [terminalMessage, setTerminalMessage] = useState("");
  const [receiptReference, setReceiptReference] = useState("");
  const [manualFiscal, setManualFiscal] = useState({ storageNumber: "", documentNumber: "", sign: "" });
  const [resolutionPending, setResolutionPending] = useState(false);
  const [customizer, setCustomizer] = useState<{ product: Product; line: PosCartLine | null } | null>(null);
  const orderVersion = guest.orderVersion;
  const changeLoyaltyCustomer = useCallback((loyaltyCustomer: PosLoyaltyCustomer | null) => {
    setGuest((current) => current.orderVersion === orderVersion
      ? { ...current, loyaltyCustomer, name: loyaltyCustomer?.name ?? "Гость" }
      : current);
  }, [orderVersion]);
  const resetOrder = useCallback(() => {
    setCart([]);
    setGuest((current) => ({ orderVersion: current.orderVersion + 1, name: "Гость", loyaltyCustomer: null, comment: "" }));
    setCustomizer(null);
    setIdempotencyKey(crypto.randomUUID());
  }, []);
  useEffect(() => {
    if (!paymentsEnabled) return;
    const refresh = async () => {
      try {
        const response = await fetch("/api/pos/terminals", { cache: "no-store" });
        if (response.ok) {
          const data = await response.json() as { devices?: TerminalBridgeDevice[] };
          if (data.devices) setTerminals(data.devices);
        }
      } catch { /* Server selection checks freshness again. */ }
    };
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [paymentsEnabled]);
  const onlineTerminals = terminals.filter((device) => device.locationId === locationId && device.isOnline);
  const availableTerminals = onlineTerminals.filter((device) => !device.isBusy
    && device.cloudDeviceId && device.cloudStoreId);
  const selectedTerminalId = terminalId
    ? availableTerminals.some((device) => device.id === terminalId) ? terminalId : ""
    : availableTerminals.length === 1 ? availableTerminals[0].id : "";
  const finishTerminalPayment = useCallback((result: TerminalPaymentView) => {
    setPayment(null);
    setRecoveryPayment((current) => current?.intentId === result.intentId ? null : current);
    setReceiptReference("");
    setManualFiscal({ storageNumber: "", documentNumber: "", sign: "" });
    if (result.status === "paid") {
      resetOrder();
      setTerminalMessage(`Оплата принята. Заказ ${result.displayNumber || "создан"} отправлен на кухню.`);
    } else {
      setIdempotencyKey(crypto.randomUUID());
      setTerminalMessage("Оплата не прошла, заказ не отправлен на кухню. Проверьте терминал и попробуйте ещё раз.");
    }
  }, [resetOrder]);

  const showTerminalPayment = useCallback((result: TerminalPaymentView) => {
    if (["paid", "failed", "cancelled"].includes(result.status)) finishTerminalPayment(result);
    else setPayment(result);
  }, [finishTerminalPayment]);

  const [state, formAction, pending] = useActionState(
    async (previous: PosOrderActionState, formData: FormData) => {
      const result = await createPosOrderAction(previous, formData);
      if (result.status === "success" && result.paymentIntentId) {
        setTerminalMessage("");
        setReceiptReference("");
        showTerminalPayment({
          intentId: result.paymentIntentId,
          orderId: result.orderId || "",
          displayNumber: result.displayNumber || null,
          status: result.paymentStatus || "queued",
          amount: result.amount || 0,
          result: {}
        });
      }
      return result;
    },
    initialPosOrderActionState
  );
  const paymentIntentId = payment?.intentId;
  useEffect(() => {
    if (!paymentIntentId) return;
    let stopped = false;
    const poll = async () => {
      try {
        const response = await fetch(`/api/pos/payments/${paymentIntentId}/status`, { cache: "no-store" });
        if (!response.ok) return;
        const result = await response.json() as {
          status?: TerminalPaymentView["status"];
          orderId?: string;
          displayNumber?: string | null;
          amount?: number;
          result?: Record<string, unknown>;
        };
        if (stopped || !result.status) return;
        const updated: TerminalPaymentView = {
          intentId: paymentIntentId,
          orderId: result.orderId || "",
          displayNumber: result.displayNumber || null,
          status: result.status,
          amount: Number(result.amount || 0),
          result: result.result || {}
        };
        if (["paid", "failed", "cancelled"].includes(updated.status)) finishTerminalPayment(updated);
        else setPayment(updated);
      } catch {
        // The next poll retries; the server keeps the order hidden until a final terminal result.
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 2000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [finishTerminalPayment, paymentIntentId]);

  async function resolveUnknownPayment(resolution: "paid" | "cancelled") {
    if (!payment || !["unknown", "fiscal_pending"].includes(payment.status) || resolutionPending) return;
    if (payment.status === "fiscal_pending" && resolution !== "paid") return;
    if (resolution === "paid" && (!receiptReference.trim() || !manualFiscal.storageNumber.trim()
      || !manualFiscal.documentNumber.trim() || !manualFiscal.sign.trim())) {
      setTerminalMessage("Укажите ID импортированного документа и ФН, ФД, ФП из закрытого чека.");
      return;
    }
    setResolutionPending(true);
    try {
      const response = await fetch(`/api/pos/payments/${payment.intentId}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resolution, receiptReference: receiptReference.trim() || undefined,
          fiscalStorageNumber: manualFiscal.storageNumber.trim() || undefined,
          fiscalDocumentNumber: manualFiscal.documentNumber.trim() || undefined,
          fiscalSign: manualFiscal.sign.trim() || undefined })
      });
      const result = await response.json() as { ok?: boolean; error?: string };
      if (!response.ok || !result.ok) {
        setTerminalMessage(result.error || "Не удалось подтвердить состояние оплаты.");
        return;
      }
      setPayment({ ...payment, status: resolution });
      setTerminalMessage("");
    } catch {
      setTerminalMessage("Не удалось связаться с сервером. Проверьте сеть и повторите.");
    } finally {
      setResolutionPending(false);
    }
  }
  const categories = useMemo(
    () => ["Все", ...Array.from(new Set(products.map((product) => product.category).filter(Boolean)))],
    [products]
  );
  const visibleProducts = useMemo(() => {
    const matches = menuSearch(query);
    return products.filter((product) => (
      (category === "Все" || product.category === category) &&
      matches(product, details.get(product.id)?.composition)
    ));
  }, [category, products, query, details]);
  const itemCount = cart.reduce((sum, line) => sum + line.quantity, 0);
  const total = cart.reduce((sum, line) => sum + getPosLineUnitPrice(line) * line.quantity, 0);

  const dining = useDemoDining({
    enabled: Boolean(demoRole), locationId, locations, initialVisit, cart, total, idempotencyKey,
    customerId: guest.loyaltyCustomer?.id, guestName: guest.name, comment: guest.comment, reset: resetOrder
  });

  function quickAdd(product: Product) {
    if (!canQuickAddProduct(product)) {
      setCustomizer({ product, line: null });
      return;
    }
    setCart((current) => addPosCartLine(current, product, defaultPosCustomization(product), 1));
  }

  function changeQuantity(lineId: string, delta: number) {
    setCart((current) => current.flatMap((line) => {
      if (line.lineId !== lineId) return [line];
      const quantity = Math.max(0, Math.min(20, line.quantity + delta));
      return quantity ? [{ ...line, quantity }] : [];
    }));
  }

  function saveCustomization(value: { customization: PosCartCustomization; quantity: number }) {
    if (!customizer) return;
    setCart((current) => {
      if (!customizer.line) {
        return addPosCartLine(current, customizer.product, value.customization, value.quantity);
      }
      const remaining = current.filter((line) => line.lineId !== customizer.line?.lineId);
      return addPosCartLine(
        remaining,
        customizer.product,
        value.customization,
        value.quantity,
        customizer.line.lineId
      );
    });
    setCustomizer(null);
  }

  return (
    <main data-demo={!!dining} className={`${styles.workspace} min-h-dvh bg-[#F4F5F6] text-[#121214]`}>
      <header className={`${styles.topBar} sticky top-0 z-30 border-b border-white/10 bg-[#121214] text-white shadow-lg`}>
        <div className="mx-auto flex min-h-14 max-w-[1800px] flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-1">
          <div className="flex min-w-0 items-center gap-3">
            <span className="hidden h-11 w-11 shrink-0 place-items-center rounded-lg bg-[#bb9aff] text-[#121214] sm:grid">
              <ShoppingBag size={23} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <p className="flex items-center gap-2 text-lg font-black leading-tight"><BrandWordmark inverse size="sm" /><span>POS</span></p>
                {testMode ? <span className="rounded-md bg-sky-400/15 px-2 py-1 text-[10px] font-black uppercase text-sky-300">Test</span> : null}
              </div>
              <p className="truncate text-xs text-white/55">{staffName} · касса</p>
            </div>
          </div>
          <nav className="flex min-w-0 flex-wrap items-center gap-2" aria-label="Рабочие разделы">
            {showOverview && <a href="/admin" aria-label="Обзор" title="Обзор" className={styles.navLink}>
              <LayoutGrid size={19} aria-hidden="true" />
              <span className={styles.navLabel}>Обзор</span>
            </a>}
            <a href={`/admin/reservations?point=${encodeURIComponent(locationId)}${dining ? "&time=now" : ""}`} target="_blank" rel="noopener noreferrer"
              aria-label="Зал и брони, новая вкладка" title="Зал и брони, новая вкладка"
              className={styles.navLink}>
              <Armchair size={19} aria-hidden="true" />
              <span className={styles.navLabel}>Зал и брони</span>
            </a>
            <a href={`/kitchen?location=${encodeURIComponent(locationId)}`} aria-label="Открыть кухню" title="Открыть кухню" className={styles.navLink}>
              <ChefHat size={19} aria-hidden="true" />
              <span className={styles.navLabel}>Открыть кухню</span>
            </a>
            {demoRole && <DemoRoleSwitcher role={demoRole} locationId={locationId} />}
          </nav>
        </div>
      </header>

      {testMode ? (
        <div className="border-b border-sky-200 bg-sky-50 px-4 py-2.5 text-center text-sm font-bold text-sky-900">
          <TestTube2 className="mr-2 inline" size={17} />
          Тестовый режим: заказы видны кухне, но не списывают склад и не попадают в выручку. Оплата и печать фискального чека не выполняются.
        </div>
      ) : null}

      {dining?.bar}
      {dining?.dialog}
      <div inert={dining?.busy} className={`${styles.layout} mx-auto grid max-w-[1800px] gap-0`}>
        <section id="pos-menu" className="min-w-0 scroll-mt-14 px-4 py-4 lg:border-r lg:border-black/10">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <div>
              <h1 className="text-xl font-black leading-tight">Новый заказ</h1>
            </div>
            <label className="flex min-h-11 min-w-0 items-center gap-3 rounded-xl border border-black/10 bg-white px-3 focus-within:border-[var(--admin-accent-text)] xl:w-[295px]">
              <Search size={19} className="shrink-0 text-black/40" aria-hidden="true" />
              <span className="sr-only">Поиск по меню</span>
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Блюдо или ингредиент" className="min-w-0 flex-1 rounded-lg bg-transparent text-base font-semibold outline-none placeholder:text-[var(--admin-muted)] focus-visible:!outline-none" />
            </label>
          </div>

          <div className="mt-4 flex max-w-full gap-2 overflow-x-auto pb-2" aria-label="Категории меню">
            {categories.map((item) => (
              <button key={item} type="button" aria-pressed={category === item} onClick={() => setCategory(item)} className={`min-h-10 shrink-0 rounded-xl px-3 text-sm font-bold transition ${category === item ? "border border-[var(--admin-accent-text)] bg-[var(--admin-accent-bg)] text-[var(--admin-accent-text)]" : "border border-black/10 bg-white text-black/60 hover:border-[var(--admin-accent-text)] hover:text-[var(--admin-accent-text)]"}`}>
                {item}
              </button>
            ))}
          </div>

          {visibleProducts.length ? (
            <div className={styles.catalog}>
              {visibleProducts.map((product) => {
                const quantity = cart.filter((line) => line.product.id === product.id).reduce((sum, line) => sum + line.quantity, 0);
                const customizable = isCustomizable(product);
                const serving = getCustomizedServing(product, { removed: [], extras: [], modifierOptionIds: [] }, details.get(product.id));
                return (
                  <article key={product.id} className={`${styles.catalogCard} group flex min-w-0 flex-col overflow-hidden rounded-lg border border-black/10 bg-white transition hover:border-[var(--admin-accent-text)]`}>
                    <button type="button" onClick={() => setCustomizer({ product, line: null })} className={`${styles.catalogMedia} relative aspect-[4/3] w-full overflow-hidden bg-[var(--product-photo-bg)] text-left active:scale-[0.99]`} aria-label={`Настроить ${product.name}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={productImage(product) ?? undefined} alt="" className="h-full w-full object-cover" loading="lazy" decoding="async" />
                      {quantity ? <span className="absolute right-2 top-2 grid h-9 min-w-9 place-items-center rounded-full bg-[var(--admin-accent-text)] px-2 text-sm font-black text-[var(--admin-surface)] shadow-lg">{quantity}</span> : null}
                    </button>
                    <div className={`${styles.catalogBody} flex flex-1 flex-col p-2.5`}>
                      <button type="button" onClick={() => setCustomizer({ product, line: null })} className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-accent-text)]">
                        <h2 className="min-h-10 text-sm font-bold leading-5">{product.name}</h2>
                        {serving.label && <p className="mt-1 text-xs text-black/60">{serving.label}</p>}
                        <p className="mt-1 text-base font-black tabular-nums text-[var(--admin-accent-text)]">{formatRub(product.price)} ₽</p>
                      </button>
                      <div className={`mt-auto grid gap-2 pt-2 ${customizable ? "grid-cols-[minmax(0,1fr)_36px]" : "grid-cols-1"}`}>
                        <button type="button" onClick={() => quickAdd(product)} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-[var(--admin-accent-text)] px-1 text-xs font-bold text-[var(--admin-surface)] active:scale-[0.98]">
                          <CirclePlus className={styles.addIcon} size={18} aria-hidden="true" /> Добавить
                        </button>
                        {customizable ? <button type="button" onClick={() => setCustomizer({ product, line: null })} className="grid min-h-9 place-items-center rounded-md border border-black/10" aria-label={`Настроить ${product.name}`} title="Настроить"><SlidersHorizontal size={17} /></button> : null}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : <div className="mt-5 rounded-lg border border-dashed border-black/15 bg-white p-10 text-center text-sm text-black/55">По этому запросу ничего не найдено.</div>}
          {itemCount > 0 && <div className={styles.jumpToOrder}>
            <a href="#pos-order" className="flex min-h-12 items-center justify-between gap-3 rounded-xl bg-[var(--admin-accent-text)] px-4 text-sm font-bold text-[var(--admin-surface)] shadow-lg">
              <span className="flex items-center gap-2"><ShoppingBag size={17} aria-hidden="true"/>К заказу · {itemCount} поз.</span>
              <strong>{formatRub(total)} ₽</strong>
            </a>
          </div>}
        </section>

        <aside id="pos-order" className="min-w-0 scroll-mt-14 bg-white">
          <form action={dining ? undefined : formAction} onSubmit={dining ? e => e.preventDefault() : undefined} className={`${styles.checkout} flex flex-col p-4`}>
            <a className="mb-2 flex min-h-10 w-fit items-center gap-1.5 text-sm font-bold text-[var(--admin-accent-text)] lg:hidden" href="#pos-menu">
              <ChevronDown className="rotate-180" size={16} aria-hidden="true" />К меню
            </a>
            {dining?.history}
            <input type="hidden" name="idempotency_key" value={idempotencyKey} />
            <input type="hidden" name="items" value={JSON.stringify(serializePosCart(cart))} />
            <input type="hidden" name="customer_id" value={guest.loyaltyCustomer?.id ?? ""} />
            {(!dining || itemCount > 0) && <div className="flex items-center justify-between gap-3">
              <div><p className="text-xs font-bold text-[var(--admin-accent-text)]">{dining?.visit ? "Добавить к счёту" : "Текущий заказ"}</p><h2 className="mt-1 text-lg font-black">{itemCount ? `${itemCount} поз.` : "Пусто"}</h2></div>
              <button type="button" onClick={resetOrder} disabled={pending || Boolean(payment)} className="grid h-11 w-11 place-items-center rounded-lg border border-red-200 text-red-600 disabled:opacity-40" aria-label="Очистить заказ"><Trash2 size={19} /></button>
            </div>}

            <div className="mt-3 space-y-2">
              {cart.length ? cart.map((line) => {
                const labels = lineLabels(line);
                const serving = getCustomizedServing(line.product, {
                  removed: line.customization.removedIngredientIds.map(ingredient_id => ({ ingredient_id })),
                  extras: line.customization.extras.map(extra => ({ ingredient_id: extra.ingredientId, quantity: extra.quantity })),
                  modifierOptionIds: line.customization.modifierOptionIds
                }, details.get(line.product.id));
                return (
                  <article key={line.lineId} className="rounded-lg border border-black/10 bg-[var(--admin-surface-raised)] p-3">
                    <div className="flex items-start justify-between gap-3">
                      <button type="button" onClick={() => setCustomizer({ product: line.product, line })} className="min-w-0 flex-1 text-left">
                        <span className="block text-sm font-black leading-5">{line.product.name}</span>
                        <span className="mt-1 block text-xs font-bold text-black/45">{formatRub(getPosLineUnitPrice(line))} ₽ × {line.quantity}</span>
                        {serving.label && <span className="mt-1 block text-xs font-medium text-black/60">Порция {serving.label}</span>}
                      </button>
                      <button type="button" onClick={() => setCustomizer({ product: line.product, line })} className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-black/10 bg-white" aria-label="Изменить позицию"><Pencil size={17} /></button>
                    </div>
                    {labels.length ? <div className="mt-2 flex flex-wrap gap-1.5">{labels.map((label) => <span key={label} className="rounded-lg bg-[var(--admin-accent-bg)] px-2 py-1 text-xs font-bold text-[var(--admin-accent-text)]">{label}</span>)}</div> : null}
                    {line.customization.note ? <p className="mt-2 text-xs font-bold leading-5 text-black/60">Комментарий: {line.customization.note}</p> : null}
                    <div className="mt-3 flex items-center justify-between gap-3 border-t border-black/5 pt-2">
                      <div className="flex items-center gap-1">
                        <button type="button" onClick={() => changeQuantity(line.lineId, -1)} className="grid h-10 w-10 place-items-center rounded-lg border border-black/10 bg-white" aria-label="Уменьшить количество"><Minus size={17} /></button>
                        <span className="w-8 text-center text-sm font-black tabular-nums">{line.quantity}</span>
                        <button type="button" onClick={() => changeQuantity(line.lineId, 1)} className="grid h-10 w-10 place-items-center rounded-lg border border-black/10 bg-white" aria-label="Увеличить количество"><Plus size={17} /></button>
                      </div>
                      <strong className="text-base tabular-nums">{formatRub(getPosLineUnitPrice(line) * line.quantity)} ₽</strong>
                    </div>
                  </article>
                );
              }) : dining ? null : <div className="grid min-h-[160px] place-items-center rounded-lg border border-dashed border-black/15 bg-[var(--admin-surface-raised)] p-6 text-center"><div><ShoppingBag className="mx-auto text-black/25" size={30} /><p className="mt-3 text-sm font-bold text-black/45">Добавьте позиции из меню</p></div></div>}
            </div>

            <div className={dining && !itemCount ? "space-y-2" : "mt-3 space-y-2 border-t border-black/10 pt-3"}>
              {(!dining || itemCount > 0) && <>
              <PosLoyaltyIdentifier key={orderVersion} customer={guest.loyaltyCustomer} onChange={changeLoyaltyCustomer} />
              {!dining?.visit && <label className="block">
                <span className="mb-1.5 flex items-center gap-2 text-xs font-black text-black/60"><UserRound size={15} /> Имя для выдачи</span>
                <input name="customer_name" value={guest.name} onChange={(event) => { const name = event.target.value.slice(0, 40); setGuest((current) => ({ ...current, name })); }} onFocus={(event) => { if (event.currentTarget.value === "Гость") event.currentTarget.select(); }} maxLength={40} autoComplete="off" inputMode="text" className="min-h-12 w-full rounded-lg border border-black/10 px-4 text-base font-bold outline-none focus:border-[var(--admin-accent-text)] focus:ring-2 focus:ring-[var(--admin-accent-text)]" />
              </label>}
              <details key={orderVersion} className="group rounded-lg border border-black/10 bg-[var(--admin-surface-raised)] px-3 py-2">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-black text-black/60">Комментарий ко всему заказу<ChevronDown size={17} className="shrink-0 transition-transform group-open:rotate-180" /></summary>
                <textarea name="comment" value={guest.comment} onChange={(event) => { const comment = event.target.value; setGuest((current) => ({ ...current, comment })); }} maxLength={500} rows={2} placeholder="Пожелание гостя" className="mt-2 w-full resize-none rounded-lg border border-black/10 bg-white px-4 py-3 text-base outline-none focus:border-[var(--admin-accent-text)] focus:ring-2 focus:ring-[var(--admin-accent-text)]" />
              </details>
              </>}
              {dining ? dining.payment : <>
              {locations.length > 1 ? <label className="block"><span className="mb-1.5 block text-xs font-black text-black/60">Точка</span><select name="location_id" value={locationId} onChange={(event) => { setLocationId(event.target.value); setTerminalId(""); }} className="min-h-12 w-full rounded-lg border border-black/10 bg-white px-4 text-base font-bold outline-none focus:border-[var(--admin-accent-text)]">{locations.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}</select></label> : <input type="hidden" name="location_id" value={initialLocationId} />}
              {availableTerminals.length > 1 || (terminalId && !selectedTerminalId && availableTerminals.length > 0) ? <label className="block"><span className="mb-1.5 block text-xs font-black text-black/60">Касса для оплаты</span><select value={selectedTerminalId} onChange={(event) => setTerminalId(event.target.value)} className="min-h-12 w-full rounded-lg border border-black/10 bg-white px-4 text-base font-bold"><option value="">Выберите кассу</option>{availableTerminals.map((device) => <option key={device.id} value={device.id}>{device.label}</option>)}</select></label> : null}
              <input type="hidden" name="terminal_device_id" value={selectedTerminalId} />
              {recoveryPayment ? <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm font-bold text-amber-950"><p>Есть незавершённая операция {recoveryPayment.displayNumber || recoveryPayment.orderId}. Проверьте её результат до повторной оплаты этого заказа.</p><button type="button" onClick={() => setPayment(recoveryPayment)} className="mt-2 underline underline-offset-2">Открыть состояние операции</button></div> : null}
              {!availableTerminals.length ? <p className="text-sm font-bold text-[var(--admin-warning-text)]">{onlineTerminals.some((device) => device.isBusy) ? "Касса занята. Сначала завершите предыдущую операцию или выберите другую точку." : onlineTerminals.length ? "Касса не сопоставлена с облачным устройством. Настройте привязку в админке." : `Нет кассы на связи. Откройте ${BRAND_NAME} Bridge на кассовом терминале.`}</p> : null}
              <div className="flex items-center justify-between text-lg font-black"><span>Итого</span><span className="text-2xl tabular-nums text-[var(--admin-accent-text)]">{formatRub(total)} ₽</span></div>
              {terminalMessage || state.status !== "idle" ? <div role="status" aria-live="polite" className={`rounded-lg px-4 py-3 text-sm font-bold ${state.status === "error" || terminalMessage.startsWith("Оплата не прошла") ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-800"}`}>{state.status === "success" && !terminalMessage ? <CheckCircle2 className="mr-2 inline" size={18} /> : null}{terminalMessage || state.message}</div> : null}
              <button type="submit" disabled={!itemCount || pending || Boolean(payment) || testMode || !paymentsEnabled || !selectedTerminalId} className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-lg bg-[var(--admin-accent-text)] px-5 text-base font-black text-[var(--admin-surface)] shadow-[0_14px_32px_rgba(112,66,211,0.28)] transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40"><CreditCard size={21} />{pending ? "Отправляем на терминал…" : testMode ? "Оплата отключена в тестовом режиме" : !paymentsEnabled ? "Оплата через терминал пока отключена" : !selectedTerminalId ? onlineTerminals.length && !availableTerminals.length ? "Касса занята" : "Выберите свободную кассу" : "Перейти к оплате"}</button>
              </>}
            </div>
          </form>
        </aside>
      </div>

      {payment ? (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-black/60 p-4" role="presentation">
          <section role="dialog" aria-modal="true" aria-labelledby="terminal-payment-title" className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl sm:p-7">
            <p className="text-xs font-black uppercase tracking-wide text-[var(--admin-accent-text)]">Оплата через кассовый терминал</p>
            <h2 id="terminal-payment-title" className="mt-2 text-2xl font-black">
              {payment.status === "unknown" ? "Проверьте терминал" : payment.status === "fiscal_pending" ? "Оплата прошла, ожидаем подтверждение чека" : payment.status === "queued" ? "Отправляем заказ на кассу" : "Ожидаем оплату"}
            </h2>
            <p className="mt-2 text-sm font-semibold leading-6 text-black/65">
              Заказ {payment.displayNumber || "создан"} · {formatRub(payment.amount)} ₽.
              {payment.status === "queued" ? ` Приложение ${BRAND_NAME} Bridge должно быть открыто на терминале.` : null}
              {payment.status === "processing" ? " Заказ будет передан на кухню после подтверждения оплаты и чека." : null}
              {payment.status === "fiscal_pending" ? " Повторно оплачивать нельзя. Кухня получит заказ после подтверждения фискальных реквизитов." : null}
              {payment.status === "unknown" ? " Результат оплаты не подтвердился. Не запускайте оплату повторно, пока не проверите состояние кассы." : null}
            </p>
            {["unknown", "fiscal_pending"].includes(payment.status) ? (
              <div className="mt-5 space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
                <p className="text-sm font-bold leading-5 text-amber-950">{String(payment.result.details || "Проверьте, прошла ли оплата и выдан ли фискальный чек.")}</p>
                <label className="block text-sm font-bold text-black/70">
                  ID импортированного кассового документа (после проверки оплаты и чека)
                  <input value={receiptReference} onChange={(event) => setReceiptReference(event.target.value.slice(0, 128))} maxLength={128} className="mt-2 min-h-12 w-full rounded-lg border border-black/15 bg-white px-3 text-base font-semibold outline-none focus:border-[var(--admin-accent-text)]" />
                </label>
                {([['storageNumber', 'ФН'], ['documentNumber', 'ФД'], ['sign', 'ФП']] as const).map(([key, label]) => <label key={key} className="block text-sm font-bold text-black/70">{label} из закрытого чека<input value={manualFiscal[key]} onChange={(event) => setManualFiscal((current) => ({ ...current, [key]: event.target.value.slice(0, 32) }))} maxLength={32} className="mt-2 min-h-12 w-full rounded-lg border border-black/15 bg-white px-3 text-base font-semibold outline-none focus:border-[var(--admin-accent-text)]" /></label>)}
                <button type="button" disabled={resolutionPending || !receiptReference.trim() || !manualFiscal.storageNumber.trim() || !manualFiscal.documentNumber.trim() || !manualFiscal.sign.trim()} onClick={() => void resolveUnknownPayment("paid")} className="min-h-12 w-full rounded-lg bg-emerald-700 px-3 text-sm font-black text-white disabled:opacity-40">Подтвердить оплату и чек</button>
                {payment.status === "unknown" ? <button type="button" disabled={resolutionPending} onClick={() => void resolveUnknownPayment("cancelled")} className="min-h-12 w-full rounded-lg border border-red-300 bg-white px-3 text-sm font-black text-red-700 disabled:opacity-40">Подтвердить, что оплата точно не прошла</button> : null}
                {terminalMessage ? <p role="status" className="text-sm font-bold text-red-700">{terminalMessage}</p> : null}
                <p className="text-xs font-semibold leading-5 text-amber-900">Для ручного подтверждения нужен уже импортированный кассовый чек с ФН, ФД и ФП. Совпадение только суммы и времени не подходит. При подтверждённом отказе заказ останется вне кухни.</p>
              </div>
            ) : (
              <div className="mt-5 flex items-center gap-3 rounded-xl bg-[#F5F5F5] p-4 text-sm font-bold text-black/60">
                <span className="h-3 w-3 animate-pulse rounded-full bg-[var(--admin-accent-text)]" />
                Корзина заблокирована до ответа терминала.
              </div>
            )}
          </section>
        </div>
      ) : null}

      <PosProductCustomizer key={`${customizer?.product.id ?? "none"}:${customizer?.line?.lineId ?? "new"}`} product={customizer?.product ?? null}
        details={customizer ? details.get(customizer.product.id) : undefined} line={customizer?.line ?? null} onClose={() => setCustomizer(null)} onSave={saveCustomization} />
    </main>
  );
}
