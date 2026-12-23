import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { formatNumber, formatRub } from "@/lib/format";
import { getChannelLabel } from "@/lib/analytics/channels";
import { loadLosses } from "@/lib/analytics/losses";
import type { ReportContext } from "@/lib/analytics/workspace";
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
  const spent = (kind: string) =>
    priced.filter((row) => row.kind === kind).reduce((sum, row) => sum + row.value!, 0);
  const priceDelta = prices.rows.reduce((sum, row) => sum + row.effect, 0);
  const knownPauses = pauses?.filter((p) => p.potential !== null) ?? [];
  const diffs = consumption.filter((row) => row.excess > 0 || row.shortage > 0);
  return (
    <>
      <dl className={s.summary}>
        {stock && (
          <Stat
            name="Списания"
            value={stock.length && !priced.length ? "—" : formatRub(spent("write_off"))}
            detail="Без продаж и производства"
          />
        )}
        {stock && (
          <Stat
            name="Недостачи"
            value={stock.length && !priced.length ? "—" : formatRub(spent("correction"))}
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
            {stock.length > 0 ? (
              <div className={s.scroll}>
                <table className={s.table}>
                  <thead>
                    <tr>
                      <th>Сырьё и причина</th>
                      <th>Списано</th>
                      <th>Стоимость</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stock.map((row, index) => (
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
                    ))}
                  </tbody>
                </table>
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
                <table className={s.table}>
                  <thead>
                    <tr>
                      <th>Ингредиент</th>
                      <th>По карте</th>
                      <th>Списали</th>
                      <th>Сверх нормы</th>
                      <th>Недосписали</th>
                    </tr>
                  </thead>
                  <tbody>
                    {consumption.map((r, i) => (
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
                    ))}
                  </tbody>
                </table>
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
              <table className={s.table}>
                <thead>
                  <tr>
                    <th>Канал</th>
                    <th>Возвраты</th>
                    <th>Скидки</th>
                  </tr>
                </thead>
                <tbody>
                  {channels.map((c) => (
                    <tr key={c.channel}>
                      <td>
                        {getChannelLabel(c.channel)}
                        <small>{formatNumber(c.sales)} продаж</small>
                      </td>
                      <td>{formatRub(c.refunds, 2)}</td>
                      <td>{c.discountKnown ? formatRub(c.discounts, 2) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className={s.muted}>За этот период продаж нет.</p>
          )}
          {t.discountKnown < t.sales && (
            <p className={s.muted}>
              Данные о скидках есть для {formatNumber(t.discountKnown)} из {formatNumber(t.sales)} продаж.
            </p>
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
                <table className={s.table}>
                  <thead>
                    <tr>
                      <th>Блюдо</th>
                      <th>Возвраты</th>
                      <th>Скидки</th>
                    </tr>
                  </thead>
                  <tbody>
                    {receipt.dishes.map((r) => (
                      <tr key={r.name}>
                        <td>{r.name}</td>
                        <td>{formatRub(r.refunds, 2)}</td>
                        <td>{formatRub(r.discounts, 2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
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
            <table className={s.table}>
              <thead>
                <tr>
                  <th>Ингредиент</th>
                  <th>Расход</th>
                  <th>В начале</th>
                  <th>В конце</th>
                  <th>К затратам</th>
                </tr>
              </thead>
              <tbody>
                {prices.rows.map((row) => (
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
                ))}
              </tbody>
            </table>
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
              <table className={s.table}>
                <thead>
                  <tr>
                    <th>Блюдо</th>
                    <th>Скрыто с</th>
                    <th>Часов</th>
                    <th>Недель для сравнения</th>
                    <th>Оценка выручки</th>
                  </tr>
                </thead>
                <tbody>
                  {pauses.map((p, index) => (
                    <tr key={index}>
                      <td>{p.name}</td>
                      <td>{p.since}</td>
                      <td>{formatNumber(p.hours, 1)}</td>
                      <td>{p.samples}</td>
                      <td>{p.potential === null ? "—" : formatRub(p.potential, 2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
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
