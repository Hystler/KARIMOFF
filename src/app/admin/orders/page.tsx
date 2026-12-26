import { CalendarClock, CreditCard, MapPin, PackageCheck, Phone, ReceiptText, RefreshCw, ShoppingBag } from "lucide-react";
import { redirect } from "next/navigation";
import Link from "next/link";
import { getCurrentStaff } from "@/lib/admin-auth";
import { getAdminOrderPage } from "@/lib/orders";
import { getAccessibleOrderLocations } from "@/lib/order-flow/access";
import { canCancelOrder, canTransitionKitchen } from "@/lib/order-flow/permissions";
import { kitchenStatusLabel, orderSourceLabel, type KitchenStatus } from "@/lib/order-flow/types";
import { cancelAndRefundDeliveryAction, checkYooKassaPaymentStatusAction, updateOrderStatusAction } from "./actions";

const nextStatus: Partial<Record<KitchenStatus, KitchenStatus>> = {
  new: "cooking",
  accepted: "cooking",
  cooking: "ready",
  ready: "handed_out",
  handed_to_courier: "handed_out"
};

function formatDate(date: string) {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(date));
}

function formatPrice(value: number) {
  return new Intl.NumberFormat("ru-RU").format(value);
}

function historyHref(page: number, detailId?: string) {
  const query = new URLSearchParams({ view: "history" });
  if (page > 1) query.set("page", String(page));
  if (detailId) query.set("order", detailId);
  return `/admin/orders?${query}`;
}

function formatMoney(value: string) {
  const normalized = /^\d+(?:\.\d{1,2})?$/.test(value) ? value : "0";
  const [whole, fraction = ""] = normalized.split(".");
  const formatted = new Intl.NumberFormat("ru-RU").format(BigInt(whole));
  return fraction && fraction !== "00" ? `${formatted},${fraction.padEnd(2, "0")}` : formatted;
}

const paymentStatusLabels: Record<string, string> = {
  cancelled: "Отменено",
  completed: "Возвращено",
  failed: "Ошибка",
  paid: "Оплачено",
  partially_refunded: "Частично возвращено",
  pending: "Ожидает",
  refunded: "Возвращено"
};

const fiscalStatusLabels: Record<string, string> = {
  canceled: "Ошибка регистрации",
  cancelled: "Отменён",
  failed: "Ошибка",
  issued: "Зарегистрирован",
  pending: "Регистрируется",
  succeeded: "Зарегистрирован"
};

const receiptPhaseLabels: Record<string, string> = {
  payment_prepayment: "Чек предоплаты",
  prepayment_settlement: "Чек выдачи / зачёта",
  refund: "Чек возврата"
};

const paymentModeLabels: Record<string, string> = {
  full_payment: "Полный расчёт",
  full_prepayment: "Полная предоплата"
};

const deliveryStatusLabels: Record<string, string> = {
  awaiting_payment: "Ожидает оплаты",
  paid: "Оплачен",
  preparing: "Готовится",
  ready: "Готов",
  courier_in_transit: "Курьер в пути",
  delivered: "Доставлен",
  cancelled: "Отменён"
};

export const dynamic = "force-dynamic";

