"use client";

import { useState } from "react";
import { ArrowRight, RotateCcw } from "lucide-react";
import { formatNumber, formatPercent, formatRub } from "@/lib/format";
import type { ExposureReport } from "@/lib/analytics/exposure";
import type { FinancialInputs } from "@/lib/analytics/trade";
import { baseChange, reportCosts, simulateBusiness, type BusinessChange } from "@/lib/analytics/trade-math";
import { simulateIngredient, type PriceStrategy } from "@/lib/analytics/sensitivity";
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
};
const cents = (n: number) => Math.round(n * 100) / 100;

export function ScenarioLab({ data, exposure, initialId, mode, initialPrice }: Props) {
  const [tab, changeTab] = useState(mode);
  const initial = exposure.choices.find((row) => row.id === initialId) ?? exposure.choices[0];
  const [id, choose] = useState(initial?.id);
  const raw = exposure.choices.find((row) => row.id === id) ?? initial;
  const [next, price] = useState(initial ? cents(initial.price * 1.15) : 0);
  const [policy, apply] = useState<PriceStrategy>("same");
  const [extra, add] = useState(10);
  const calc = raw ? simulateIngredient(raw, next, policy, extra) : null;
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
      {tab === "raw" ? (
        raw && calc ? (
          <div className={s.board}>
            <section className={s.panel}>
              <h2>Что меняется в закупке</h2>
              <label className={s.field}>
                <span>Ингредиент</span>
                <select
                  aria-label="Ингредиент"
                  value={id}
                  onChange={(e) => {
                    const item = exposure.choices.find((row) => row.id === e.target.value)!;
                    choose(item.id);
                    price(cents(item.price * 1.15));
                  }}
                >
                  {exposure.choices.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className={s.line}>
                <span className={s.muted}>Сейчас</span>
                <strong>
                  {formatRub(raw.price, 2)}/{raw.unit}
                </strong>
              </div>
              <Numeric
                key={id}
                label={"Новая цена, ₽/" + raw.unit}
                value={next}
                change={price}
                max={1000000}
              />
              <div className={s.actions}>
                {[0, 10, 15, 25].map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={s.pill}
                    aria-pressed={cents(raw.price * (1 + n / 100)) === next}
                    onClick={() => price(cents(raw.price * (1 + n / 100)))}
                  >
                    {n ? "+" + n + "%" : "Как сейчас"}
                  </button>
                ))}
              </div>
              <h3>Что делать с ценами меню</h3>
              <div role="group" aria-label="Изменение цен блюд" className={s.actions}>
                {(
                  [
                    ["same", "Оставить"],
                    ["flat", calc.flat === null ? "Единая надбавка" : "Всем " + delta(calc.flat)],
                    ["recipe", "По техкартам"],
                    ["manual", "Своя надбавка"]
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={s.pill}
                    aria-pressed={policy === value}
                    onClick={() => apply(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {policy === "manual" && (
                <Numeric label="На каждое блюдо, ₽" value={extra} change={add} max={100000} />
              )}
              <p className={s.muted}>
                {policy === "recipe"
                  ? "Компенсируем подорожание по каждому блюду с округлением надбавки вверх до рубля."
                  : policy === "flat"
                    ? "Одна прибавка ко всем блюдам, чтобы покрыть общую разницу. При снижении закупочной цены надбавка равна нулю."
                    : "Порции и доли скидок сохраняются такими же, как в выбранном периоде."}
              </p>
            </section>
            <section className={s.panel}>
              <div className={s.intro}>
                <h2>{raw.name}</h2>
                <span className={s.muted}>
                  Расход по рецептам {formatNumber(raw.consumption, 3)} {raw.unit}
                </span>
              </div>
              <dl className={s.metricRow} aria-live="polite">
                <Stat
                  name="Изменение прибыли"
                  value={delta(calc.change, 2)}
                  signal={calc.change}
                  detail={"За " + formatNumber(data.days) + " дн."}
                />
                <Stat name="Затраты на сырьё" value={delta(calc.total, 2)} />
                <Stat name="Выручка после скидок" value={delta(calc.added, 2)} />
              </dl>
              <div className={s.scroll}>
                <table className={s.table}>
                  <thead>
                    <tr>
                      <th>Блюдо</th>
                      <th>
                        Затраты
                        <br />
                        на порцию
                      </th>
                      <th>Цена меню</th>
                      <th>
                        Изменение
                        <br />
                        прибыли
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {calc.lines.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <strong>{row.name}</strong>
                          <small>
                            {formatNumber(row.sold, 2)} порц. · {formatNumber(row.units, 3)} {raw.unit}
                          </small>
                        </td>
                        <td>{delta(row.unitCost, 2)}</td>
                        <td>
                          {row.extra === null ? (
                            "Нет выручки"
                          ) : (
                            <>
                              {formatRub(row.price, 2)}
                              {row.extra > 0 && (
                                <small>
                                  <ArrowRight size={13} className="inline" />{" "}
                                  {formatRub(row.price + row.extra, 2)}
                                </small>
                              )}
                            </>
                          )}
                        </td>
                        <td data-tone={tone(row.change)}>
                          <strong>{delta(row.change, 2)}</strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className={s.muted}>
                Валовая прибыль для проданных порций с этим ингредиентом. Варианты заказа учитываются по
                составу. Изменение считается от текущей закупки, без возвратов и комиссий. Доплата применяется
                к этим порциям.
              </p>
              {exposure.skipped > 0 && (
                <p className={s.warning}>
                  За пределами расчёта {formatNumber(exposure.skipped, 2)} из{" "}
                  {formatNumber(exposure.total, 2)} порций. Проверьте активность блюд, состав, сопоставления и
                  цены.
                </p>
              )}
            </section>
          </div>
        ) : (
          <p className={s.empty}>
            Нужны активные блюда с продажами, подтверждённым составом и ценами ингредиентов. Проверьте
            техкарты или выберите другой период.
          </p>
        )
      ) : (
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
            {t.costed === 0 && t.missing > 0 ? (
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
                        <th>База</th>
                        <th>Сценарий</th>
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
                          ["Валовая прибыль", t.gross + t.deliveryFees, model.gross],
                          ["Операционный результат", model.baseline.operating, model.operating],
                          ["После вложений", model.baseline.net, model.cash]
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
                  Себестоимость есть для {formatPercent(t.coverage)} оборота блюд. Модель сохраняет структуру
                  чека, доли каналов и цену доставки. Изменение спроса задаёте вы. Зарплата и постоянные
                  расходы пересчитаны на {data.days} дн.
                </p>
                <Coverage current missing={t.missing} estimate={0} />
              </>
            )}
          </section>
        </div>
      )}
    </>
  );
}
