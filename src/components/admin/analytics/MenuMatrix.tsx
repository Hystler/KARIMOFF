"use client";

import { TableSort, SortButton, useTableSorting } from "../TableSort";
import { sortTableRows } from "@/lib/table-sort";
import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronDown, Search } from "lucide-react";
import { formatNumber, formatPercent, formatRub } from "@/lib/format";
import { menuMatrix, segments, type MenuRow, type Segment } from "@/lib/analytics/menu-math";
import { tone } from "./ReportUI";
import s from "./Reports.module.css";
import m from "./MenuMatrix.module.css";

type Props = {
  rows: MenuRow[];
  bucket: string;
  query: string;
  current: boolean;
  ingredients: {
    id: string;
    name: string;
    unit: string;
    price: number;
    dishes: { id: string; units: number; sold: number }[];
  }[];
};
const rub = (x: number | null) => (x === null ? "—" : formatRub(x, 2));
const titles = {
  star: "Часто берут, высокая прибыль",
  volume: "Часто берут, низкая прибыль",
  hidden: "Редко берут, высокая прибыль",
  review: "Редко берут, низкая прибыль",
  unknown: "Недостаточно данных"
};
const keys = ["star", "volume", "hidden", "review"] as const;
const sorts = [
  ["name", "Название"],
  ["profit", "Вклад в прибыль"],
  ["sold", "Популярность"],
  ["unitProfit", "Прибыль с порции"],
  ["profitPerMinute", "Прибыль за минуту"]
] as const;

type Matrix = ReturnType<typeof menuMatrix>;

function tickStep(span: number) {
  if (span <= 0) return 1;
  const step = span / 4;
  const magnitude = 10 ** Math.floor(Math.log10(step));
  const factor = step / magnitude;
  return (factor > 2 && factor <= 2.5 ? 2.5 : Math.ceil(factor)) * magnitude;
}

function DishPlot({
  items,
  mean,
  cutoff,
  segment,
  onPick
}: Pick<Matrix, "items" | "mean" | "cutoff"> & {
  segment: Segment | "all";
  onPick: (row: MenuRow) => void;
}) {
  const [hovered, setHovered] = useState("");
  const dots = items.filter((d) => d.segment !== "unknown").sort((a, b) => a.sold - b.sold);
  const shown = dots.filter((d) => segment === "all" || segment === d.segment);
  const current = shown.find((row) => row.key === hovered);
  const maxX = Math.max(1, Math.ceil(tickStep(Math.max(cutoff, ...dots.map((row) => row.sold))))) * 4;
  const low = Math.min(0, mean, ...dots.map((row) => row.unitProfit!));
  const high = Math.max(0, mean, ...dots.map((row) => row.unitProfit!));
  const step = tickStep(high - low);
  const bottom = Math.floor(low / step) * step;
  const top = Math.max(Math.ceil(high / step) * step, bottom + step);
  const yTicks = Array.from({ length: 1 + Math.round((top - bottom) / step) }, (_, i) => bottom + i * step);
  const x = (value: number) => (value / maxX) * 100 + "%";
  const y = (value: number) => ((top - value) / (top - bottom)) * 100 + "%";
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  return (
    <div className={m.plotBlock}>
      <div className={m.axisLabel}>Прибыль с порции, ₽</div>
      <div
        className={m.plot}
        role="group"
        aria-label="Блюда по числу порций и прибыли. Стрелками выберите блюдо, Enter откроет подробности."
      >
        {yTicks.map((t) => (
          <div key={t} className={m.gridLine} style={{ top: y(t) }}>
            <span>{formatNumber(t, 2)}</span>
          </div>
        ))}
        {ticks.map((t) => (
          <div
            key={t}
            className={m.gridColumn}
            data-minor={t === 0.25 || t === 0.75}
            style={{ left: x(t * maxX) }}
          >
            <span>{formatNumber(t * maxX, 1)}</span>
          </div>
        ))}
        <div className={m.thresholdY} style={{ top: y(mean) }} />
        <div className={m.thresholdX} style={{ left: x(cutoff) }} />
        {dots.map((row) => {
          const disabled = segment !== "all" && row.segment !== segment;
          return (
            <button
              type="button"
              key={row.key}
              data-group={row.segment}
              disabled={disabled}
              tabIndex={row === (current ?? shown[0]) ? 0 : -1}
              className={m.point}
              aria-label={`${row.name}, ${formatNumber(row.sold)} порц., ${rub(row.unitProfit)} с порции`}
              style={{ left: x(row.sold), top: y(row.unitProfit!) }}
              onMouseEnter={() => setHovered(row.key)}
              onMouseLeave={() => setHovered("")}
              onFocus={() => setHovered(row.key)}
              onBlur={() => setHovered("")}
              onKeyDown={(event) => {
                const offset = ["ArrowRight", "ArrowUp"].includes(event.key)
                  ? 1
                  : ["ArrowLeft", "ArrowDown"].includes(event.key)
                    ? -1
                    : 0;
                if (!offset) return;
                event.preventDefault();
                const points =
                  event.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>("button:enabled");
                points[(shown.indexOf(row) + offset + shown.length) % shown.length]?.focus();
              }}
              onClick={() => onPick(row)}
            />
          );
        })}
      </div>
      <div className={m.xTitle}>Продано порций</div>
      <div className={m.plotText} aria-live="polite">
        {current ? (
          <>
            <strong>{current.name}</strong> · {formatNumber(current.sold)} порц. · {rub(current.unitProfit)} с
            порции
          </>
        ) : (
          "Каждая точка — блюдо. Нажмите на неё, чтобы открыть расчёт."
        )}
      </div>
    </div>
  );
}

