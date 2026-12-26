"use client";
import { TableSort, SortHeader, SortBody } from "../TableSort";
import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { formatNumber, formatPercent, formatRub } from "@/lib/format";
import type { FinancialInputs } from "@/lib/analytics/trade";
import { incomeStatement, reportCosts, type Costs } from "@/lib/analytics/trade-math";
import { channelColors, getChannelLabel } from "@/lib/analytics/channels";
import { ReportBreakdown } from "./ReportBreakdown";
import { Numeric } from "./Numeric";
import { Amount, Coverage, Stat, tone } from "./ReportUI";
import s from "./Reports.module.css";

const costFields: [keyof Costs, string][] = [
  ["rent", "Аренда, ₽"],
  ["payroll", "Зарплаты, ₽"],
  ["utilities", "Коммунальные, ₽"],
  ["marketing", "Маркетинг, ₽"],
  ["other", "Прочие расходы, ₽"],
  ["capex", "Капвложения, ₽"],
  ["acquiringPosPercent", "Эквайринг кассы, %"],
  ["acquiringWebPercent", "Эквайринг сайта, %"],
  ["taxPercent", "Налоги, %"],
  ["royaltyPercent", "Роялти, %"],
  ["miscPercent", "Прочие комиссии, %"],
  ["aggregatorPercent", "Агрегаторы, %"],
  ["courier", "Курьер за доставку, ₽"],
  ["packaging", "Упаковка за доставку, ₽"]
];

export function CostEditor({
  costs,
  set,
  reset
}: {
  costs: Costs;
  set: (next: Costs) => void;
  reset: () => void;
}) {
  return (
    <details className={s.box}>
      <summary>Расходы и комиссии за период</summary>
      <div className={s.flow}>
        <p className={s.muted}>
          Меняйте суммы для расчёта. Подставляйте расходы на курьера и упаковку, если они ещё не вошли в
          другие статьи. Значения не меняют настройки заведения.
        </p>
        <div className={s.fields}>
          {costFields.map(([key, label]) => (
            <Numeric
              key={key}
              label={label}
              value={costs[key]}
              change={(v) => set({ ...costs, [key]: v })}
              max={key.endsWith("Percent") ? 100 : undefined}
            />
          ))}
        </div>
        <div className={s.actions}>
          <button type="button" className={s.pill} onClick={reset}>
            <RotateCcw size={15} />
            Вернуть исходные
          </button>
        </div>
      </div>
    </details>
  );
}

