import { TableSort, SortHeader, SortBody } from "@/components/admin/TableSort";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { formatNumber, formatRub } from "@/lib/format";
import { channelColors, getChannelLabel } from "@/lib/analytics/channels";
import { loadLosses } from "@/lib/analytics/losses";
import type { ReportContext } from "@/lib/analytics/workspace";
import { ReportBreakdown } from "./ReportBreakdown";
import { DeliveryCosts } from "./DeliveryCosts";
import { Stat, delta, tone } from "./ReportUI";
import s from "./Reports.module.css";

const qty = (amount: number, unit: string) =>
  formatNumber(amount, 2) + " " + (unit === "g" ? "г" : unit === "ml" ? "мл" : "шт.");
export async function LossReport(input: ReportContext) {
  const { financial, stock, prices, consumption, receipt, absent, pauses } = await loadLosses(input);
  const { channels, totals: t } = financial;
  const query = new URLSearchParams({ period: input.filters.period });
  if (input.filters.dateFrom && input.filters.dateTo) {
    query.set("from", input.filters.dateFrom);
    query.set("to", input.filters.dateTo);
  }
  if (input.filters.location) query.set("location", input.filters.location);
  const base = query.toString();
  const priced = stock?.filter((row) => row.value !== null) ?? [];
  const spent = (kind: string) => {
    const entries = priced.filter(row => row.kind === kind);
    if (!entries.length && stock?.some(row => row.kind === kind)) return "—";
    return formatRub(entries.reduce((sum, row) => sum + row.value!, 0));
  };
  const byReason = new Map<string, number>();
  for (const row of priced) {
    byReason.set(row.reason, (byReason.get(row.reason) ?? 0) + row.value!);
  }
  const priceDelta = prices.rows.reduce((sum, row) => sum + row.effect, 0);
  const knownPauses = pauses?.filter((p) => p.potential !== null) ?? [];
  const diffs = consumption.filter((row) => row.excess > 0 || row.shortage > 0);
  return (
    <>
      <dl className={s.summary}>
        {stock && (
          <Stat
            name="Списания"
            value={spent("write_off")}
            detail="Без продаж и производства"
          />
        )}
        {stock && (
          <Stat
            name="Недостачи"
            value={spent("correction")}
            detail="По инвентаризациям"
          />
        )}
        <Stat name="Возвраты" value={formatRub(t.refunds)} detail={formatNumber(t.returned) + " операций"} />
        <Stat
          name="Известные скидки"
          value={t.discountKnown ? formatRub(t.discounts) : "—"}
          detail={formatNumber(t.discounted) + " чеков со скидкой"}
        />
        <Stat
          name="Неявки"
          value={formatNumber(absent.count)}
          detail={formatNumber(absent.guests) + " гостей по броням"}
        />
      </dl>
      <p className={s.muted}>
        Возвраты и скидки уже учтены в выручке. Списания, изменение цен и возможную выручку от скрытых блюд
        считаем отдельно.
      </p>
      <div data-chart-pair="" className={s.split}>
        <section className={s.panel}>
          <h2>Возвраты по каналам</h2>
          <ReportBreakdown
            totalLabel="Возвращено"
            empty={channels.length ? "За период нет возвратов." : "За период нет операций."}
            parts={channels.map(row => ({
              label: getChannelLabel(row.channel),
              value: row.refunds,
              color: channelColors[row.channel]
            }))}
          />
        </section>
        <section className={s.panel}>
          <h2>Скидки по каналам</h2>
          <ReportBreakdown
            totalLabel="Известные скидки"
            empty={t.discountKnown ? "В чеках с разбивкой нет скидок." : "Нет продаж с данными о скидках."}
            parts={channels.map(row => ({
              label: getChannelLabel(row.channel),
              value: row.discountKnown ? row.discounts : null,
              color: channelColors[row.channel]
            }))}
          />
          {t.discountKnown < t.sales && (
            <p className={s.muted}>
              Данные о скидках есть для {formatNumber(t.discountKnown)} из {formatNumber(t.sales)} продаж.
            </p>
          )}
        </section>
      </div>
      {!stock && (
        <p className={s.note}>
          Склад и доступность блюд на сайте общие для всех точек. В отчёте по точке видны только связанные с
          ней операции.
        </p>
      )}
      <div className={s.split}>
        {stock && (
          <section className={s.panel}>
            <h2>Что списали со склада</h2>
            {stock.length > 0 && (
              <>
                <ReportBreakdown
                  totalLabel="По известным ценам"
                  empty={priced.length ? "Стоимость списаний равна нулю." : "Для списаний нет цен."}
                  parts={Array.from(byReason, ([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value)}
                />
                <p className={s.muted}>
                  Включены списания и недостачи.
                  {priced.length < stock.length && ` Строк без цены — ${formatNumber(stock.length - priced.length)}.`}
                </p>
              </>
            )}
            {stock.length > 0 ? (
              <div className={s.scroll}>
                <TableSort><table className={s.table}>
                  <thead>
                    <tr>
                      <SortHeader column="name">Сырьё и причина</SortHeader>
                      <SortHeader column="quantity" defaultDirection="desc">Списано</SortHeader>
                      <SortHeader column="value" defaultDirection="desc">Стоимость</SortHeader>
                    </tr>
                  </thead>
                  <SortBody rows={stock.map((row, index) => ({ key: index, values: { name: row.name, quantity: row.quantity, value: row.value }, content: (
                      <tr key={index}>
                        <td>
                          {row.name}
                          <small>{row.reason}</small>
                        </td>
                        <td>{qty(row.quantity, row.unit)}</td>
                        <td>
                          {row.value === null ? "—" : (row.estimated ? "≈ " : "") + formatRub(row.value, 2)}
                        </td>
                      </tr>
                    ) }))} />
                </table></TableSort>
              </div>
            ) : (
              <p className={s.muted}>За период нет списаний и отрицательных корректировок.</p>
            )}
            {stock.some((row) => row.estimated) && (
              <small>
                ≈ Оценка в текущих ценах при отсутствии истории. Строки без цены исключены из суммы.
              </small>
            )}
          </section>
        )}
        <section className={s.panel}>
          <div className={s.intro}>
            <h2>Расход по заказам</h2>
            <span className={s.meta}>{formatNumber(diffs.length)} с расхождением</span>
          </div>
          <p className={s.soft}>
            Сравниваем сохранённый состав заказов с движениями склада. Перерасход и недосписание считаем по
            каждому заказу отдельно.
          </p>
          {consumption.length ? (
            <details open={diffs.length > 0}>
              <summary>Сверка ингредиентов · {consumption.length}</summary>
              <div className={s.scroll}>
                <TableSort><table className={s.table}>
                  <thead>
                    <tr>
                      <SortHeader column="name">Ингредиент</SortHeader>
                      <SortHeader column="expected" defaultDirection="desc">По карте</SortHeader>
                      <SortHeader column="actual" defaultDirection="desc">Списали</SortHeader>
                      <SortHeader column="excess" defaultDirection="desc">Сверх нормы</SortHeader>
                      <SortHeader column="shortage" defaultDirection="desc">Недосписали</SortHeader>
                    </tr>
                  </thead>
                  <SortBody rows={consumption.map((r, i) => ({ key: i, values: { name: r.name, expected: r.expected, actual: r.actual, excess: r.excess, shortage: r.shortage }, content: (
                      <tr key={i}>
                        <td>
                          {r.name}
                          <small>{formatNumber(r.orders)} заказов</small>
                        </td>
                        <td>{qty(r.expected, r.unit)}</td>
                        <td>{qty(r.actual, r.unit)}</td>
                        <td data-tone={tone(-r.excess)}>{qty(r.excess, r.unit)}</td>
                        <td>{qty(r.shortage, r.unit)}</td>
                      </tr>
                    ) }))} />
                </table></TableSort>
              </div>
            </details>
          ) : (
            <small>Нет заказов, у которых есть и состав, и складские списания.</small>
          )}
          <small>
            Сверка охватывает только заказы с обеими записями. Автосписание само по себе не подтверждает
            фактический вес порции.
          </small>
        </section>
        <section className={s.panel}>
          <h2>Возвраты и скидки по каналам</h2>
          {channels.length ? (
            <div className={s.scroll}>
              <TableSort><table className={s.table}>
                <thead>
                  <tr>
                    <SortHeader column="channel">Канал</SortHeader>
                    <SortHeader column="refunds" defaultDirection="desc">Возвраты</SortHeader>
                    <SortHeader column="discounts" defaultDirection="desc">Скидки</SortHeader>
                  </tr>
                </thead>
                <SortBody rows={channels.map((c) => ({ key: c.channel, values: { channel: getChannelLabel(c.channel), refunds: c.refunds, discounts: c.discountKnown ? c.discounts : null }, content: (
                    <tr key={c.channel}>
                      <td>
                        {getChannelLabel(c.channel)}
                        <small>{formatNumber(c.sales)} продаж</small>
                      </td>
                      <td>{formatRub(c.refunds, 2)}</td>
                      <td>{c.discountKnown ? formatRub(c.discounts, 2) : "—"}</td>
                    </tr>
                  ) }))} />
              </table></TableSort>
            </div>
          ) : (
            <p className={s.muted}>За этот период продаж нет.</p>
          )}
          {!!receipt.causes.length && (
            <>
              <h3>Причины возврата</h3>
              <dl className={s.ledger}>
                {receipt.causes.map((row) => (
                  <div key={row.name}>
                    <dt>{row.name}</dt>
                    <dd>{formatRub(row.amount, 2)}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
          {!!receipt.dishes.length && (
            <details>
              <summary>По блюдам · {receipt.dishes.length}</summary>
              <div className={s.scroll}>
                <TableSort><table className={s.table}>
                  <thead>
                    <tr>
                      <SortHeader column="name">Блюдо</SortHeader>
                      <SortHeader column="refunds" defaultDirection="desc">Возвраты</SortHeader>
                      <SortHeader column="discounts" defaultDirection="desc">Скидки</SortHeader>
                    </tr>
                  </thead>
                  <SortBody rows={receipt.dishes.map((r) => ({ key: r.name, values: { name: r.name, refunds: r.refunds, discounts: r.discounts }, content: (
                      <tr key={r.name}>
                        <td>{r.name}</td>
                        <td>{formatRub(r.refunds, 2)}</td>
                        <td>{formatRub(r.discounts, 2)}</td>
                      </tr>
                    ) }))} />
                </table></TableSort>
              </div>
              <small>Только суммы, которые касса разнесла по позициям.</small>
            </details>
          )}
        </section>
        <div className={s.flow}>
          {t.deliveries > 0 || t.aggregator > 0 ? (
            <DeliveryCosts
              key={base}
              data={{
                deliveries: t.deliveries,
                deliveryFees: t.deliveryFees,
                aggregator: t.aggregator,
                feeAggregator: t.feeAggregator
              }}
            />
          ) : null}
          <section className={s.panel}>
            <div className={s.intro}>
              <h2>Гости не пришли</h2>
              <Link prefetch={false} className={s.link} href={"/admin/analytics/hall?" + base}>
                Отчёт по залу
                <ArrowUpRight size={15} />
              </Link>
            </div>
            <p className={s.soft}>
              Броней с неявкой — {formatNumber(absent.count)}. Время брони в сумме по всем гостям —{" "}
              {formatNumber(absent.hours, 1)} ч. За эти столы могли посадить других гостей.
            </p>
          </section>
        </div>
      </div>
      <section className={s.panel}>
        <div className={s.intro}>
          <div>
            <h2>Как изменились цены сырья</h2>
            <p>
              Сравниваем цены на начало и конец периода при одном и том же расходе. Нажмите на ингредиент,
              чтобы проверить сценарий.
            </p>
          </div>
          {prices.comparable > 0 && (
            <div>
              <strong data-tone={tone(-priceDelta)}>{delta(priceDelta, 2)}</strong>
              <small> к затратам</small>
            </div>
          )}
        </div>
        {prices.rows.length ? (
          <div className={s.scroll}>
            <TableSort><table className={s.table}>
              <thead>
                <tr>
                  <SortHeader column="name">Ингредиент</SortHeader>
                  <SortHeader column="consumption" defaultDirection="desc">Расход</SortHeader>
                  <SortHeader column="before" defaultDirection="desc">В начале</SortHeader>
                  <SortHeader column="after" defaultDirection="desc">В конце</SortHeader>
                  <SortHeader column="effect" defaultDirection="desc">К затратам</SortHeader>
                </tr>
              </thead>
              <SortBody rows={prices.rows.map((row) => ({ key: row.id, values: { name: row.name, consumption: row.consumption, before: row.before, after: row.after, effect: row.effect }, content: (
                  <tr key={row.id}>
                    <td>
                      <Link
                        prefetch={false}
                        className={s.link}
                        href={`/admin/analytics/scenarios?${base}&ingredient=${row.id}`}
                      >
                        {row.name}
                        <ArrowUpRight size={14} />
                      </Link>
                    </td>
                    <td>
                      {formatNumber(row.consumption, 2)} {row.unit}
                    </td>
                    <td>
                      {formatRub(row.before, 2)}/{row.unit}
                    </td>
                    <td>
                      {formatRub(row.after, 2)}/{row.unit}
                    </td>
                    <td data-tone={tone(-row.effect)}>{delta(row.effect, 2)}</td>
                  </tr>
                ) }))} />
            </table></TableSort>
          </div>
        ) : (
          <p className={s.muted}>
            {prices.comparable
              ? "Цены сопоставимых ингредиентов не изменились."
              : "Пока нет сопоставимых цен на обе даты."}
          </p>
        )}
        <small>
          Есть история для {prices.comparable} из {prices.total} ингредиентов в расчёте. Пропущено порций без
          полного состава или цены — {formatNumber(prices.skipped, 2)}. Оценка по проданным порциям без
          пересчёта возвратов.
        </small>
      </section>
      {pauses && (
        <section className={s.panel}>
          <div className={s.intro}>
            <div>
              <h2>Стоп-лист сайта</h2>
              <p>Сколько выручки могли принести скрытые блюда</p>
            </div>
            {!!knownPauses.length && (
              <strong>≈ {formatRub(knownPauses.reduce((sum, p) => sum + p.potential!, 0))}</strong>
            )}
          </div>
          {pauses.length ? (
            <div className={s.scroll}>
              <TableSort><table className={s.table}>
                <thead>
                  <tr>
                    <SortHeader column="name">Блюдо</SortHeader>
                    <SortHeader column="since" defaultDirection="desc">Скрыто с</SortHeader>
                    <SortHeader column="hours" defaultDirection="desc">Часов</SortHeader>
                    <SortHeader column="samples" defaultDirection="desc">Недель для сравнения</SortHeader>
                    <SortHeader column="potential" defaultDirection="desc">Оценка выручки</SortHeader>
                  </tr>
                </thead>
                <SortBody rows={pauses.map((p, index) => ({ key: index, values: { name: p.name, since: `${p.since.slice(6, 10)}-${p.since.slice(3, 5)}-${p.since.slice(0, 2)} ${p.since.slice(11)}`, hours: p.hours, samples: p.samples, potential: p.potential }, content: (
                    <tr key={index}>
                      <td>{p.name}</td>
                      <td>{p.since}</td>
                      <td>{formatNumber(p.hours, 1)}</td>
                      <td>{p.samples}</td>
                      <td>{p.potential === null ? "—" : formatRub(p.potential, 2)}</td>
                    </tr>
                  ) }))} />
              </table></TableSort>
            </div>
          ) : (
            <p className={s.muted}>
              За период нет записей. История начинается с первого отключения блюда после обновления.
            </p>
          )}
          <small>
            Сравниваем те же часы в предыдущие четыре недели, вычитаем состоявшиеся продажи. Нужно минимум две
            недели с заказами на сайте и доступным блюдом. Интервалы дольше недели не оцениваем. Блюдо могли
            снять с продажи намеренно.
          </small>
        </section>
      )}
    </>
  );
}
