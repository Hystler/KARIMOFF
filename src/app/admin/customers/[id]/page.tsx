import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AvatarPreview } from "@/components/avatar/AvatarPreview";
import { IdentityAvatar } from "@/components/auth/IdentityAvatar";
import { SocialProviderIcon } from "@/components/auth/SocialProviderIcon";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import { getAdminCustomerById } from "@/lib/admin-customers";
import { customerCenterHref, readCustomerQuery, type CustomerSearchParams } from "@/lib/admin-customer-filters";
import { loyaltyTransactionLabels, loyaltyTransactionReason } from "@/lib/loyalty-labels";
import { CustomerCenterNav } from "../CustomerCenter";
import styles from "../CustomerCenter.module.css";

type AdminCustomerDetailPageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<CustomerSearchParams>;
};

const statusLabels = {
  new: "Новый",
  in_progress: "В работе",
  completed: "Выполнен",
  cancelled: "Отменён"
};

export const dynamic = "force-dynamic";

function formatDate(date: string | null) {
  if (!date || !Number.isFinite(Date.parse(date))) {
    return "—";
  }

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

function formatNumber(value: number) {
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(value);
}

export default async function AdminCustomerDetailPage({ params, searchParams }: AdminCustomerDetailPageProps) {
  const isAuthed = await isAdminAuthenticated();

  if (!isAuthed) {
    redirect("/admin/login");
  }

  const { id } = await params;
  const filters = await searchParams;
  const source = filters.from === "loyalty" ? "/admin/loyalty" : "/admin/customers";
  const query = readCustomerQuery(filters, source === "/admin/loyalty" ? "points" : "recent");
  const { customer, notConfigured, error } = await getAdminCustomerById(id);

  if (!notConfigured && !error && !customer) {
    notFound();
  }

  return (
    <main className={`admin-content admin-content-wide min-w-0 ${styles.root}`}>
      <header className={styles.heading}>
        <div>
          <Link href={customerCenterHref(source, query)} className={styles.button}>← {source === "/admin/loyalty" ? "Вернуться к лояльности" : "Вернуться к пользователям"}</Link>
          <h1 className="mt-3">Карточка гостя</h1>
        </div>
      </header>
      <CustomerCenterNav path={source} query={query} />
      <div>
        {notConfigured ? (
          <div className={styles.panel + " p-5"}>
            База данных не подключена. Заполните переменные окружения.
          </div>
        ) : error ? (
          <div className={styles.error} role="alert">Не удалось загрузить карточку гостя.</div>
        ) : customer ? (
          <>
            <section className="grid gap-4 lg:grid-cols-[1fr_0.85fr]">
              <article className={`${styles.panel} p-5`}>
                <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                  <AvatarPreview avatar={customer.avatar} name={customer.name} size="md" />
                  <div>
                    <p className={styles.muted}>Клиент</p>
                    <h2 className="mt-2 text-2xl font-bold leading-tight">{customer.name}</h2>
                    <p className="mt-4 text-sm font-semibold text-[var(--admin-muted)]">{customer.phone}</p>
                    <p className="mt-2 font-mono text-[11px] text-[var(--admin-muted)]">ID: {customer.id}</p>
                    <p className="mt-2 text-xs text-[var(--admin-muted)]">Регистрация: {formatDate(customer.created_at)}</p>
                    <p className="mt-1 text-xs text-[var(--admin-muted)]">Последний вход: {formatDate(customer.last_login_at)}</p>
                  </div>
                </div>
              </article>

              <article className={`${styles.panel} p-5`}>
                <p className="text-sm font-semibold text-[var(--admin-muted)]">Баланс баллов</p>
                <p className={styles.balance + " mt-3 text-4xl"}>{formatNumber(customer.points_balance)}</p>
                <div className="mt-5 grid grid-cols-2 gap-3 text-sm">
                  <div className={styles.metric}>
                    <p className="font-semibold text-[var(--admin-muted)]">Заказов</p>
                    <p className="mt-2 text-2xl font-black">{customer.order_count}</p>
                  </div>
                  <div className={styles.metric}>
                    <p className="font-semibold text-[var(--admin-muted)]">Сумма</p>
                    <p className="mt-2 text-2xl font-black">{formatPrice(customer.order_total)} ₽</p>
                  </div>
                </div>
              </article>
            </section>

            <section className={`${styles.panel} mt-5 p-5`}>
              <h2 className="text-lg font-bold">Способы входа</h2>
              {customer.identities.length === 0 ? <p className={styles.muted}>Нет привязанных способов входа.</p> : null}
              <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {customer.identities.map((identity) => (
                  <article key={identity.id} className={styles.metric}>
                    <div className="flex items-center gap-3">
                      <IdentityAvatar
                        identityId={identity.id}
                        label={identity.provider === "phone" ? "+7" : identity.provider === "telegram" ? "T" : "MAX"}
                        hasImage={false}
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-black">{identity.provider === "phone" ? "Телефон" : identity.provider === "telegram" ? "Telegram" : "MAX"}</p>
                          <span className="rounded-lg bg-[var(--admin-success-bg)] px-2.5 py-1 text-[10px] font-bold text-[var(--admin-success-text)]">Привязан к профилю</span>
                        </div>
                        <p className="mt-1 truncate text-xs font-semibold text-[var(--admin-muted)]">Подключено</p>
                      </div>
                    </div>
                    <dl className="mt-4 grid gap-2 border-t border-karimoff-line pt-4 text-xs">
                      <div className="flex items-center justify-between gap-4">
                        <dt className="text-[var(--admin-muted)]">Подтверждение телефона</dt>
                        <dd className={`inline-flex items-center gap-1.5 font-bold ${identity.phoneVerified ? "text-[var(--admin-success-text)]" : "text-[var(--admin-muted)]"}`}>
                          <SocialProviderIcon provider={identity.provider} className="h-3.5 w-3.5" />
                          {identity.phoneVerified ? "Подтверждён" : "Не передан / не подтверждён"}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4"><dt className="text-[var(--admin-muted)]">Первый вход / привязка</dt><dd className="text-right font-semibold">{formatDate(identity.linkedAt)}</dd></div>
                      <div className="flex justify-between gap-4"><dt className="text-[var(--admin-muted)]">Последний вход</dt><dd className="text-right font-semibold">{formatDate(identity.lastLoginAt)}</dd></div>
                    </dl>
                  </article>
                ))}
              </div>
            </section>

            <div className="mt-5 grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
              <section className={`${styles.panel} p-5`}>
                <h2 className="text-lg font-bold">История заказов</h2>
                {customer.orders.length === 0 ? (
                  <p className="mt-5 text-sm text-[var(--admin-muted)]">Заказов пока нет.</p>
                ) : (
                  <div className="mt-5 grid gap-4">
                    {customer.orders.map((order) => (
                      <article key={order.id} className={styles.metric}>
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div>
                            <p className="font-black">{formatDate(order.created_at)}</p>
                            <p className={styles.muted}>{statusLabels[order.status]}</p>
                          </div>
                          <p className={styles.balance}>{formatPrice(order.total)} ₽</p>
                        </div>
                        <div className="mt-4 grid gap-2">
                          {order.items.map((item) => (
                            <p key={item.id} className="text-sm leading-6 text-[var(--admin-muted)]">
                              {item.product_name} × {item.quantity} — {formatPrice(item.line_total)} ₽
                            </p>
                          ))}
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>

              <section className={`${styles.panel} p-5`}>
                <h2 className="text-lg font-bold">Лояльность</h2>
                {customer.transactions.length === 0 ? (
                  <p className="mt-5 text-sm text-[var(--admin-muted)]">Операций пока нет.</p>
                ) : (
                  <div className="mt-5 grid gap-3">
                    {customer.transactions.map((transaction) => (
                      <article key={transaction.id} className={styles.metric}>
                        <div className="flex items-start justify-between gap-4">
                          <div>
                            <p className="text-sm font-black">{loyaltyTransactionLabels[transaction.type]}</p>
                            <p className="mt-1 text-xs text-[var(--admin-muted)]">{formatDate(transaction.created_at)}</p>
                          </div>
                          <p className={styles.balance}>{formatNumber(transaction.points)}</p>
                        </div>
                        <p className="mt-3 text-xs leading-5 text-[var(--admin-muted)]">{loyaltyTransactionReason(transaction)}</p>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </>
        ) : null}
      </div>
    </main>
  );
}
