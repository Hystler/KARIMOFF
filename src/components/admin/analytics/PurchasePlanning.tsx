import { TableSort, SortHeader, SortBody } from "../TableSort";
import Link from "next/link";
import { AlertTriangle, ArrowRight, CalendarDays, Factory, PackageCheck, ShoppingBasket } from "lucide-react";
import { formatRub } from "@/lib/format";
import type { getPurchasePlanning } from "@/lib/analytics/planning";
import { PLANNING_HORIZONS } from "@/lib/analytics/planning-math";
import styles from "./PurchasePlanning.module.css";

type Plan = Awaited<ReturnType<typeof getPurchasePlanning>>;
const number = (value: number, digits = 1) => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: digits }).format(value);
const quantity = (value: number | null, unit: string) => value === null ? "Неизвестно" : `${number(value)} ${unit === "g" ? "г" : unit === "ml" ? "мл" : "шт"}`;
const date = (value: string) => new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long" }).format(new Date(`${value}T12:00:00Z`));
const percent = (value: number | null) => value === null ? "Нет продаж" : `${number(value)}%`;

export function PurchasePlanning({ plan }: { plan: Plan }) {
  const hasSales = plan.activeDays > 0;
  const hasDemand = hasSales || plan.confirmedUnitsWithBuffer > 0;
  const incomplete = plan.products.filter((product) => product.issue);
  const needsProduction = plan.production.filter((row) => row.batches === null || row.batches > 0);
  const risk = plan.rows.filter((row) => row.daysLeft !== null && row.daysLeft < plan.options.horizon).length;
  return <div className={styles.plan}>
    <form className={styles.filters} method="get">
      {plan.options.forecastBasis ? <input type="hidden" name="forecastBasis" value={plan.options.forecastBasis}/> : null}
      {plan.options.forecastTarget !== undefined ? <input type="hidden" name="forecastTarget" value={plan.options.forecastTarget}/> : null}
      <label>История продаж<select name="history" defaultValue={plan.options.history}>
        <option value="28">4 недели · 28 дней</option><option value="56">8 недель · 56 дней</option><option value="84">12 недель · 84 дня</option>
      </select></label>
      <label>Закупка на<select name="days" defaultValue={plan.options.horizon}>
        {PLANNING_HORIZONS.map((days) => <option key={days} value={days}>{days} {days === 1 ? "день" : days < 5 ? "дня" : "дней"}</option>)}
      </select></label>
      <label>Страховой запас<select name="buffer" defaultValue={plan.options.bufferDays}>
        <option value="0">Без запаса</option>{[1, 2, 3, 7].map((days) => <option key={days} value={days}>+{days} {days === 1 ? "день" : days < 5 ? "дня" : "дней"}</option>)}</select></label>
      <button className={styles.calculate} type="submit"><CalendarDays size={17} strokeWidth={1.8} aria-hidden="true" />Рассчитать</button>
      <p className={styles.period}>{date(plan.from)} — {date(plan.through)} · {plan.days} календарных дней истории · все точки и каналы · прогноз на {plan.options.horizon} {plan.options.horizon === 1 ? "день" : plan.options.horizon < 5 ? "дня" : "дней"}. Сегодня — оставшийся ожидаемый спрос.</p>
      {plan.options.forecastBasis ? <div className={styles.scenario}>
        <span>{plan.options.forecastBasis === "goal" ? `Сценарий прибыли ${formatRub(plan.options.forecastTarget, 0)} за месяц` : "Скользящий прогноз продаж"}. {plan.scenarioAvailable ? plan.options.forecastBasis === "goal" && plan.options.history !== 28 ? "Темп к цели основан на последних 28 днях. Для состава закупки выбрана отдельная история." : "" : "Недостаточно истории или вводных для сценария, показан базовый расчёт."}</span>
        <Link href="/admin/analytics/forecast">Вернуться к прогнозу <ArrowRight size={14} aria-hidden="true"/></Link>
        <Link href={`/admin/analytics/planning?history=${plan.options.history}&days=${plan.options.horizon}&buffer=${plan.options.bufferDays}`}>Обычный план закупок</Link>
      </div> : null}
    </form>

    <section className={styles.metrics} aria-label="Показатели планирования">
      <div><span>Продажи за период</span><strong>{formatRub(plan.totalRevenue, 0)}</strong><small>{number(plan.totalUnits)} позиций · {number(plan.averageOrders)} заказов в день</small></div>
      <div><span>Продажи с известным составом</span><strong>{percent(plan.coverage)}</strong><small>{hasSales ? `По выручке — ${percent(plan.revenueCoverage)}` : "Для расчёта нужна история продаж"}</small></div>
      <div><span>Риск дефицита</span><strong className={risk > 0 ? styles.danger : undefined}>{!plan.rows.length ? "—" : risk}</strong><small>Позиций, которых может не хватить</small></div>
      <div><span>{plan.budgetComplete ? "Бюджет закупки" : "Рассчитанная часть бюджета"}</span><strong>{plan.rows.length ? formatRub(plan.knownBudget, 0) : "—"}</strong><small>{plan.budgetComplete ? "По учётным закупочным ценам" : "Не является полным бюджетом"}</small></div>
    </section>

    <div role="status" className={styles.info}>
      <strong>{plan.reservationCoverageAvailable ? `Подтверждено в будущих бронях: ${number(plan.confirmedUnits)} блюд` : "Данные будущих броней недоступны"}</strong>
      <p>{plan.reservationCoverageAvailable ? `С учётом страхового периода — ${number(plan.confirmedUnitsWithBuffer)} блюд. По каждому товару и дню берётся не меньше подтверждённого количества; сверх обычного прогноза на основной период добавлено ${number(plan.preorderUplift)} поз. Предзаказ не является состоявшейся продажей.` : "Проверьте подключение данных бронирования. Сейчас потребность рассчитана по истории продаж."}</p>
      {plan.reservationCoverageAvailable ? <Link className={styles.textLink} href="/admin/reservations">Открыть брони и подготовку</Link> : null}
    </div>

    {!hasDemand ? <div role="status" className={styles.info}>
      <strong>За выбранный период нет продаж и подтверждённых предзаказов</strong>
      <p>Увеличьте период истории или дождитесь новых продаж и броней. Тогда появятся прогноз расхода и список закупок.</p>
    </div> : !plan.budgetComplete || plan.activeDays < plan.days || plan.stockDeficits > 0 ? <div role="status" className={styles.warning}>
      <AlertTriangle size={20} aria-hidden="true"/><div>
        <strong>{plan.budgetComplete ? "Проверьте исходные данные" : "Бюджет рассчитан не полностью"}</strong>
        <p>Вне расчёта: {incomplete.length} составов · {number(plan.totalUnits - plan.coveredUnits)} исторических позиций · {formatRub(plan.totalRevenue - plan.coveredRevenue, 0)} выручки. Без остатка: {plan.missingStock}. Без цены закупки: {plan.missingPrices}. Без размера упаковки: {plan.missingPackages}.</p>
        {plan.confirmedUnitsWithBuffer > plan.coveredConfirmedUnitsWithBuffer ? <p>Не подтверждён состав для {number(plan.confirmedUnitsWithBuffer - plan.coveredConfirmedUnitsWithBuffer)} блюд в предзаказах.</p> : null}
        {incomplete.length ? <a href="#planning-products">Исключённые позиции и причины</a> : null}
        {plan.stockDeficits > 0 ? <p>Дефицит с резервами: {plan.stockDeficits}; отрицательных остатков: {plan.negativeStock}. Дефицит включён в потребность.</p> : null}
        <p>Дней с продажами: {plan.activeDays} из {plan.days}. Дни без продаж включены в среднее.</p>
      </div>
    </div> : null}

    {hasDemand && <>
    <section className={styles.section}>
      <header><h2><ShoppingBasket size={21} strokeWidth={1.8} aria-hidden="true"/>Потребность в ингредиентах</h2></header>
      <p className={styles.note}>Подтверждённые составы и добавки, спрос по дням недели. В расход включены потери при обработке и сырьё для рассчитанного выпуска полуфабрикатов.</p>
      <div className={styles.scroll} tabIndex={0} role="region" aria-label="Ингредиенты к пополнению">
        <TableSort><table className={styles.ingredients}>
          <thead><tr><SortHeader column="name">Ингредиент</SortHeader><SortHeader column="daily" defaultDirection="desc">В день (прогноз)</SortHeader><SortHeader column="demand" defaultDirection="desc">На период</SortHeader><SortHeader column="recorded" defaultDirection="desc">В учёте / резерв</SortHeader><SortHeader column="available">Доступно</SortHeader><SortHeader column="days">Запас, дней</SortHeader><SortHeader column="purchase" defaultDirection="desc">Пополнение</SortHeader><SortHeader column="packages" defaultDirection="desc">Упаковка / кол-во</SortHeader><SortHeader column="budget" defaultDirection="desc">Сумма закупки</SortHeader></tr></thead>
          <SortBody rows={plan.rows.map((row) => ({ key: row.id, values: { name: row.name, daily: row.forecastPerDay, demand: row.demand, recorded: row.recordedStock, available: row.available, days: row.available === null ? null : row.daysLeft ?? 366, purchase: row.productionRecipeId ? row.plannedOutput ?? row.shortage : row.purchase, packages: row.productionRecipeId ? null : row.packages, budget: row.productionRecipeId ? null : row.budget }, content: <tr>
            <th scope="row">{row.name}</th>
            <td>{quantity(row.forecastPerDay, row.unit)}</td><td>{quantity(row.demand, row.unit)}<small>Цель с запасом: {quantity(row.target, row.unit)}</small></td>
            <td>{quantity(row.recordedStock, row.unit)}<small>Резерв: {quantity(row.reserved, row.unit)}</small>
              {row.stockDeficit !== null && row.stockDeficit > 0 ? <small className={styles.danger}>Дефицит {quantity(row.stockDeficit, row.unit)}</small> : null}
            </td>
            <td>{quantity(row.available, row.unit)}</td>
            <td className={row.daysLeft !== null && row.daysLeft < plan.options.horizon ? styles.danger : undefined}>{row.available === null ? "Неизвестно" : row.daysLeft === null ? ">365" : number(row.daysLeft)}</td>
            <td>{row.productionRecipeId ? row.productionIssue ? <span className={styles.caution}>{row.productionIssue}</span> : <a className={styles.textLink} href="#planning-production">К выпуску {quantity(row.plannedOutput ?? row.shortage, row.unit)}</a> : row.purchase === null ? "Уточнить остаток" : quantity(row.purchase, row.unit)}{row.shortage !== null && !row.productionRecipeId ? <small>Не хватает: {quantity(row.shortage, row.unit)}</small> : null}</td>
            <td>{row.productionRecipeId ? "По выходу карты" : <>{row.packageSize === null ? "Размер неизвестен" : quantity(row.packageSize, row.unit)}<small>{row.packages === null ? "Без округления до упаковки" : `${number(row.packages, 0)} уп.`}</small></>}</td>
            <td>{row.productionRecipeId ? "Выпуск" : row.budget === null ? "Цена или остаток неизвестны" : formatRub(row.budget, 0)}</td>
          </tr> }))} />
        </table></TableSort>
      </div>
      {!plan.rows.length ? <p className={styles.note}>Нет спроса с достоверным составом за выбранный период.</p> : null}
      <p className={styles.note}>Пополнение включает страховой запас и минимальный остаток. Используем текущие закупочные цены. Позиции без цены помечаем отдельно. Сроки поставки и годности не включены.</p>
    </section>

    <section className={styles.section} id="planning-production">
      <header><h2><Factory size={21} strokeWidth={1.8} aria-hidden="true"/>Заготовки и выпуск</h2><Link className={styles.textLink} href="/admin/production">Карты производства <ArrowRight size={14} aria-hidden="true"/></Link></header>
      {needsProduction.length ? <div className={styles.scroll} role="region" tabIndex={0} aria-label="План производственного выпуска">
        <TableSort><table className={styles.production}>
          <thead><tr><SortHeader column="name">Карта выпуска</SortHeader><SortHeader column="batches" defaultDirection="desc">Партий</SortHeader><SortHeader column="output" defaultDirection="desc">Выход с запасом</SortHeader><SortHeader column="minutes" defaultDirection="desc">Длительность</SortHeader><th scope="col">Сырьё на выпуск</th></tr></thead>
          <SortBody rows={needsProduction.map((row) => ({ key: row.id, values: { name: row.name, batches: row.batches, output: row.output, minutes: row.minutes }, content: <tr>
            <th scope="row"><Link className={styles.textLink} href={`/admin/production/${row.id}/edit`}>{row.name}</Link>{row.issue ? <small className={styles.danger}>{row.issue}</small> : null}</th>
            <td>{row.batches === null ? "—" : number(row.batches, 0)}<small>На основной период: {row.batchesInHorizon === null ? "—" : number(row.batchesInHorizon, 0)}</small></td>
            <td>{quantity(row.output, row.unit)}{row.portions !== null ? <small>{number(row.portions)} порций</small> : null}</td>
            <td>{row.minutes === null ? "—" : `${number(row.minutes, 0)} мин`}</td>
            <td>{row.raw.length ? <ul className={styles.rawList}>{row.raw.map((line) => <li key={line.ingredientId}>{line.name}: {quantity(line.quantity, line.unit)}</li>)}</ul> : "Уточнить карту"}</td>
          </tr> }))} />
        </table></TableSort>
      </div> : <p className={styles.note}>{plan.productionRecipeCount ? "Планируемого дефицита по действующим картам нет." : <>Нет активных производственных карт. <Link className={styles.textLink} href="/admin/production/new">Создать карту</Link></>}</p>}
      <p className={styles.note}>Партии рассчитаны по выходу действующих карт и остаткам готовых полуфабрикатов. Сырьё добавлено к общей потребности. Проведение выпуска остаётся отдельным действием в производстве.</p>
    </section>

    <section className={styles.section} id="planning-products">
      <header><h2><PackageCheck size={21} strokeWidth={1.8} aria-hidden="true"/>Прогноз и диагностика по товарам</h2><span>{plan.products.length} составов · исключено {incomplete.length}</span></header>
      <div className={styles.scroll} tabIndex={0} role="region" aria-label="Прогноз по товарам и причины исключения">
        <TableSort><table className={styles.products}>
          <thead><tr><SortHeader column="name">Товар / SKU</SortHeader><SortHeader column="sold" defaultDirection="desc">Продано</SortHeader><SortHeader column="revenue" defaultDirection="desc">Выручка</SortHeader><SortHeader column="daily" defaultDirection="desc">В день (история)</SortHeader><SortHeader column="forecast" defaultDirection="desc">Прогноз</SortHeader><SortHeader column="confirmed" defaultDirection="desc">Из предзаказов</SortHeader><SortHeader column="status">Сопоставление и состав</SortHeader></tr></thead>
          <SortBody rows={plan.products.map((product) => ({ key: product.key, values: { name: product.name, sold: product.preorder ? null : product.sold, revenue: product.preorder ? null : product.revenue, daily: product.preorder ? null : product.perDay, forecast: product.forecast, confirmed: product.preorder ? product.confirmed : null, status: product.issue ?? product.compositionSource }, content: <tr>
            <th scope="row">{product.name}{product.sku ? <small className={styles.sku}>SKU: {product.sku}</small> : null}{product.preorder ? <small>Подтверждённые брони</small> : null}</th>
            <td>{product.preorder ? "—" : number(product.sold)}</td><td>{product.preorder ? "—" : formatRub(product.revenue, 0)}</td><td>{product.preorder ? "—" : number(product.perDay)}</td><td>{number(product.forecast)}</td><td>{product.preorder ? number(product.confirmed, 0) : "—"}{product.confirmedWithBuffer > product.confirmed ? <small>С запасом: {number(product.confirmedWithBuffer, 0)}</small> : null}</td>
            <td className={styles.status}><span className={product.issue ? styles.caution : styles.success}>{product.issue ?? product.compositionSource}</span>
              {product.issue ? <small>{product.detail}{product.recipePresent ? " · Базовая техкарта есть" : " · Подтверждённой техкарты нет"}</small> : <details><summary>Состав брутто на единицу</summary><ul>{product.components.map((line, index) => <li key={`${line.ingredientId}-${index}`}>{line.name}: {quantity(line.gross, line.unit)}</li>)}</ul></details>}
            </td>
          </tr> }))} />
        </table></TableSort>
      </div>
      <p className={styles.note}>Исторические снимки заказов и подтверждённые SKU имеют приоритет над базовой техкартой. Неизвестный размер или модификация исключаются из расчёта сырья, но остаются в прогнозе и знаменателе исторического покрытия. Подтверждённые предзаказы занимают часть прогнозного спроса, а остаток распределяется по историческим составам.</p>
    </section>
    </>}
  </div>;
}