export default async function AdminOrdersPage({
  searchParams
}: {
  searchParams: Promise<{ deleted?: string; error?: string; order?: string; page?: string; payment_checked?: string; saved?: string; warning?: string; view?: string }>;
}) {
  const staff = await getCurrentStaff();
  if (!staff) redirect("/admin/login");
  if (staff.role === "cook") redirect("/kitchen");
  if (staff.demoRole === "waiter") redirect("/pos");
  const canViewDeliveryAddress = staff.legacy || ["owner", "admin", "manager"].includes(staff.role);

  const params = await searchParams;
  const locations = await getAccessibleOrderLocations(staff);
  const locationIds = staff.legacy || ["owner", "admin"].includes(staff.role)
    ? null
    : locations.map((location) => location.id);
  const history = params.view === "history";
  const requestedPage = typeof params.page === "string" && /^\d+$/.test(params.page) ? Number(params.page) : 1;
  const { orders, total, page, pageCount, detailId, notConfigured, error } = await getAdminOrderPage({
    locationIds,
    history,
    page: history && Number.isSafeInteger(requestedPage) ? Math.max(1, requestedPage) : 1,
    detailId: typeof params.order === "string" ? params.order : undefined
  });

  return (
    <main className="admin-content admin-content-wide">
      <header className="admin-heading">
        <div>
          <p className="admin-eyebrow">Продажи</p>
          <h1>Заказы</h1>
          <p>Время получения, пожелания гостя, оплата и путь заказа до кухни.</p>
        </div>
        <div className="admin-status">{formatPrice(total)} {history ? "в истории" : "в работе"}</div>
      </header>
      <nav className="analytics-subnav mb-5" aria-label="Очередь заказов">
        <Link href="/admin/orders" className={!history ? "is-active" : ""} aria-current={!history ? "page" : undefined}>В работе</Link>
        <Link href={historyHref(1)} prefetch={false} className={history ? "is-active" : ""} aria-current={history ? "page" : undefined}>История</Link>
      </nav>

      {params.saved ? <div className="admin-alert admin-alert-success">Статус заказа обновлён.</div> : null}
      {params.payment_checked ? <div className="admin-alert admin-alert-success">Статус платежа обновлён по данным ЮKassa.</div> : null}
      {params.deleted ? <div className="admin-alert admin-alert-success">Заказ удалён.</div> : null}
      {params.error || error ? <div role="alert" className="admin-alert admin-alert-error">{params.error || error}</div> : null}
      {params.warning ? <div className="admin-alert admin-alert-warning">{params.warning}</div> : null}

      {notConfigured ? (
        <div className="admin-empty">База данных не подключена.</div>
      ) : orders.length === 0 ? (
        <div className="admin-empty">Заказов пока нет.</div>
      ) : (
        <section className="grid gap-4">
          {orders.map((order) => history && order.id !== detailId ? (
            <article key={order.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-karimoff-line bg-[var(--admin-surface)] p-4" data-history-order={order.id}>
              <div className="min-w-0">
                <p className="text-xs font-black uppercase text-karimoff-orange">{order.display_number} · {orderSourceLabel(order.source)} · {formatDate(order.created_at)}</p>
                <h2 className="mt-1 break-words text-base font-black">{order.customer_name}</h2>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <span className={`admin-order-status admin-order-status-${order.kitchen_status}`}>{kitchenStatusLabel(order.kitchen_status, order.delivery_type)}</span>
                <strong>{formatPrice(order.total)} ₽</strong>
                <Link href={historyHref(page, order.id)} scroll={false} prefetch={false} className="admin-secondary-button" aria-label={`Подробнее о заказе ${order.display_number}`}>Подробнее</Link>
              </div>
            </article>
          ) : (
            <article key={order.id} className="admin-order-card" data-kitchen-status={order.kitchen_status}>
              <div className="admin-order-main">
                {history ? <Link href={historyHref(page)} scroll={false} prefetch={false} className="admin-secondary-button mb-3">Свернуть заказ</Link> : null}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-black uppercase text-karimoff-orange">{order.display_number} · {orderSourceLabel(order.source)} · {formatDate(order.created_at)}</p>
                    {order.is_test ? <span className="mt-2 inline-block rounded-md bg-sky-100 px-2 py-1 text-[10px] font-black uppercase text-sky-800">Test · без склада и выручки</span> : null}
                    {!order.is_operational ? <span className="mt-2 inline-block rounded-md bg-black/5 px-2 py-1 text-[10px] font-black uppercase text-black/45">Архивный</span> : null}
                    <h2 className="mt-2 text-xl font-black">{order.customer_name}</h2>
                    {order.customer_phone ? (
                      <a href={`tel:${order.customer_phone}`} className="mt-2 inline-flex items-center gap-2 text-sm font-semibold text-karimoff-muted">
                        <Phone size={15} /> {order.customer_phone}
                      </a>
                    ) : null}
                  </div>
                  <span className={`admin-order-status admin-order-status-${order.kitchen_status}`}>{kitchenStatusLabel(order.kitchen_status, order.delivery_type)}</span>
                </div>

                <div className="mt-4 grid gap-2 rounded-lg bg-karimoff-cream p-4 text-sm sm:grid-cols-2">
                  <p className="flex items-center gap-2 font-bold">
                    <CalendarClock size={17} className="text-karimoff-orange" />
                    {order.fulfillment_mode === "scheduled" && order.requested_at
                      ? `К ${formatDate(order.requested_at)}`
                      : "Как можно скорее"}
                  </p>
                  <p className="flex items-center gap-2 text-karimoff-muted">
                    {order.delivery_type === "pickup" ? <PackageCheck size={17} /> : <MapPin size={17} />}
                    {order.delivery_type === "pickup" ? "Самовывоз" : canViewDeliveryAddress ? order.address || "Доставка" : "Доставка"}
                  </p>
                </div>

                {order.delivery_type === "delivery" ? (
                  <section className="mt-3 rounded-lg border border-sky-200 bg-sky-50 p-4 text-sm" aria-label="Данные доставки">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-black uppercase text-sky-950">Доставка</h3>
                      {order.delivery_status ? (
                        <span className="rounded-md bg-white px-2.5 py-1 text-xs font-bold text-sky-900">
                          {deliveryStatusLabels[order.delivery_status] ?? order.delivery_status}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-2 grid gap-x-4 gap-y-1 text-sky-900 sm:grid-cols-2">
                      {canViewDeliveryAddress ? (
                        <>
                          <p className="sm:col-span-2">Адрес: <strong>{order.address || [order.delivery_street, order.delivery_house].filter(Boolean).join(", ") || "не указан"}</strong></p>
                          {order.delivery_apartment ? <p>Квартира: {order.delivery_apartment}</p> : null}
                          {order.delivery_entrance ? <p>Подъезд: {order.delivery_entrance}</p> : null}
                          {order.delivery_floor ? <p>Этаж: {order.delivery_floor}</p> : null}
                          {order.delivery_intercom ? <p>Домофон: {order.delivery_intercom}</p> : null}
                          {order.delivery_courier_comment ? <p className="sm:col-span-2">Комментарий курьеру: {order.delivery_courier_comment}</p> : null}
                          {order.delivery_distance_meters !== null ? <p>Расстояние по прямой: {order.delivery_distance_meters} м</p> : null}
                        </>
                      ) : null}
                      {order.delivery_eta_minutes ? <p>Обещанный срок: до {order.delivery_eta_minutes} минут</p> : null}
                      <p>Стоимость: {order.delivery_fee ? `${formatPrice(order.delivery_fee)} ₽` : "Бесплатно"}</p>
                      <p>Проверка зоны: {order.delivery_zone_validation === "available" ? "подтверждена" : "не подтверждена"}</p>
                    </div>
                  </section>
                ) : null}

                {order.comment ? <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-900">Комментарий: {order.comment}</p> : null}

                {order.payments.length ? (
                  <section className="mt-4 rounded-lg border border-karimoff-line bg-white p-4" aria-label="Оплата заказа">
                    <h3 className="flex items-center gap-2 text-sm font-black">
                      <CreditCard size={17} className="text-karimoff-orange" /> Оплата
                    </h3>
                    <div className="mt-3 grid gap-4">
                      {order.payments.map((payment) => (
                        <div key={payment.id} className="grid gap-2 border-t border-karimoff-line pt-3 first:border-0 first:pt-0 text-xs leading-5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <strong>{payment.provider === "yookassa" ? "ЮKassa" : payment.provider}</strong>
                            <span className="rounded-md bg-karimoff-cream px-2 py-1 font-black">
                              {paymentStatusLabels[payment.status] ?? payment.status}
                            </span>
                          </div>
                          <p><span className="text-karimoff-muted">Сумма:</span> <strong>{formatMoney(payment.amount)} {payment.currency === "RUB" ? "₽" : payment.currency}</strong></p>
                          <p><span className="text-karimoff-muted">Создан:</span> {formatDate(payment.created_at)}</p>
                          {payment.paid_at ? <p><span className="text-karimoff-muted">Оплачен:</span> {formatDate(payment.paid_at)}</p> : null}
                          {payment.payment_method ? <p><span className="text-karimoff-muted">Способ:</span> {payment.payment_method}</p> : null}
                          {payment.provider_payment_id ? (
                            <p className="break-all"><span className="text-karimoff-muted">Payment ID:</span> <code>{payment.provider_payment_id}</code></p>
                          ) : null}
                          {["paid", "partially_refunded", "refunded"].includes(payment.status) ? (
                            <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 font-semibold leading-5 text-amber-900">
                              Оплаченный заказ нельзя изменить без корректировки оплаты и чека.
                              {order.kitchen_status === "handed_out" ? " Частичный возврат после выдачи пока выполняется вручную." : ""}
                            </p>
                          ) : null}
                          <p className="flex items-center gap-2">
                            <ReceiptText size={15} className="text-karimoff-orange" />
                            Фискализация: {fiscalStatusLabels[payment.receipt_registration ?? "pending"] ?? payment.receipt_registration ?? "ожидает"}
                          </p>
                          {payment.refunds.map((refund) => (
                            <p key={refund.id} className="rounded-md bg-rose-50 px-3 py-2 font-semibold text-rose-900">
                              Возврат {formatMoney(refund.amount)} ₽ · {paymentStatusLabels[refund.status] ?? refund.status}
                            </p>
                          ))}
                          {payment.fiscal_receipts.map((receipt) => (
                            <div key={receipt.id} className="grid gap-2 border-t border-karimoff-line pt-3 text-karimoff-muted">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <strong className="text-karimoff-black">{receiptPhaseLabels[receipt.receipt_phase] ?? "Фискальный документ"}</strong>
                                <span>{fiscalStatusLabels[receipt.status] ?? receipt.status}</span>
                              </div>
                              <p>Сумма: <strong className="text-karimoff-black">{formatMoney(receipt.amount)} ₽</strong></p>
                              <p>{receipt.fiscalized_at ? `Зарегистрирован: ${formatDate(receipt.fiscalized_at)}` : `Создан: ${formatDate(receipt.created_at)}`}</p>
                              {receipt.provider_receipt_id ? (
                                <p className="break-all">Receipt ID: <code>{receipt.provider_receipt_id}</code></p>
                              ) : null}
                              {receipt.items.length ? (
                                <div className="grid gap-1">
                                  {receipt.items.map((item, index) => (
                                    <p key={`${receipt.id}:${index}`}>
                                      {item.description} × {item.quantity} · {formatMoney(item.amount)} ₽ · {paymentModeLabels[item.payment_mode] ?? item.payment_mode} · {item.payment_subject === "commodity" ? "Товар" : item.payment_subject} · {item.vat_code === 1 ? "Без НДС" : `НДС ${item.vat_code}`}
                                    </p>
                                  ))}
                                </div>
                              ) : (
                                <p>{receipt.receipt_phase === "refund" ? "Для полного возврата YooKassa использует состав исходного чека." : "Состав появится после формирования запроса в YooKassa."}</p>
                              )}
                              {receipt.last_error_code ? <p className="font-semibold text-rose-700">Требуется автоматическая повторная проверка.</p> : null}
                            </div>
                          ))}
                          {payment.provider === "yookassa" && (staff.legacy || ["owner", "admin", "manager"].includes(staff.role)) ? (
                            <form action={checkYooKassaPaymentStatusAction}>
                              <input type="hidden" name="order_id" value={order.id} />
                              <input type="hidden" name="payment_id" value={payment.id} />
                              <button type="submit" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-karimoff-line px-3 font-bold transition hover:border-karimoff-orange hover:text-karimoff-orange">
                                <RefreshCw size={15} /> Проверить статус
                              </button>
                            </form>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </section>
                ) : null}
              </div>

              <div className="admin-order-items">
                <h3 className="flex items-center gap-2 text-sm font-black"><ShoppingBag size={17} /> Состав</h3>
                <div className="mt-3 grid gap-3">
                  {order.items.map((item) => (
                    <div key={item.id} className="border-b border-karimoff-line pb-3 last:border-0 last:pb-0">
                      <div className="flex items-start justify-between gap-3 text-sm">
                        <strong>{item.product_name} × {item.quantity}</strong>
                        <strong className="shrink-0 text-karimoff-orange">{formatPrice(item.line_total)} ₽</strong>
                      </div>
                      {item.modifiers.map((modifier) => (
                        <p key={modifier.id} className={`mt-1 text-xs font-black uppercase ${modifier.modifier_type === "remove" ? "text-amber-800" : modifier.modifier_type === "replace" ? "text-sky-800" : "text-emerald-800"}`}>
                          {modifier.modifier_type === "remove" ? "БЕЗ" : modifier.modifier_type === "replace" ? "ЗАМЕНА" : "+"} {modifier.ingredient_name}
                        </p>
                      ))}
                      {item.item_note ? <p className="mt-1 text-xs font-bold text-violet-800">К позиции: {item.item_note}</p> : null}
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex justify-between border-t border-karimoff-line pt-4 text-lg font-black">
                  <span>Итого</span><span className="text-karimoff-orange">{formatPrice(order.total)} ₽</span>
                </div>
              </div>

              <div className="admin-order-actions">
                {(order.kitchen_status === "ready" && order.delivery_type === "delivery"
                  ? "handed_to_courier"
                  : nextStatus[order.kitchen_status]) && canTransitionKitchen(
                    staff.role,
                    order.kitchen_status,
                    order.kitchen_status === "ready" && order.delivery_type === "delivery"
                      ? "handed_to_courier"
                      : nextStatus[order.kitchen_status]!
                  ) ? (
                  <form action={updateOrderStatusAction} className="grid gap-2">
                    <input type="hidden" name="id" value={order.id} />
                    <input type="hidden" name="from_status" value={order.kitchen_status} />
                    <input type="hidden" name="status" value={order.kitchen_status === "ready" && order.delivery_type === "delivery" ? "handed_to_courier" : nextStatus[order.kitchen_status]} />
                    <button type="submit" className="admin-primary-button">
                      {order.kitchen_status === "ready" && order.delivery_type === "delivery"
                        ? "Передать курьеру"
                        : order.kitchen_status === "handed_to_courier"
                          ? "Отметить доставленным"
                          : kitchenStatusLabel(nextStatus[order.kitchen_status]!, order.delivery_type)}
                    </button>
                  </form>
                ) : null}
                <p className="text-xs leading-5 text-karimoff-muted">
                  Исполнитель: {order.assigned_staff_name || "не назначен"}
                </p>
                {canCancelOrder(staff.role) && !["ready", "handed_to_courier", "cancelled", "handed_out"].includes(order.kitchen_status) ? (
                  order.delivery_type === "delivery" && ["paid", "partially_refunded", "refunded"].includes(order.payment_status) ? (
                    staff.legacy || !["owner", "admin"].includes(staff.role) ? (
                      <p className="text-xs font-semibold text-karimoff-muted">Для полного возврата и отмены обратитесь к владельцу или администратору.</p>
                    ) : (
                      <form action={cancelAndRefundDeliveryAction}>
                        <input type="hidden" name="id" value={order.id} />
                        <button type="submit" className="admin-danger-button w-full">Полный возврат и отмена доставки</button>
                      </form>
                    )
                  ) : (
                    <form action={updateOrderStatusAction}>
                      <input type="hidden" name="id" value={order.id} />
                      <input type="hidden" name="from_status" value={order.kitchen_status} />
                      <input type="hidden" name="status" value="cancelled" />
                      <button type="submit" className="admin-danger-button w-full">Отменить заказ</button>
                    </form>
                  )
                ) : null}
              </div>
            </article>
          ))}
        </section>
      )}
      {history && pageCount > 1 ? (
        <nav className="analytics-pagination" aria-label="Страницы истории заказов">
          {page > 1 ? <Link href={historyHref(page - 1)} prefetch={false}>Назад</Link> : <span aria-disabled="true">Назад</span>}
          <span>Страница {page} из {pageCount}</span>
          {page < pageCount ? <Link href={historyHref(page + 1)} prefetch={false}>Вперёд</Link> : <span aria-disabled="true">Вперёд</span>}
        </nav>
      ) : null}
    </main>
  );
}
