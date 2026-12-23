import Link from "next/link";
import { ArrowLeft, ArrowRight, Search, Users, WalletCards, ChartPie } from "lucide-react";
import { AvatarPreview } from "@/components/avatar/AvatarPreview";
import { IdentityProviderBadge } from "@/components/auth/IdentityProviderBadge";
import type { AdminCustomerListItem } from "@/lib/admin-customers";
import type { LoyaltyTransaction } from "@/lib/loyalty";
import { loyaltyTransactionLabels, loyaltyTransactionReason } from "@/lib/loyalty-labels";
import { SortLinkHeader } from "@/components/admin/SortLinkHeader";
import { TableSort, SortHeader, SortBody } from "@/components/admin/TableSort";
import { operationFilters, type CustomerColumn, customerCenterHref, customerChannels, customerSorts, filterCustomerPage, type CustomerQuery } from "@/lib/admin-customer-filters";
import styles from "./CustomerCenter.module.css";

const number = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
const date = new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Moscow" });
const formatDate = (value: string | null) => value && Number.isFinite(Date.parse(value)) ? date.format(new Date(value)) : "—";

export function customerDetailHref(customerId: string, path: "/admin/customers" | "/admin/loyalty", query: CustomerQuery) {
  const params = new URLSearchParams(customerCenterHref(path, query).split("?")[1]);
  params.set("from", path === "/admin/loyalty" ? "loyalty" : "customers");
  return `/admin/customers/${encodeURIComponent(customerId)}?${params}`;
}

export function CustomerCenterNav({ path, query }: { path: "/admin/customers" | "/admin/loyalty"; query: CustomerQuery }) {
  return (
    <nav className={styles.nav} aria-label="Гости и лояльность">
      <Link href={customerCenterHref("/admin/customers", { ...query, page: path === "/admin/customers" ? query.page : 1 })} aria-current={path === "/admin/customers" ? "page" : undefined}><Users size={17} aria-hidden /> Пользователи</Link>
      <Link href={customerCenterHref("/admin/loyalty", { ...query, page: path === "/admin/loyalty" ? query.page : 1 })} aria-current={path === "/admin/loyalty" ? "page" : undefined}><WalletCards size={17} aria-hidden /> Лояльность</Link>
    </nav>
  );
}

type CustomerCenterProps = {
  path: "/admin/customers" | "/admin/loyalty";
  query: CustomerQuery;
  customers: AdminCustomerListItem[];
  notConfigured: boolean;
  error: string | null;
  transactions?: LoyaltyTransaction[];
  transactionsError?: string | null;
};

