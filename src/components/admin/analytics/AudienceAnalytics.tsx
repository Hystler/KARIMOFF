import type { AudienceDashboard } from "@/lib/analytics/types";
import type { RetentionDashboard } from "@/lib/analytics/retention-query";
import { formatNumber, formatPercent, formatRub } from "@/lib/format";
import { ReportBreakdown } from "./ReportBreakdown";
import { RetentionReport } from "./RetentionReport";
import styles from "./RetentionReport.module.css";

function Metric({ label, value, hint }: { label: string; value: string; hint: string }) {
  return <div className={styles.definition}><dt>{label}</dt><dd>{value}</dd><small>{hint}</small></div>;
}

function Bar({ value, tone = "accent" }: { value: number; tone?: "accent" | "success" | "muted" }) {
  return <span className={styles.bar} data-tone={tone} aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(0, value))}%` }} /></span>;
}

export function AudienceAnalytics({ dashboard }: { dashboard: AudienceDashboard & { retention: RetentionDashboard } }) {
  const { firstTimeGuests, returningGuests } = dashboard.retention.summary;
  const maxPreferenceRevenue = Math.max(1, ...dashboard.preferences.map(row => row.revenue));
  return (
    <div className={styles.audienceRoot}>
      <section className={styles.panel}>
        <header><div><h2>Известная аудитория</h2><p>{dashboard.coreSummary}</p></div></header>
        <dl className={`${styles.definitions} ${styles.audienceMetrics}`} aria-label="Показатели аудитории">
          <Metric label="Гостей в базе" value={formatNumber(dashboard.customers)} hint={`${formatNumber(dashboard.activeCustomers)} покупали за период`} />
          <Metric label="Повторные гости" value={dashboard.customers ? formatPercent(dashboard.repeatRatePercent) : "—"} hint="Два заказа и больше" />
          <Metric label="LTV гостя" value={dashboard.customers ? formatRub(dashboard.averageLifetimeRevenue) : "—"} hint={`${formatNumber(dashboard.averageLifetimeOrders, 1)} заказа в среднем`} />
          <Metric label="Давность покупки" value={dashboard.medianRecencyDays === null ? "—" : `${formatNumber(dashboard.medianRecencyDays)} дн.`} hint="Медиана по известной истории" />
          <Metric label="Продажи со связью" value={dashboard.totalSales ? formatPercent(dashboard.identifiedCoveragePercent) : "—"} hint={`${formatNumber(dashboard.identifiedSales)} из ${formatNumber(dashboard.totalSales)} заказов`} />
        </dl>
        <p className={styles.note}>{process.env.ACORE_DEMO === "1"
          ? "Все гости и заказы вымышлены. Сегменты рассчитаны по частоте и давности покупок."
          : "Профиль строится по реальным заказам и способам входа. Предполагаемые пол, интересы и доход здесь не используются."}</p>
      </section>

      <div data-chart-pair="" className={styles.twoColumns}>
        <section className={styles.panel}>
          <header><div><h2>Кто покупал за период</h2><p>По дате первого известного заказа</p></div></header>
          <ReportBreakdown
            totalLabel="Активных гостей"
            unit="guests"
            empty="За период нет покупок с привязкой к гостю."
            parts={[
              { label: "Новые", value: firstTimeGuests },
              { label: "Вернувшиеся", value: returningGuests }
            ]}
          />
        </section>
        <section className={styles.panel}>
          <header><div><h2>Состав базы гостей</h2><p>По частоте и давности покупок на конец периода</p></div></header>
          <ReportBreakdown
            totalLabel="Гостей в базе"
            unit="guests"
            empty="Для разбивки нужны заказы с привязкой к гостю."
            parts={dashboard.segments.map(row => ({ label: row.label, value: row.customers }))}
          />
        </section>
      </div>

      <RetentionReport data={dashboard.retention} />

      <div className={styles.twoColumns}>
        <section className={styles.panel}>
          <header><div><h2>Поведенческие сегменты</h2><p>На конец выбранного периода</p></div></header>
          <ul className={styles.segmentList}>
            {dashboard.segments.map(segment => (
              <li key={segment.key}>
                <div><strong>{segment.label}</strong><small>{segment.description}</small></div>
                <div><strong>{formatNumber(segment.customers)}</strong><small>{formatPercent(segment.share)}</small></div>
                <Bar value={segment.share} tone={segment.key === "loyal" ? "success" : segment.key === "sleeping" ? "muted" : "accent"} />
                <dl><div><dt>Выручка за историю</dt><dd>{formatRub(segment.revenue)}</dd></div><div><dt>Средний чек</dt><dd>{segment.customers ? formatRub(segment.averageCheck) : "—"}</dd></div></dl>
              </li>
            ))}
          </ul>
        </section>

        <section className={styles.panel}>
          <header><div><h2>Частота заказов</h2><p>За всю известную историю</p></div></header>
          <ul className={styles.frequencyList}>
            {dashboard.frequencies.map(row => <li key={row.key}><div><strong>{row.label}</strong><small>{formatNumber(row.customers)} гостей</small></div><b>{formatPercent(row.share)}</b><Bar value={row.share} tone="success" /></li>)}
          </ul>
          <dl className={`${styles.definitions} ${styles.discountMetrics}`}>
            <Metric label="Карта гостя" value={dashboard.customers ? formatPercent(dashboard.loyaltyCardCoveragePercent) : "—"} hint="Уже выпущена" />
            <Metric label="Можно уведомлять" value={dashboard.customers ? formatPercent(dashboard.marketingReachPercent) : "—"} hint="Есть согласие" />
          </dl>
        </section>
      </div>

      <div className={styles.twoColumns}>
        <section className={styles.panel}>
          <header><div><h2>Общие предпочтения гостей</h2><p>За выбранный период по идентифицированным заказам</p></div></header>
          {dashboard.preferences.length ? <ul className={styles.preferenceList}>
            {dashboard.preferences.map(row => <li key={row.key}>
              <div><strong>{row.name}</strong><Bar value={(row.revenue / maxPreferenceRevenue) * 100} /></div>
              <div><strong>{formatRub(row.revenue)}</strong><small>{formatNumber(row.customers)} гостей · {formatPercent(row.share)}</small></div>
            </li>)}
          </ul> : <p className={styles.empty}>Пока нет предпочтений. Нужны заказы, привязанные к гостям.</p>}
        </section>

        <section className={styles.panel}>
          <header><div><h2>Как знаем гостей</h2><p>Связанные способы входа</p></div></header>
          {dashboard.identities.length ? <ul className={styles.identityList}>
            {dashboard.identities.map(row => <li key={row.provider}><div><strong>{row.label}</strong><small>{formatNumber(row.customers)} профилей</small></div><b>{formatPercent(row.share)}</b></li>)}
          </ul> : <p className={styles.empty}>Нет связанных способов входа.</p>}
          <div className={styles.demography}>
            <strong>Возраст указан у {formatPercent(dashboard.ageCoveragePercent)} гостей</strong>
            {dashboard.ageGroups.length ? <div>{dashboard.ageGroups.map(row => <span key={row.key}>{row.label} <b>{formatPercent(row.share)}</b></span>)}</div> : <p>Разбивка появится после 10 заполненных дат рождения и только когда группы достаточно крупные.</p>}
            <p>Пол и доход гостей не собираются.</p>
          </div>
        </section>
      </div>
    </div>
  );
}
