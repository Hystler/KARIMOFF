import {
  AlertCircle,
  Armchair,
  ArrowUpRight,
  ChartSpline,
  Warehouse,
  ChefHat,
  CircleCheck,
  ClipboardList,
  CookingPot,
  Soup,
  Inbox,
  Monitor,
  Carrot,
  BookOpenText,
  Wallet
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SortBody, SortHeader, TableSort } from "@/components/admin/TableSort";
import { getAdminDailySales, getRecentSales, getAdminOverviewSnapshot } from "@/lib/admin-overview";
import { getAnalyticsScope } from "@/lib/analytics/permissions";
import { getCurrentStaff } from "@/lib/admin-auth";
import { getAdminOrders } from "@/lib/orders";
import { getAccessibleOrderLocations } from "@/lib/order-flow/access";
import { dailyDiningSummary } from "@/lib/reservations/queries";
import { people } from "@/lib/reservations/model";
import { getMoscowDateKey, ORDER_TIME_ZONE } from "@/lib/order-time";
import { isStaleActiveOrder } from "@/lib/order-recency";

export const dynamic = "force-dynamic";

const number = new Intl.NumberFormat("ru-RU");

function DashboardLink({
  href,
  title,
  description,
  value,
  meta,
  tone,
  icon: Icon
}: {
  href: string;
  title: string;
  description: string;
  value?: number;
  meta?: string;
  tone: "orange" | "blue" | "green" | "gold" | "violet" | "red";
  icon: typeof ChefHat;
}) {
  return (
    <Link href={href} className={`admin-overview-module is-${tone}`}>
      <span className="admin-overview-icon"><Icon size={21} strokeWidth={1.8} aria-hidden="true" /></span>
      <span className="admin-overview-module-copy"><strong>{title}</strong><small>{description}</small></span>
      {value !== undefined ? <span className="admin-overview-module-metric"><strong>{number.format(value)}</strong><small>{meta}</small></span> : null}
      <ArrowUpRight size={16} className="admin-overview-module-arrow" aria-hidden="true" />
    </Link>
  );
}

