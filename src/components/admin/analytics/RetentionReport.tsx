import { SortBody, SortHeader, TableSort } from "@/components/admin/TableSort";
import type { CSSProperties } from "react";
import type { RetentionDashboard, RetentionPreference } from "@/lib/analytics/retention-query";
import { formatNumber, formatPercent, formatRub } from "@/lib/format";
import styles from "./RetentionReport.module.css";

function ratio(numerator: number, denominator: number) {
  return denominator > 0 ? numerator / denominator * 100 : null;
}
function pct(numerator: number, denominator: number) {
  return formatPercent(ratio(numerator, denominator));
}
function money(value: number | null) { return value === null ? "—" : formatRub(value); }
function dateLabel(value: string) {
  return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Moscow" }).format(new Date(value));
}
function monthLabel(value: string) {
  return new Intl.DateTimeFormat("ru-RU", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}T12:00:00Z`));
}
function Definition({ label, value, subtitle }: { label: string; value: string; subtitle: string }) {
  return <div className={styles.definition}><dt>{label}</dt><dd>{value}</dd><small>{subtitle}</small></div>;
}
function DishList({ items, title, subtitle }: { items: RetentionPreference[]; title: string; subtitle: string }) {
  const max = Math.max(1, ...items.map(item => item.customers));
  return <div className={styles.dishColumn}>
    <h3>{title}</h3><p>{subtitle}</p>
    {items.length ? <ul className={styles.dishes}>{items.map(item => <li key={item.key}>
      <div><strong>{item.name}</strong><span>{formatNumber(item.units, 1)} порций</span></div>
      <span className={styles.bar}><i style={{ width: `${item.customers / max * 100}%` }} /></span>
      <b>{formatNumber(item.customers)} гостей</b>
    </li>)}</ul> : <p className={styles.empty}>Покупок этой группы за период пока нет.</p>}
  </div>;
}

function ReturnCohorts({ data }: { data: RetentionDashboard }) {
  return <section className={styles.panel}>
    <header><div><h2>Возврат после первого заказа</h2><p>По известной истории покупок до {dateLabel(data.summary.asOf)}</p></div></header>
    <dl className={`${styles.definitions} ${styles.horizons}`}>
      {data.rates.map(rate => <Definition key={rate.days} label={`За ${rate.days} дней`} value={pct(rate.returned, rate.eligible)}
        subtitle={rate.eligible ? `${formatNumber(rate.returned)} из ${formatNumber(rate.eligible)} гостей` : "Окно ещё не завершилось"} />)}
    </dl>
    {data.cohorts.length > 0 && <TableSort><div className={styles.scroll}>
      <table className={`${styles.table} ${styles.cohortTable}`}>
        <caption>Когорты по месяцу первого заказа</caption>
        <thead><tr><SortHeader column="month">Месяц</SortHeader><SortHeader column="acquired" defaultDirection="desc">Новых гостей</SortHeader>{data.rates.map(rate => <SortHeader key={rate.days} column={String(rate.days)} defaultDirection="desc">{rate.days} дн.</SortHeader>)}</tr></thead>
        <SortBody rows={data.cohorts.map(cohort => ({
          key: cohort.month,
          values: { month: cohort.month, acquired: cohort.acquired, ...Object.fromEntries(cohort.rates.map(rate => [rate.days, ratio(rate.returned, rate.eligible)])) },
          content: <tr>
          <th scope="row">{monthLabel(cohort.month)}</th><td>{formatNumber(cohort.acquired)}</td>
          {cohort.rates.map(rate => <td key={rate.days}>
            {rate.eligible ? <div className={styles.rateCell} style={{ "--share": ratio(rate.returned, rate.eligible) ?? 0 } as CSSProperties}>
              <strong>{pct(rate.returned, rate.eligible)}</strong><small>{formatNumber(rate.returned)} / {formatNumber(rate.eligible)}</small>
            </div> : <span className={styles.immature} title="Нет гостей с завершившимся окном наблюдения">—</span>}
          </td>)}
        </tr>
        }))}/>
      </table>
    </div></TableSort>}
    <p className={styles.note}>В каждом горизонте участвуют только гости, для которых истекло полное окно наблюдения. Возврат — следующий учтённый заказ в пределах этого окна. У каждого горизонта своя база. Тире означает, что окно ещё не завершилось.</p>
  </section>;
}

function OrderSteps({ data }: { data: RetentionDashboard }) {
  const reached = data.steps[0]?.reached ?? 0;
  return <section className={styles.panel}>
    <header><div><h2>Где теряются повторные заказы</h2><p>Переходы между порядковыми номерами заказа за 30 дней</p></div></header>
    <div className={styles.scroll}>
      <table className={`${styles.table} ${styles.steps}`}>
        <thead><tr><th scope="col">Переход</th><th scope="col">Дошли до заказа</th><th scope="col">Вернулись за 30 дн.</th><th scope="col">Не вернулись за 30 дн.</th></tr></thead>
        <tbody>{data.steps.map(step => <tr key={step.order}>
          <th scope="row">{step.order} → {step.order + 1}</th>
          <td><div className={styles.stepBar}><span className={styles.bar}><i style={{ width: `${ratio(step.reached, reached) ?? 0}%` }} /></span><strong>{formatNumber(step.reached)}</strong></div></td>
          <td><strong>{pct(step.returned, step.eligible)}</strong><small>{step.eligible ? `${formatNumber(step.returned)} / ${formatNumber(step.eligible)}` : "Окно открыто"}</small></td>
          <td><strong>{pct(step.eligible - step.returned, step.eligible)}</strong><small>{step.eligible ? `${formatNumber(step.eligible - step.returned)} гостей` : "—"}</small></td>
        </tr>)}</tbody>
      </table>
    </div>
    <p className={styles.note}>Переход оценивается по заказам, после которых прошло не менее 30 дней. Более свежие заказы входят в число достигнутых, но пока не участвуют в оценке возврата.</p>
  </section>;
}

function ProfileValue({ data }: { data: RetentionDashboard }) {
  const { summary } = data;
  return <section className={styles.panel}>
    <header><div><h2>Ценность гостя и состав аудитории</h2><p>{summary.historyStart ? `История покупок с ${dateLabel(summary.historyStart)}` : "История покупок пока отсутствует"}</p></div></header>
    <dl className={`${styles.definitions} ${styles.horizons}`}>
      <Definition label="Новые за период" value={formatNumber(summary.firstTimeGuests)} subtitle={`${pct(summary.firstTimeGuests, summary.activeGuests)} активных гостей`} />
      <Definition label="Вернувшиеся за период" value={formatNumber(summary.returningGuests)} subtitle={`${pct(summary.returningGuests, summary.activeGuests)} активных гостей`} />
      <Definition label="LTV повторных гостей" value={money(summary.repeatLifetimeValue)} subtitle={`${formatNumber(summary.repeatGuests)} гостей с 2+ заказами`} />
      <Definition label="LTV с одним заказом" value={money(summary.oneOrderLifetimeValue)} subtitle={`${formatNumber(summary.knownGuests - summary.repeatGuests)} гостей пока купили один раз`} />
    </dl>
    <p className={styles.note}>LTV здесь отражает накопленную чистую выручку по учтённым заказам на гостя. Первая покупка считается в выбранном срезе продаж. История до подключения источника недоступна.</p>
  </section>;
}

function RetentionRisk({ data }: { data: RetentionDashboard }) {
  return <section className={styles.panel}>
    <header><div><h2>Гости с риском ухода</h2><p>Последняя покупка на дату отчёта</p></div></header>
    <dl className={`${styles.riskList} ${styles.definitions}`}>
      <Definition label="Повторные · 61–120 дней" value={formatNumber(data.risk.guests)} subtitle={`${formatRub(data.risk.revenue)} выручки за всю известную историю`} />
      <Definition label="Повторные · больше 120 дней" value={formatNumber(data.risk.sleeping)} subtitle="Давно не заказывали" />
      <Definition label="Только один заказ · больше 30 дней" value={formatNumber(data.risk.singleLapsed)} subtitle="Пока не сделали второй заказ" />
    </dl>
  </section>;
}

function Discounts({ data }: { data: RetentionDashboard }) {
  const discounts = data.discounts;
  const discounted = discounts.groups.find(group => group.group === "discount");
  const full = discounts.groups.find(group => group.group === "full");
  return <section className={styles.panel}>
    <header><div><h2>Скидки и повторные покупки</h2><p>Возврат после первого заказа в течение 30 дней</p></div></header>
    {discounts.knownFirstPurchases > 0 ? <dl className={`${styles.definitions} ${styles.discountMetrics}`}>
      <Definition label="С первой скидкой" value={pct(discounted?.returned ?? 0, discounted?.eligible ?? 0)} subtitle={`${formatNumber(discounted?.returned ?? 0)} из ${formatNumber(discounted?.eligible ?? 0)} гостей`} />
      <Definition label="Без первой скидки" value={pct(full?.returned ?? 0, full?.eligible ?? 0)} subtitle={`${formatNumber(full?.returned ?? 0)} из ${formatNumber(full?.eligible ?? 0)} гостей`} />
    </dl> : <p className={styles.unavailable}>Недостаточно данных о скидках на первых покупках идентифицированных гостей.</p>}
    <dl className={styles.coverage}>
      <div><dt>Покрытие первых покупок</dt><dd>{formatNumber(discounts.knownFirstPurchases)} из {formatNumber(discounts.matureFirstPurchases)}</dd></div>
      <div><dt>Продажи за период со сведениями о скидке</dt><dd>{formatNumber(discounts.periodDiscountKnownOrders)} из {formatNumber(discounts.periodIdentifiedOrders)}</dd></div>
    </dl>
    {discounts.periodDiscountKnownOrders > 0 && <dl className={styles.coverage}>
      <div><dt>Повторные заказы среди заказов со скидкой</dt><dd>{pct(discounts.discountedRepeatOrders, discounts.discountedOrders)}</dd></div>
      <div><dt>Повторные заказы среди заказов без скидки</dt><dd>{pct(discounts.fullPriceRepeatOrders, discounts.fullPriceOrders)}</dd></div>
    </dl>}
    <p className={styles.note}>В сравнение входят заказы, где источник или подтверждённо сопоставленный кассовый чек передал сумму скидки. Неизвестные скидки исключены. Разница отражает наблюдаемую связь между покупками и скидками.</p>
  </section>;
}

export function RetentionReport({ data }: { data: RetentionDashboard }) {
  return <div className={styles.report}>
    <ReturnCohorts data={data} />
    <OrderSteps data={data} />
    <ProfileValue data={data} />
    <section className={styles.panel}>
      <header><div><h2>Что выбирают новые и постоянные гости</h2><p>Популярные блюда по числу идентифицированных покупателей за период</p></div></header>
      <div className={styles.twoColumns}>
        <DishList title="Новые гости" subtitle="Блюда в первом заказе" items={data.preferences.new} />
        <DishList title="Постоянные гости" subtitle="Блюда, начиная с пятого заказа" items={data.preferences.loyal} />
      </div>
    </section>
    <div className={styles.twoColumns}><RetentionRisk data={data} /><Discounts data={data} /></div>
  </div>;
}
