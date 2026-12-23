"use client";

import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { simulateForecastScenario, type ForecastModel, type ForecastScenarioAssumptions } from "@/lib/analytics/forecast-math";
import { formatNumber, formatPercent, formatRub } from "@/lib/format";
import { DemandHistoryPanel } from "./DemandHistoryPanel";
import { Numeric, Slider } from "./Numeric";
import report from "./ForecastReport.module.css";
import shared from "./Reports.module.css";
import styles from "./ScenarioDetails.module.css";

const assumptions: ForecastScenarioAssumptions = { seasonality: 0, trend: 0, additionalOpex: 0, capex: 0 };
const rub = (value: number | null) => value === null ? "—" : formatRub(value);

export function ForecastScenarioPanel({ model }: { model: ForecastModel }) {
  const [draft, setDraft] = useState(assumptions);
  const update = (field: keyof ForecastScenarioAssumptions) => (value: number) => setDraft((previous) => ({ ...previous, [field]: value }));
  const baseline = simulateForecastScenario(model, assumptions);
  const scenario = simulateForecastScenario(model, draft);
  const actualGross = model.actual.foodCost === null ? null : model.actual.revenue - model.actual.foodCost;
  const rows = [
    ["Выручка", model.actual.revenue, baseline.revenue, scenario.revenue],
    ["Себестоимость", model.actual.foodCost, baseline.foodCost, scenario.foodCost],
    ["Валовая прибыль до OPEX", actualGross, baseline.gross, scenario.gross],
    ["Переменные OPEX", model.actual.variableExpenses, baseline.variableOpex, scenario.variableOpex],
    ["Постоянные OPEX", model.accruedFixedExpenses, baseline.fixedOpex, scenario.fixedOpex],
    ["Операционный результат после OPEX", model.actualOperatingResult, baseline.operating, scenario.operating],
    ["CAPEX", null, baseline.capex, scenario.capex],
    ["Результат после CAPEX", null, baseline.cash, scenario.cash]
  ] as const;
  return <section className={`${report.panel} ${styles.section}`} aria-labelledby="forecast-scenario-title">
    <header className={report.sectionHeader}><div><h2 id="forecast-scenario-title">Сезонность и финансовый сценарий</h2><p>Дополнительный расчёт до конца месяца</p></div><button type="button" className={styles.primary} onClick={() => setDraft(assumptions)}><RotateCcw size={15} aria-hidden="true"/> Сбросить</button></header>
    <div className={styles.scenarioGrid}>
      <div className={styles.assumptions}>
        <DemandHistoryPanel history={model.demandHistory} applyTrend={update("trend")}/>
        <div className={`${styles.accentBox} ${shared.stack}`}>
          <div className={styles.historyTitle}><h3>Ваши допущения</h3><span className={styles.label}>Оставшиеся дни</span></div>
          <Slider label="Сезонное изменение спроса" min={-90} max={100} value={draft.seasonality ?? 0} change={update("seasonality")}/>
          <Slider label="Продолжение тренда заказов" min={-100} max={100} value={draft.trend ?? 0} change={update("trend")}/>
          <Numeric label="Дополнительные OPEX до конца месяца, ₽" value={draft.additionalOpex} change={update("additionalOpex")}/>
          <Numeric label="CAPEX до конца месяца, ₽" value={draft.capex} change={update("capex")}/>
          <p className={styles.historySummary}>Изменение спроса к прогнозу оставшихся продаж {formatPercent((scenario.multiplier - 1) * 100)}. Два коэффициента перемножаются. Фактические продажи и текущая структура чека учитываются отдельно.</p>
        </div>
      </div>
      <div className={styles.section} aria-live="polite">
        <dl className={styles.trendMetrics}>
          <div><dt className={styles.label}>Выручка к концу месяца</dt><dd>{rub(scenario.revenue)}</dd></div>
          <div><dt className={styles.label}>После CAPEX</dt><dd>{rub(scenario.cash)}</dd></div>
        </dl>
        {model.historyAvailable ? <>
          <p className={styles.historySummary}>Прогноз заказов {formatNumber(baseline.orders)} · Сценарий {formatNumber(scenario.orders)}.</p>
          <div className={styles.resultTable} tabIndex={0} role="region" aria-label="Финансовые показатели по факту, прогнозу и сценарию"><table>
            <thead><tr><th scope="col">Показатель</th><th scope="col">На сегодня<br/><small>Учёт и оценка</small></th><th scope="col">Месяц<br/><small>Прогноз</small></th><th scope="col">Месяц<br/><small>Сценарий</small></th></tr></thead>
            <tbody>{rows.map(([name, actual, base, value]) => <tr key={name}><td>{name}</td><td>{rub(actual)}</td><td>{rub(base)}</td><td>{rub(value)}</td></tr>)}</tbody>
          </table></div>
        </> : <p className={styles.historySummary}>Для прогноза за оставшиеся дни нужна история завершённых заказов.</p>}
        <div className={styles.subtleBox}><p className={styles.historySummary}>Выручка на сегодня взята из учёта. Себестоимость и текущие расходы могут содержать оценки. Базовый прогноз включает недельную повторяемость спроса. Результат сценария использует дополнительные коэффициенты только для ожидаемых оставшихся продаж. CAPEX задаются вручную, в базовом прогнозе они равны нулю.</p><p className={styles.historySummary}>Эта модель предназначена для оценки финансов. Цель месяца и потребность закупки рассчитываются в своих разделах.</p></div>
      </div>
    </div>
  </section>;
}