function LastWeek({ days }: { days: Awaited<ReturnType<typeof getRecentSales>> }) {
  if (!days?.length)
    return (
      <section className="week-report">
        <h2>Выручка за 7 полных дней</h2>
        <p>{days ? "В этот период нет продаж." : "Не удалось загрузить продажи за неделю."}</p>
      </section>
    );
  const revenue = days.map((item) => item.revenue);
  const max = Math.max(0, ...revenue);
  const min = Math.min(0, ...revenue);
  const range = max - min || 1;
  const label = new Intl.DateTimeFormat("ru-RU", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC"
  });
  const peak = Math.max(max, -min);
  const unit = peak >= 1_000_000 ? 1_000_000 : peak >= 1_000 ? 1_000 : 1;
  const compact = new Intl.NumberFormat("ru-RU", {
    maximumFractionDigits: unit > 1 && peak / unit < 100 ? 1 : 0
  });
  const date = (day: string) => new Date(day + "T12:00:00Z");
  return (
    <section className="week-report">
      <header>
        <h2>Выручка за 7 полных дней</h2>
        <Link href={`/admin/analytics?period=custom&from=${days[0].day}&to=${days[6].day}`}>
          К отчёту <ArrowUpRight size={15} />
        </Link>
      </header>
      <p className="week-unit">
        {unit === 1 ? "В рублях" : unit === 1_000 ? "В тысячах рублей" : "В миллионах рублей"}
      </p>
      <div className="week-bars">
        {days.map(({ day, revenue: value }) => {
          const caption = label.format(date(day));
          const title = caption + " · " + number.format(value) + " ₽";
          return (
            <Link
              key={day}
              href={`/admin/analytics?period=custom&from=${day}&to=${day}`}
              prefetch={false}
              title={title}
              aria-label={title}
            >
              <b>{compact.format(value / unit)}</b>
              <span style={{ "--zero": (-min / range) * 100 + "%" } as React.CSSProperties}>
                <i
                  data-negative={value < 0}
                  data-max={max > 0 && value === max}
                  style={{
                    height: (Math.abs(value) / range) * 100 + "%",
                    bottom: ((Math.min(value, 0) - min) / range) * 100 + "%"
                  }}
                />
              </span>
              <small>
                {caption.split(",")[0]} {Number(day.slice(-2))}
              </small>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

export default async function AdminPage() {
  const staff = await getCurrentStaff();
  if (!staff) redirect("/admin/login");
  if (staff.role === "cook") redirect("/kitchen");
  if (staff.role === "cashier") redirect("/pos");

  const locations = await getAccessibleOrderLocations(staff);
  const locationIds = staff.legacy || ["owner", "admin"].includes(staff.role)
    ? null
    : locations.map((location) => location.id);
  const scope = await getAnalyticsScope();
  const [{ orders, error, notConfigured }, overview, dailySales, dining, recent] = await Promise.all([
    getAdminOrders(locationIds),
    getAdminOverviewSnapshot(),
    getAdminDailySales(scope),
    dailyDiningSummary(locations),
    getRecentSales(scope)
  ]);
  const activeOrders = orders
    .filter((order) => order.is_operational && !isStaleActiveOrder(order) && !["handed_out", "cancelled"].includes(order.kitchen_status))
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  const newCount = activeOrders.filter((order) => ["new", "accepted"].includes(order.kitchen_status)).length;
  const inProgressCount = activeOrders.filter((order) => order.kitchen_status === "cooking").length;
  const readyCount = activeOrders.filter((order) => order.kitchen_status === "ready").length;
  const todayKey = getMoscowDateKey();
  const todayOrders = orders.filter((order) => getMoscowDateKey(new Date(order.created_at)) === todayKey && order.status !== "cancelled");
  const ordersUnavailable = Boolean(error || notConfigured);
  const dateLabel = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", timeZone: ORDER_TIME_ZONE }).format(new Date());
  const statusLabels = { new: "Новый", accepted: "Принят", cooking: "Готовится", ready: "Готов", handed_to_courier: "Курьер в пути", handed_out: "Выдан", cancelled: "Отменён" };
  const snapshot = overview.snapshot;

  return (
    <main className="admin-content admin-overview-dashboard">
      <header className="admin-heading">
        <div className="admin-overview-title">
          <h1>Обзор</h1>
          <p>{dateLabel} · МСК</p>
        </div>
        <Link className="admin-primary-button" href="/admin/reservations"><Armchair size={18} />Зал и брони</Link>
      </header>

      {error || notConfigured ? <p role="alert" className="admin-alert admin-alert-error">Не удалось загрузить заказы. Попробуйте обновить страницу.</p> : null}
      {overview.error ? <p role="alert" className="admin-alert admin-alert-warning">Часть сводных показателей временно недоступна.</p> : null}
      {dailySales.error ? <p role="alert" className="admin-alert admin-alert-warning">Не удалось загрузить выручку. Попробуйте обновить страницу.</p> : null}

      <section className="admin-overview-summary" aria-label="Итоги дня">
        <article className="is-orange">
          <span className="admin-overview-icon"><Wallet size={21} strokeWidth={1.8} aria-hidden="true" /></span>
          <span>Выручка сегодня</span>
          <strong>{dailySales.revenue === null ? "—" : `${number.format(dailySales.revenue)} ₽`}</strong>
          <small>{dailySales.sales === null ? "Данные недоступны" : `${number.format(dailySales.sales)} продаж`}</small>
        </article>
        <article className="is-blue">
          <span className="admin-overview-icon"><ClipboardList size={21} strokeWidth={1.8} aria-hidden="true" /></span>
          <span>Заказы сегодня</span>
          <strong>{ordersUnavailable ? "—" : number.format(todayOrders.length)}</strong>
        </article>
        <article className="is-violet">
          <span className="admin-overview-icon"><CookingPot size={21} strokeWidth={1.8} aria-hidden="true" /></span>
          <span>Заказы в работе</span>
          <strong>{ordersUnavailable ? "—" : number.format(activeOrders.length)}</strong>
        </article>
        <article className="is-green">
          <span className="admin-overview-icon"><Armchair size={21} strokeWidth={1.8} aria-hidden="true" /></span>
          <span>Брони сегодня</span>
          <strong>{dining ? number.format(dining.total) : "—"}</strong>
          <small>{dining ? people(dining.guests) + (dining.pending ? " · Уточнить " + dining.pending : "") : "Данные недоступны"}</small>
        </article>
      </section>

      <div className="overview-shift">
      <LastWeek days={recent} />
      <section className="admin-overview-workflow" aria-labelledby="overview-workflow-title">
        <header><h2 id="overview-workflow-title">Поток заказов</h2><Link href="/admin/orders">Все заказы <ArrowUpRight size={15} aria-hidden="true" /></Link></header>
        <div className="admin-overview-lanes">
          <Link href="/admin/orders" className="is-blue">
            <span className="admin-overview-icon"><Inbox size={21} strokeWidth={1.8} aria-hidden="true" /></span>
            <span>Новые и принятые</span><strong>{ordersUnavailable ? "—" : newCount}</strong>
          </Link>
          <Link href="/admin/kitchen" className="is-orange">
            <span className="admin-overview-icon"><ChefHat size={21} strokeWidth={1.8} aria-hidden="true" /></span>
            <span>Готовятся</span><strong>{ordersUnavailable ? "—" : inProgressCount}</strong>
          </Link>
          <Link href="/display" className="is-green">
            <span className="admin-overview-icon"><CircleCheck size={21} strokeWidth={1.8} aria-hidden="true" /></span>
            <span>К выдаче</span><strong>{ordersUnavailable ? "—" : readyCount}</strong>
          </Link>
        </div>
      </section>

      </div>
      <section className="admin-overview-modules" aria-labelledby="overview-modules-title">
        <h2 id="overview-modules-title">Рабочие разделы</h2>
        <div className="admin-overview-module-grid">
          <DashboardLink href="/admin/kitchen" title="Кухня" description="Очередь и станции" tone="orange" icon={ChefHat} />
          <DashboardLink href="/admin/orders" title="Заказы" description="Статусы и выдача" tone="blue" icon={ClipboardList} />
          <DashboardLink href="/admin/products" title="Меню" description="Цены и техкарты" value={snapshot.activeProducts} meta={snapshot.productsWithoutFoodCost ? `${snapshot.productsWithoutFoodCost} без полной себестоимости` : "Себестоимость рассчитана"} tone={snapshot.productsWithoutFoodCost ? "red" : "green"} icon={BookOpenText} />
          <DashboardLink href="/admin/ingredients" title="Ингредиенты" description="Цена и КБЖУ" value={snapshot.activeIngredients} meta={snapshot.ingredientsWithoutNutrition ? `${snapshot.ingredientsWithoutNutrition} требуют КБЖУ` : "КБЖУ заполнены"} tone={snapshot.ingredientsWithoutNutrition ? "gold" : "green"} icon={Carrot} />
          <DashboardLink href="/admin/inventory" title="Склад" description="Остатки и движения" value={snapshot.inventoryCards} meta={snapshot.lowStockItems ? `${snapshot.lowStockItems} к пополнению` : "остатки в норме"} tone={snapshot.lowStockItems ? "red" : "green"} icon={Warehouse} />
          <DashboardLink href="/display" title="Экран выдачи" description="Готовые заказы" value={snapshot.activeLocations} meta="Точек в работе" tone="violet" icon={Monitor} />
          <DashboardLink href="/admin/production" title="Производство" description="Карты и выпуски" value={snapshot.productionRecipes} meta={`${snapshot.productionRuns30d} выпусков за 30 дней`} tone="gold" icon={Soup} />
          <DashboardLink href="/admin/analytics" title="Аналитика" description="Выручка и себестоимость" value={snapshot.productsWithoutNutrition} meta="товаров требуют проверки КБЖУ" tone="blue" icon={ChartSpline} />
        </div>
      </section>

      {(snapshot.hiddenProducts > 0 || snapshot.ingredientsWithoutPrice > 0) ? (
        <section className="admin-overview-attention" aria-label="Требует внимания">
          <span className="admin-overview-icon is-gold"><AlertCircle size={21} strokeWidth={1.8} aria-hidden="true" /></span>
          <div><strong>Требует внимания</strong><span>{snapshot.hiddenProducts} товаров в архиве · {snapshot.ingredientsWithoutPrice} ингредиентов без закупочной цены</span></div>
          <Link href="/admin/products">Проверить меню</Link>
        </section>
      ) : null}

      <section className="admin-overview-orders">
        <header><h2>Заказы в работе</h2></header>
        <TableSort searchLabel={activeOrders.length ? "Поиск по заказу, гостю или блюду" : undefined}>
        <div className="admin-overview-table" role="region" aria-label="Таблица заказов в работе" tabIndex={0}>
          <table className="admin-table min-w-[680px]">
            <thead><tr><SortHeader column="number">Заказ</SortHeader><SortHeader column="time">Время</SortHeader><SortHeader column="guest">Гость</SortHeader><SortHeader column="items">Состав</SortHeader><SortHeader column="status">Статус</SortHeader></tr></thead>
            {activeOrders.length ? <SortBody emptyColSpan={5} rows={activeOrders.map((order) => {
              const items = order.items.map((item) => `${item.product_name} × ${item.quantity}`).join(", ");
              return {
                key: order.id,
                values: { number: order.display_number, time: new Date(order.created_at).getTime(), guest: order.customer_name || "Гость", items, status: statusLabels[order.kitchen_status] },
                content: <tr>
              <td className="font-bold">{order.display_number}{order.is_test ? <span className="ml-2 text-xs text-sky-700">Тест</span> : null}</td>
              <td className="tabular-nums">{new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit", timeZone: ORDER_TIME_ZONE }).format(new Date(order.created_at))}</td>
              <td>{order.customer_name || "Гость"}</td>
              <td className="max-w-sm">{items}</td>
              <td><span className={`admin-order-status admin-order-status-${order.kitchen_status}`}>{statusLabels[order.kitchen_status]}</span></td>
            </tr>
              };
            })}/> : <tbody><tr><td colSpan={5} className="text-karimoff-muted">{ordersUnavailable ? "Данные о заказах недоступны" : "Нет заказов в работе"}</td></tr></tbody>}
          </table>
        </div>
        </TableSort>
      </section>
    </main>
  );
}