export function ProfitSheet({ data, current }: { data: FinancialInputs; current: boolean }) {
  const [c, set] = useState(() => reportCosts(data.expenses));
  const t = data.totals;
  const f = incomeStatement(t, c);
  const result = t.costed > 0 || t.missing === 0;
  const recognized = t.covered + t.deliveryFees;
  const residual = t.revenue - t.itemRevenue - t.deliveryFees;
  const channels = data.channels.map((row) => {
    const known = row.covered + row.deliveryFees;
    const fee = row.channel === "web" ? c.acquiringWebPercent
      : row.channel === "pos_evotor" ? c.acquiringPosPercent
      : row.channel === "aggregator" ? c.aggregatorPercent : 0;
    const sum = known * (1 - (fee + c.taxPercent + c.royaltyPercent + c.miscPercent) / 100)
      - row.cost - row.deliveries * (c.courier + c.packaging);
    return { row, known, sum, hasCost: row.missing === 0 || row.costed > 0 };
  });
  return (
    <>
      <dl className={s.summary} aria-live="polite">
        <Stat name="Выручка" value={formatRub(t.revenue)} detail={formatNumber(t.sales) + " продаж"} />
        <Stat
          name="Валовая прибыль блюд"
          value={result ? formatRub(t.gross) : "—"}
          detail={formatPercent(t.coverage) + " оборота с себестоимостью"}
        />
        <Stat
          name="Операционный результат"
          value={result ? formatRub(f.operating) : "—"}
          signal={result ? f.operating : 0}
          detail={
            result && recognized > 0
              ? "Рентабельность " + formatPercent((100 * f.operating) / recognized)
              : "Недостаточно данных"
          }
        />
        <Stat
          name="Порог безубыточности"
          value={result && f.breakEven !== null && f.fixedOpex > 0 ? formatRub(f.breakEven) : "—"}
          detail={
            f.fixedOpex <= 0
              ? "Введите постоянные расходы"
              : result && f.breakEven !== null
                ? "Выручка за период"
                : "Не хватает положительного вклада"
          }
        />
      </dl>
      {!data.expenses && (
        <p className={s.warning}>
          {data.shared ? "Настройки экономики недоступны." : "Расходы сети не распределены между точками."}{" "}
          Укажите свои суммы и ставки ниже. По умолчанию они равны нулю.
        </p>
      )}
      {result && (
        <div data-chart-pair="" className={s.split}>
          <section className={s.panel}>
            <h2>Вклад каналов до постоянных расходов</h2>
            <ReportBreakdown
              totalLabel="Общий вклад"
              empty="Вклад каналов за период равен нулю."
              parts={channels.map(({ row, sum, hasCost }) => ({
                label: getChannelLabel(row.channel),
                value: hasCost ? sum : null,
                color: channelColors[row.channel]
              }))}
            />
            <p className={s.muted}>
              {t.missing ? "В расчёт вошли только блюда с известной себестоимостью и оплаченная доставка. " : ""}
              Операционный результат после постоянных расходов — {formatRub(f.operating, 2)}.
            </p>
          </section>
          <section className={s.panel}>
            <h2>Расходы и прибыль</h2>
            <ReportBreakdown
              totalLabel="Выручка в расчёте"
              empty="За период нет сумм для разбивки."
              parts={[
                { label: "Себестоимость", value: t.cost },
                { label: "Комиссии и налоги", value: f.commissions, color: "var(--channel-mobile)" },
                { label: "Курьеры и упаковка", value: f.courier + f.packaging, color: "#c05e99" },
                { label: "Постоянные расходы", value: f.fixedOpex, color: "var(--channel-web)" },
                { label: f.operating < 0 ? "Убыток" : "Прибыль", value: f.operating, color: "var(--channel-aggregator)" }
              ]}
            />
            <p className={s.muted}>До капитальных вложений. В расчёте {formatRub(recognized, 2)} из {formatRub(t.revenue, 2)} выручки по чекам.</p>
          </section>
        </div>
      )}
      <div className={s.split}>
        <section className={s.panel}>
          <h2>От продаж до результата</h2>
          <dl className={s.ledger}>
            <Amount name="Продажи после скидок, до возвратов" value={t.revenue + t.refunds} />
            <Amount name="Возвраты" value={-t.refunds} />
            <Amount name="Выручка по чекам" value={t.revenue} total />
            {Math.abs(residual) > 0.005 && (
              <Amount name="Исключено без разбивки по строкам" value={-residual} />
            )}
            {t.missing > 0 && <Amount name="Исключено без себестоимости" value={t.covered - t.itemRevenue} />}
            {result && (
              <>
                <Amount name="Себестоимость блюд" value={-t.cost} />
                <Amount name="Валовая прибыль с доставкой" total value={t.gross + t.deliveryFees} />
                <Amount name="Курьеры и упаковка" value={-f.courier - f.packaging} />
                <Amount
                  name="Эквайринг и агрегаторы"
                  value={-f.posAcquiring - f.webAcquiring - f.aggregatorFee}
                />
                <Amount name="Налоги, роялти и прочие комиссии" value={-f.tax - f.royalty - f.misc} />
                <Amount name="Постоянные расходы" value={-f.fixedOpex} />
                <Amount name="Операционный результат" total signal value={f.operating} />
                <Amount name="Капитальные вложения" value={-c.capex} />
                <Amount name="После вложений" total signal value={f.net} />
              </>
            )}
          </dl>
          {!result && (
            <p className={s.warning}>
              Прибыль рассчитать пока нельзя. Проверьте состав блюд и цены ингредиентов.
            </p>
          )}
          <p className={s.muted}>
            Скидки {t.discountKnown ? formatRub(t.discounts, 2) : "без разбивки"} и оплаченная доставка{" "}
            {formatRub(t.deliveryFees, 2)} уже учтены в выручке. Повторно их не вычитаем.
          </p>
        </section>
        <div className={s.flow}>
          <section className={s.panel}>
            <h2>Какие каналы приносят деньги</h2>
            <div className={s.scroll}>
              <TableSort><table className={s.table}>
                <thead>
                  <tr>
                    <SortHeader column="channel">Канал</SortHeader>
                    <SortHeader column="revenue" defaultDirection="desc">Выручка</SortHeader>
                    <SortHeader column="contribution" defaultDirection="desc">Вклад</SortHeader>
                    <SortHeader column="share" defaultDirection="desc">
                      Доля вклада
                      <br />в выручке
                    </SortHeader>
                  </tr>
                </thead>
                <SortBody rows={channels.map(({ row, known, sum, hasCost }) => {
                    return { key: row.channel, values: { channel: getChannelLabel(row.channel), revenue: row.revenue, contribution: hasCost ? sum : null, share: hasCost && known > 0 ? 100 * sum / known : null }, content: (
                      <tr>
                        <td>
                          {getChannelLabel(row.channel)}
                          <small>{formatNumber(row.sales)} продаж</small>
                        </td>
                        <td>{formatRub(row.revenue)}</td>
                        <td data-tone={hasCost ? tone(sum) : undefined}>{hasCost ? formatRub(sum) : "—"}</td>
                        <td>{hasCost && known > 0 ? formatPercent((100 * sum) / known) : "—"}</td>
                      </tr>
                    ) };
                  })} />
              </table></TableSort>
            </div>
            <p className={s.muted}>
              Вклад — выручка с известной себестоимостью плюс доставка, за вычетом сырья, комиссий, налогов и
              прямых расходов на доставку. Аренда и зарплаты общие для всех каналов.
            </p>
          </section>
          <CostEditor costs={c} set={set} reset={() => set(reportCosts(data.expenses))} />
          {data.expenses && (
            <p className={s.muted}>
              Постоянные расходы из «Экономики» распределены на {data.days} дн. по средней длине месяца.
              Эквайринг — оценка от оборота кассы и сайта. Ставки агрегаторов, роялти и стоимость доставки
              задаются отдельно.
            </p>
          )}
          <Coverage current={current} missing={t.missing} estimate={t.estimated} />
        </div>
      </div>
    </>
  );
}
