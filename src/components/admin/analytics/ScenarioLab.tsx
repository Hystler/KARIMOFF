"use client";

import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { formatNumber, formatPercent, formatRub } from "@/lib/format";
import type { ExposureReport } from "@/lib/analytics/exposure";
import type { FinancialInputs } from "@/lib/analytics/trade";
import { baseChange, reportCosts, simulateBusiness, type BusinessChange } from "@/lib/analytics/trade-math";
import type { PurchaseScenario } from "@/lib/analytics/scenario-storage";
import type { DemandHistory } from "@/lib/analytics/demand-history";
import { PurchaseScenarioLab } from "./PurchaseScenarioLab";
import { DemandHistoryPanel } from "./DemandHistoryPanel";
import styles from "./ScenarioDetails.module.css";
import { Numeric, Slider } from "./Numeric";
import { Coverage, Stat, delta, tone } from "./ReportUI";
import { CostEditor } from "./ProfitSheet";
import s from "./Reports.module.css";

type Props = {
  data: FinancialInputs;
  exposure: ExposureReport;
  initialId: string;
  mode: "raw" | "business";
  initialPrice: number;
  scenario: PurchaseScenario;
  location: string | null;
  history: DemandHistory | null;
};

export function ScenarioLab({ data, exposure, initialId, mode, initialPrice, scenario, location, history }: Props) {
  const [tab, changeTab] = useState(mode);
  const [costs, setCosts] = useState(() => reportCosts(data.expenses));
  const [p, set] = useState<BusinessChange>(() => ({
    ...baseChange,
    price: initialPrice,
    secondFixed: Math.round(
      ((costs.rent + costs.payroll + costs.marketing + costs.utilities + costs.other) * 30.4375) / data.days
    )
  }));
  const patch = (key: keyof BusinessChange) => (value: number) => set((prev) => ({ ...prev, [key]: value }));
  const t = data.totals;
  const model = simulateBusiness(t, costs, p, data.days);
  const restore = () =>
    set({ ...baseChange, secondFixed: Math.round((model.baseline.fixedOpex * 30.4375) / data.days) });
  return (
    <>
      <div className={s.line}>
        <div role="group" aria-label="Тип сценария" className={s.actions}>
          <button
            type="button"
            className={s.pill}
            aria-pressed={tab === "raw"}
            onClick={() => changeTab("raw")}
          >
            Закупка и цены блюд
          </button>
          <button
            type="button"
            className={s.pill}
            aria-pressed={tab === "business"}
            onClick={() => changeTab("business")}
          >
            Экономика заведения
          </button>
        </div>
        <span className={s.muted}>Только расчёт. Цены, склад и продажи не изменятся.</span>
      </div>
      <div hidden={tab !== "raw"}>
        <PurchaseScenarioLab exposure={exposure} initialId={initialId} days={data.days} scenario={scenario} location={location}/>
      </div>
      <div hidden={tab !== "business"}>
        <div className={s.split}>
          <div className={s.flow}>
            <section className={s.panel}>
              <div className={s.intro}>
                <h2>Сценарий работы</h2>
                <button type="button" onClick={restore} className={s.pill}>
                  <RotateCcw size={15} />
                  Сбросить
                </button>
              </div>
              <Slider label="Цены в меню" min={-30} max={60} value={p.price} change={patch("price")} />
              <Slider
                label="Количество заказов"
                min={-90}
                max={100}
                value={p.traffic}
                change={patch("traffic")}
              />
              <div className={styles.accentBox}>
                <div className={s.intro}><h3>Сезонность и тренд</h3><span className={styles.label}>Ваши допущения</span></div>
                <Slider label="Сезонное изменение спроса" min={-90} max={100} value={p.seasonality ?? 0} change={patch("seasonality")} />
                <Slider label="Продолжение тренда заказов" min={-100} max={100} value={p.trend ?? 0} change={patch("trend")} />
                <p className={s.muted}>Коэффициенты перемножаются с изменением количества заказов. Вместе они дают {formatPercent((model.demandFactor - 1) * 100)} к объёму базовых продаж с учётом новой точки.</p>
              </div>
              <DemandHistoryPanel history={history} applyTrend={patch("trend")}/>
              <Slider label="Стоимость продуктов" min={-25} max={80} value={p.raw} change={patch("raw")} />
              <Slider
                label="Дополнительная скидка"
                min={0}
                max={70}
                value={p.promotion}
                change={patch("promotion")}
              />
              <Numeric
                label="Расходы на нового сотрудника, ₽/мес."
                value={p.salary}
                change={patch("salary")}
              />
              <Numeric label="Дополнительные OPEX за период, ₽" value={p.additionalOpex ?? 0} change={patch("additionalOpex")} />
              <Numeric label="Дополнительные CAPEX за период, ₽" value={p.additionalCapex ?? 0} change={patch("additionalCapex")} />
              <label className={s.actions}>
                <input
                  type="checkbox"
                  checked={p.second}
                  onChange={(e) => set({ ...p, second: e.target.checked })}
                />
                Открыть ещё одну точку
              </label>
              {p.second && (
                <>
                  <Slider
                    label="Объём новой точки к базовым продажам"
                    min={0}
                    max={150}
                    value={p.ramp}
                    change={patch("ramp")}
                  />
                  <div className={s.fields}>
                    <Numeric
                      label="Доп. расходы точки, ₽/мес."
                      value={p.secondFixed}
                      change={patch("secondFixed")}
                    />
                    <Numeric label="Вложения в открытие, ₽" value={p.opening} change={patch("opening")} />
                  </div>
                </>
              )}
            </section>
            <CostEditor costs={costs} set={setCosts} reset={() => setCosts(reportCosts(data.expenses))} />
          </div>
          <section className={s.panel} aria-live="polite">
            <h2>Результат за тот же период</h2>
            {t.sales === 0 ? <p className={s.empty}>Для моделирования нужны продажи. Выберите другой период.</p> : t.costed === 0 && t.missing > 0 ? (
              <p className={s.warning}>
                Нет подтверждённых цен для расчёта прибыли. Проверьте составы блюд и цены ингредиентов.
              </p>
            ) : (
              <>
                <dl className={s.pair}>
                  <Stat name="Изменение результата" value={delta(model.change)} signal={model.change} />
                  <Stat
                    name="Чтобы сохранить прибыль"
                    value={
                      model.toMaintain === null ? "Недостижимо" : formatNumber(model.toMaintain) + " зак."
                    }
                    detail={
                      model.toMaintain !== null
                        ? "К базе " + formatNumber(t.sales) + " зак."
                        : "Вклад заказа неположительный"
                    }
                  />
                </dl>
                <div className={s.scroll}>
                  <table className={s.table}>
                    <thead>
                      <tr>
                        <th>Показатель</th>
                        <th>База<br/><small>Учёт и вводные</small></th>
                        <th>Сценарий<br/><small>Допущения</small></th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>Заказы</td>
                        <td>{formatNumber(t.sales)}</td>
                        <td>{formatNumber(model.orders)}</td>
                      </tr>
                      {(
                        [
                          ["Выручка в расчёте", t.covered + t.deliveryFees, model.known],
                          ["Сырьё", t.cost, model.cost],
                          ["Валовая прибыль до расходов", t.gross + t.deliveryFees, model.gross],
                          ["После переменных OPEX", model.baseline.contribution, model.contribution],
                          ["Постоянные OPEX", model.baseline.fixedOpex, model.fixedOpex],
                          ["Операционный результат после OPEX", model.baseline.operating, model.operating],
                          ["Капитальные вложения (CAPEX)", costs.capex, model.capex],
                          ["Результат после CAPEX", model.baseline.net, model.cash]
                        ] as const
                      ).map(([name, before, after]) => (
                        <tr key={name}>
                          <td>{name}</td>
                          <td>{formatRub(before)}</td>
                          <td>
                            <strong>{formatRub(after)}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <dl className={s.ledger}>
                  <div>
                    <dt>Заказов до безубыточности</dt>
                    <dd>{formatNumber(model.requiredOrders)}</dd>
                  </div>
                  {p.salary > 0 && (
                    <div>
                      <dt>Заказов на покрытие новой зарплаты</dt>
                      <dd>{formatNumber(model.staffOrders)}</dd>
                    </div>
                  )}
                  {model.secondContribution !== null && (
                    <div>
                      <dt>Вклад новой точки до вложений</dt>
                      <dd data-tone={tone(model.secondContribution)}>
                        {formatRub(model.secondContribution)}
                      </dd>
                    </div>
                  )}
                </dl>
                {!data.expenses && (
                  <p className={s.warning}>
                    Для отдельной точки или без настроек базовые расходы равны нулю. Задайте расходы и
                    комиссии вручную.
                  </p>
                )}
                <p className={s.muted}>
                  Базовая выручка и заказы взяты из учёта за выбранный период, себестоимость по текущим техкартам. Расходы из настроек и ваши корректировки относятся к оценке. Себестоимость есть для {formatPercent(t.coverage)} оборота блюд. Модель сохраняет структуру
                  чека, доли каналов и цену доставки. Изменение спроса задаёте вы. Зарплата и постоянные
                  расходы пересчитаны на {data.days} дн.
                </p>
                <Coverage current missing={t.missing} estimate={0} />
              </>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