export function CustomerCenter({ path, query, customers, notConfigured, error, transactions = [], transactionsError }: CustomerCenterProps) {
  const loyalty = path === "/admin/loyalty";
  const result = filterCustomerPage(customers, query);
  const current = { ...query, page: result.page };
  const sortHeader = (field: CustomerColumn, numeric = false) => {
    const options = customerSorts.filter(option => option.field === field);
    const active = options.find(option => option.value === query.sort);
    const next = options.find(option => option !== active) ?? options[0];
    return <SortLinkHeader label={next.title} className={numeric ? styles.numeric : undefined}
      direction={active?.direction ?? null} nextDirection={next.direction}
      href={customerCenterHref(path, { ...query, page: 1, sort: next.value })} />;
  };
  const customerNames = new Map(customers.map((customer) => [customer.id, customer.name]));
  const balances = customers.reduce((sum, customer) => sum + customer.points_balance, 0);
  const withOrders = customers.filter((customer) => customer.order_count > 0).length;
  const unavailable = notConfigured || Boolean(error);

  return (
    <main className={`admin-content admin-content-wide min-w-0 ${styles.root}`}>
      <header className={styles.heading}>
        <div><h1>Гости и лояльность</h1><p>Профили гостей, способы входа, история покупок и бонусы.</p></div>
        <Link href="/admin/analytics/audience" className={styles.button}><ChartPie size={17} aria-hidden /> Сегменты клиентов</Link>
      </header>
      <CustomerCenterNav path={path} query={current} />
      {unavailable ? <p className={styles.error} role="alert">{notConfigured ? "База данных не подключена." : "Не удалось загрузить данные гостей."}</p> : (
        <>
          <dl className={styles.metrics} aria-label="Общие показатели">
            <div className={styles.metric}><dt>Гостей</dt><dd>{number.format(customers.length)}</dd></div>
            <div className={styles.metric}><dt>Гостей с заказами</dt><dd>{number.format(withOrders)}</dd></div>
            <div className={styles.metric}><dt>Баллов на счетах</dt><dd>{number.format(balances)}</dd></div>
          </dl>
          {loyalty ? <section className={`${styles.panel} ${styles.program}`} aria-labelledby="loyalty-program">
            <div><h2 id="loyalty-program">Как работает программа</h2>{process.env.ACORE_DEMO === "1"
              ? <p>В демо начисляем 5% от стоимости блюд без доставки. Примеры списаний и подарков видны в журнале.</p>
              : <p><strong>10% от суммы покупки</strong> по базовым правилам, включая доставку. Начисление после выполненного заказа и допустимого статуса оплаты.</p>}<p><Link href="/legal/loyalty">Правила программы</Link></p></div>
            <div><p>Гость вступает добровольно и получает QR-карту для кассы. Баллы пока можно накапливать, оплата ими ещё недоступна.</p><p>По текущим правилам баллы не сгорают. При возврате или отмене начисление корректируется в журнале.</p></div>
          </section> : null}
          <section className={styles.panel} aria-labelledby="customer-directory">
            <div className={styles.panelHeader}><h2 id="customer-directory">{loyalty ? "Гости и баллы" : "Пользователи"}</h2><span className={styles.muted}>Найдено {number.format(result.total)} из {number.format(customers.length)}</span></div>
            <form action={path} method="get" className={styles.filters} key={customerCenterHref(path, query)} aria-label="Фильтры пользователей">
              {query.operation !== "all" && <input type="hidden" name="operation" value={query.operation} />}
              <label className={styles.field}>Поиск<input name="q" type="search" placeholder="Имя или телефон" defaultValue={query.q} maxLength={160} /></label>
              <label className={styles.field}>Способ входа<select name="channel" defaultValue={query.channel}>{customerChannels.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
              <label className={styles.field}>Сортировка<select name="sort" defaultValue={query.sort}>{customerSorts.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
              <button className={styles.primary} type="submit"><Search size={15} aria-hidden /> Найти</button>
            </form>
            {result.customers.length ? (
              <>
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead><tr>
                      {sortHeader("name")}<th scope="col">Способы входа</th>
                      {sortHeader("points", true)}{sortHeader("frequency", true)}{sortHeader("total", true)}
                      {loyalty ? <>{sortHeader("earned", true)}{sortHeader("spent", true)}</> : <>{sortHeader("recent")}{sortHeader("login")}</>}
                    </tr></thead>
                    <tbody>{result.customers.map((customer) => <tr key={customer.id}>
                      <td><Link href={customerDetailHref(customer.id, path, current)} className={styles.customerLink}><AvatarPreview avatar={customer.avatar} name={customer.name} size="xs" /><span><span className={styles.customerName}>{customer.name || "Без имени"}</span><small>{customer.phone || "Телефон не указан"}</small></span></Link></td>
                      <td>{customer.identities.length ? <><div className={styles.badges}>{customer.identities.map((identity) => <IdentityProviderBadge key={identity.id} provider={identity.provider} phoneVerified={identity.phoneVerified} />)}</div>{customer.identities.some((identity) => identity.provider === "phone") && customer.identities.some((identity) => identity.provider === "max") ? <p className={styles.muted}>Оба способа</p> : null}</> : <span className={styles.muted}>Нет привязок</span>}</td>
                      <td className={`${styles.numeric} ${styles.balance}`}>{number.format(customer.points_balance)}</td><td className={styles.numeric}>{number.format(customer.order_count)}</td><td className={styles.numeric}>{number.format(customer.order_total)} ₽</td>
                      {loyalty ? <><td className={styles.numeric}>{number.format(customer.total_earned)}</td><td className={styles.numeric}>{number.format(customer.total_spent)}</td></> : <><td>{formatDate(customer.created_at)}</td><td>{formatDate(customer.last_login_at)}</td></>}
                    </tr>)}</tbody>
                  </table>
                </div>
                <div className={styles.pagination}>
                  <p className={styles.muted}>{result.start + 1}–{result.start + result.customers.length} из {result.total} · Учитываются все заказы</p>
                  <nav aria-label="Страницы пользователей">
                    {result.page > 1 ? <Link className={styles.button} href={customerCenterHref(path, { ...current, page: result.page - 1 })} aria-label="Предыдущая страница"><ArrowLeft size={15} /></Link> : <span className={styles.button} aria-disabled="true"><ArrowLeft size={15} /></span>}
                    <span>{result.page} / {result.pageCount}</span>
                    {result.page < result.pageCount ? <Link className={styles.button} href={customerCenterHref(path, { ...current, page: result.page + 1 })} aria-label="Следующая страница"><ArrowRight size={15} /></Link> : <span className={styles.button} aria-disabled="true"><ArrowRight size={15} /></span>}
                  </nav>
                </div>
              </>
            ) : <div className={styles.empty}>{customers.length ? <>По заданным условиям гости не найдены. <Link className={styles.button} href={path}>Сбросить фильтры</Link></> : "Пользователей пока нет."}</div>}
          </section>
          {loyalty ? <section className={`${styles.panel} ${styles.operations}`} aria-labelledby="loyalty-operations">
            <div className={styles.panelHeader}><h2 id="loyalty-operations">Журнал бонусов</h2><span className={styles.muted}>Последние 100 операций выбранного типа по всем гостям</span></div>
            <nav className={styles.operationFilters} aria-label="Тип бонусной операции">
              {operationFilters.map(({ value, label }) => <Link key={value} prefetch={false}
                aria-current={query.operation === value ? "page" : undefined}
                href={customerCenterHref(path, { ...current, operation: value }) + "#loyalty-operations"}>{label}</Link>)}
            </nav>
            {transactionsError ? <p className={styles.error}>Не удалось загрузить журнал операций.</p> : transactions.length ? (
              <TableSort key={query.operation} searchLabel="Поиск по журналу">
                <div className={styles.tableWrap}>
                  <table className={styles.table}><thead><tr>
                    <SortHeader column="date" defaultDirection="desc">Дата</SortHeader><SortHeader column="name">Гость</SortHeader>
                    <SortHeader column="type">Операция</SortHeader><SortHeader column="reason">Причина</SortHeader>
                    <SortHeader column="points" defaultDirection="desc" className={styles.numeric}>Баллы</SortHeader>
                  </tr></thead>
                    <SortBody emptyColSpan={5} rows={transactions.map(transaction => {
                      const name = customerNames.get(transaction.customer_id) || "Гость";
                      const type = loyaltyTransactionLabels[transaction.type];
                      const reason = loyaltyTransactionReason(transaction);
                      const date = formatDate(transaction.created_at);
                      return { key: transaction.id, values: { date: Date.parse(transaction.created_at), name, type, reason, points: transaction.points },
                        searchText: [name, type, reason, date, transaction.points].join(" "),
                        content: <tr>
                          <td>{date}</td>
                          <td>{customerNames.has(transaction.customer_id) ? <Link href={customerDetailHref(transaction.customer_id, path, current)} className={styles.customerLink}>{name}</Link> : "Гость недоступен"}</td>
                          <td>{type}</td><td>{reason}</td>
                          <td className={`${styles.numeric} ${transaction.points > 0 ? styles.positive : transaction.points < 0 ? styles.negative : ""}`}>
                            {transaction.points > 0 ? "+" : ""}{number.format(transaction.points)}
                          </td>
                        </tr> };
                    })} />
                  </table>
                </div>
              </TableSort>
            ) : <p className={styles.empty}>Операций этого типа пока нет.</p>}
          </section> : null}
        </>
      )}
    </main>
  );
}