export function MenuMatrix({ rows, bucket, query, current, ingredients }: Props) {
  const [category, setCategory] = useState("");
  const [segment, setSegment] = useState<Segment | "all">("all");
  const sorting = useTableSorting({ column: "profit", direction: "desc" });
  const [search, setSearch] = useState("");
  const { items, mean, cutoff, comparable } = menuMatrix(rows, category);
  const shown = sortTableRows(items.filter(row => segment === "all" || row.segment === segment)
    .map(row => ({ ...row, values: { name: row.name, profit: row.profit, sold: row.sold, unitProfit: row.unitProfit, profitPerMinute: row.profitPerMinute }, searchText: row.name })), sorting.sort, search);
  const unknown = items.filter((r) => r.segment === "unknown").length;
  return (
    <>
      <section className={s.panel}>
        <header className={s.intro}>
          <div>
            <h2>Популярность и прибыль с порции</h2>
            <p>Выберите группу, чтобы увидеть блюда и рекомендации.</p>
          </div>
          <label className={s.inlineSelect}>
            Категория
            <select
              aria-label="Категория"
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setSegment("all");
                setSearch("");
              }}
            >
              <option value="">Всё меню</option>
              {[...new Set(rows.map((row) => row.category))]
                .sort((a, b) => a.localeCompare(b, "ru"))
                .map((v) => (
                  <option key={v}>{v}</option>
                ))}
            </select>
          </label>
        </header>
        {comparable >= 2 && (
          <div className={m.visual}>
          <DishPlot items={items} mean={mean} cutoff={cutoff} segment={segment} onPick={row=>{
            setSearch("");
            requestAnimationFrame(()=>{
              const details=document.getElementById("dish-"+row.key) as HTMLDetailsElement|null;
              if(!details)return;
              details.open=true;
              details.querySelector("summary")?.focus({preventScroll:true});
              details.scrollIntoView({block:"start"});
            });
          }}/>
          <div className={m.matrix} role="group" aria-label="Группы меню">
            {keys.map((key) => {
              const group = items.filter((r) => r.segment === key);
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={segment === key}
                  data-group={key}
                  onClick={() => {
                    setSegment(segment === key ? "all" : key);
                    setSearch("");
                  }}
                >
                  <div>
                    <strong>{segments[key].name}</strong>
                    <b>{group.length}</b>
                  </div>
                  <span>{titles[key]}</span>
                  <small>
                    {group.length
                      ? group
                          .slice(0, 3)
                          .map((row) => row.name)
                          .join(" · ")
                      : "В группе нет блюд"}
                  </small>
                </button>
              );
            })}
          </div>
          </div>
        )}
        <div className={s.line}>
          <div className={s.actions}>
            <button
              type="button"
              className={s.pill}
              aria-pressed={segment === "all"}
              onClick={() => {
                setSegment("all");
                setSearch("");
              }}
            >
              Все блюда · {items.length}
            </button>
            {unknown > 0 && (
              <button
                type="button"
                className={s.pill}
                aria-pressed={segment === "unknown"}
                onClick={() => {setSearch("");setSegment("unknown");}}
              >
                Без оценки · {unknown}
              </button>
            )}
          </div>
          <span className={s.muted}>
            {comparable >= 2
              ? "Пунктиром отмечены пороги — " + formatNumber(cutoff, 1) + " порц. и " + rub(mean) + " с порции"
              : "Для сравнения нужны два блюда с известной себестоимостью."}
          </span>
        </div>
        <details>
          <summary>Как рассчитаны группы</summary>
          <p className={s.muted}>
            Сравниваем блюда внутри категории или всего меню. Граница популярности составляет 70% от среднего
            числа проданных порций на блюдо. Граница прибыльности — средняя валовая прибыль с проданной порции
            после скидок. Пороговые значения входят в верхнюю группу. Вклад учитывает возвраты, доля
            рассчитана от общей известной прибыли выбранной категории.
          </p>
          <p className={s.muted}>
            Время — медиана от начала приготовления до готовности позиции. Отдача за минуту доступна от трёх
            замеров. При параллельном приготовлении она не отражает полную загрузку станции.
          </p>
        </details>
      </section>
      {items.some((r) => r.estimated) && !current && (
        <p className={s.warning}>
          «Оценка» означает, что для части продаж нет точной цены ингредиентов на дату заказа.
        </p>
      )}
      <section className={s.panel}>
        <div className={s.intro}>
          <div>
            <h2>
              {segment === "all" ? "Блюда по вкладу" : segments[segment].name} · {shown.length}
            </h2>
            <p>
              {segment === "all"
                ? "Откройте блюдо, чтобы увидеть состав затрат и историю продаж."
                : segments[segment].advice}
            </p>
          </div>
          <div className={s.actions}>
            <label className={m.search}>
              <Search size={16} />
              <input
                aria-label="Найти блюдо"
                type="search"
                placeholder="Найти блюдо"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <select
              aria-label="Сортировка блюд"
              value={`${sorting.sort?.column}:${sorting.sort?.direction}`}
              onChange={(event) => {
                const [column, direction] = event.target.value.split(":");
                sorting.setSort({ column, direction: direction === "asc" ? "asc" : "desc" });
              }}
            >
              {sorts.flatMap(([key, label]) => [
                <option key={`${key}:asc`} value={`${key}:asc`}>{label} ↑</option>,
                <option key={`${key}:desc`} value={`${key}:desc`}>{label} ↓</option>
              ])}
            </select>
          </div>
        </div>
        {shown.length === 0 ? (
          <p className={s.empty}>Совпадений нет. Измените запрос или выберите другую группу.</p>
        ) : (
          <div>
            <TableSort controller={sorting}><div className={m.heading}>
              <span><SortButton column="name" pressed>Блюдо</SortButton></span>
              <span><SortButton column="sold" defaultDirection="desc" pressed>Порции</SortButton></span>
              <span><SortButton column="unitProfit" defaultDirection="desc" pressed>С порции</SortButton></span>
              <span><SortButton column="profitPerMinute" defaultDirection="desc" pressed>За минуту</SortButton></span>
              <span><SortButton column="profit" defaultDirection="desc" pressed>Вклад</SortButton></span>
              <span />
            </div></TableSort>
            {shown.map((row) => {
              const parts = ingredients
                .flatMap((i) => i.dishes.filter((d) => d.id === row.key).map((d) => ({ ...d, raw: i })))
                .sort((a, b) => b.units * b.raw.price - a.units * a.raw.price);
              const max = Math.max(1, ...row.trend.map((p) => p.sold));
              return (
                <details key={row.key} id={"dish-"+row.key} className={m.item}>
                  <summary>
                    <span>
                      <strong>{row.name}</strong>
                      <small>
                        {segments[row.segment].name}
                        {row.estimated ? " · Оценка" : ""}
                      </small>
                    </span>
                    <span>
                      {formatNumber(row.sold, 2)}
                      <small className={m.mobile}>порц.</small>
                    </span>
                    <span className={m.desktop}>{rub(row.unitProfit)}</span>
                    <span className={m.desktop}>{rub(row.profitPerMinute)}</span>
                    <span data-tone={tone(row.profit ?? 0)}>
                      {row.profit === null ? "—" : formatRub(row.profit)}
                      <small>{formatPercent(row.share)}</small>
                    </span>
                    <ChevronDown size={16} />
                  </summary>
                  <div className={m.body}>
                    <div className={s.intro}>
                      <p>{segments[row.segment].advice}</p>
                      <Link
                        className={s.link}
                        href={"/admin/analytics/sales?" + query + "&product=" + encodeURIComponent(row.key)}
                        prefetch={false}
                      >
                        Чеки с блюдом <ArrowUpRight size={15} />
                      </Link>
                    </div>
                    <dl className={s.metricRow}>
                      <StatItem label="Выручка" value={formatRub(row.revenue)} />
                      <StatItem label="Прибыль с порции" value={rub(row.unitProfit)} />
                      <StatItem
                        label="Готовят"
                        value={row.minutes !== null ? formatNumber(row.minutes, 1) + " мин" : "Нет замеров"}
                      />
                      <StatItem label="Прибыль за минуту" value={rub(row.profitPerMinute)} />
                    </dl>
                    <div className={s.split}>
                      <div className={s.flow}>
                        <h3>
                          По {bucket === "day" ? "дням" : bucket === "week" ? "неделям" : "месяцам"} с
                          продажами
                        </h3>
                        <div className={s.scroll}>
                          <table className={s.table}>
                            <thead>
                              <tr>
                                <th>Начало</th>
                                <th>Порции</th>
                                <th>Цена</th>
                                <th>Себест.</th>
                              </tr>
                            </thead>
                            <tbody>
                              {row.trend.map((p) => (
                                <tr key={p.date}>
                                  <td>{p.date.split("-").reverse().join(".")}</td>
                                  <td>
                                    {formatNumber(p.sold, 1)}
                                    <span className={s.meter}>
                                      <span style={{ width: (100 * p.sold) / max + "%" }} />
                                    </span>
                                  </td>
                                  <td>{rub(p.price)}</td>
                                  <td>{rub(p.cost)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        <p className={s.muted}>
                          Средняя цена после скидок и себестоимость одной порции.{" "}
                          {current
                            ? "Закупка по текущим ценам."
                            : "Цены за период с учётом отмеченных оценок."}
                        </p>
                      </div>
                      <div className={s.flow}>
                        <h3>Влияние ингредиентов</h3>
                        {parts.length ? (
                          <ul className={s.list}>
                            {parts.map(({ raw, units, sold }) => (
                              <li key={raw.id}>
                                <Link
                                  className={s.link}
                                  prefetch={false}
                                  href={"/admin/analytics/scenarios?" + query + "&ingredient=" + raw.id}
                                >
                                  {raw.name} <ArrowUpRight size={14} />
                                </Link>
                                <span>{formatRub((units * raw.price) / sold, 2)} / порц.</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className={s.muted}>Для этого состава нет расчёта по действующим ценам.</p>
                        )}
                        {parts.length > 0 && (
                          <p className={s.muted}>
                            Затраты по текущим ценам на порции с этим компонентом. Выберите ингредиент для
                            проверки новой цены.
                          </p>
                        )}
                        <h3>Часто берут вместе</h3>
                        {row.pairs.length ? (
                          <ul className={s.list}>
                            {row.pairs.map((pair, index) => (
                              <li key={index}>
                                <span>{pair.name}</span>
                                <strong>
                                  {pair.orders} из {row.orders}
                                </strong>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className={s.muted}>Пока нет повторяющихся пар минимум в двух чеках.</p>
                        )}
                      </div>
                    </div>
                  </div>
                </details>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}

function StatItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
