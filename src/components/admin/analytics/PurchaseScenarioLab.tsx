"use client";

import { SortBody, SortHeader, TableSort } from "@/components/admin/TableSort";
import { useState, useTransition } from "react";
import { ArrowRight, Pencil, Plus, Trash2 } from "lucide-react";
import { savePurchasePriceChange } from "@/app/admin/analytics/scenarios/actions";
import type { ExposureReport } from "@/lib/analytics/exposure";
import { simulatePurchaseChanges, type PriceStrategy } from "@/lib/analytics/sensitivity";
import type { PurchaseScenario, SavedPurchaseChange, PurchaseScenarioMutation } from "@/lib/analytics/scenario-storage";
import { formatNumber, formatPercent, formatRub } from "@/lib/format";
import { Numeric } from "./Numeric";
import { Stat, delta, tone } from "./ReportUI";
import s from "./Reports.module.css";
import styles from "./ScenarioDetails.module.css";

const cents = (n: number) => Math.round(n * 100) / 100;

export function PurchaseScenarioLab({ exposure, initialId, days, scenario, location }: {
  exposure: ExposureReport; initialId: string; days: number; scenario: PurchaseScenario; location: string | null;
}) {
  const [changes, setChanges] = useState(scenario.changes);
  const initial = exposure.choices.find((row) => row.id === initialId) ??
    exposure.choices.find((row) => changes.some((change) => change.id === row.id && change.unit === row.unit)) ?? exposure.choices[0];
  const [id, choose] = useState(initial?.id ?? "");
  const raw = exposure.choices.find((row) => row.id === id);
  const [next, price] = useState(() => {
    const saved = changes.find((change) => change.id === initial?.id && change.unit === initial.unit);
    return saved?.price ?? (initial ? cents(initial.price * (changes.length && !initialId ? 1 : 1.15)) : 0);
  });
  const [policy, apply] = useState<PriceStrategy>("same");
  const [extra, add] = useState(10);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const saved = changes.find((change) => change.id === raw?.id && change.unit === raw?.unit);
  const draft = raw && next !== (saved?.price ?? cents(raw.price));
  const preview = draft ? [...changes.filter((change) => change.id !== id), { id, price: next, unit: raw.unit }] : changes;
  const calc = simulatePurchaseChanges(exposure, preview, policy, extra);
  const unavailable = changes.filter((change) => !exposure.choices.some((row) => row.id === change.id && row.unit === change.unit));
  const affectedPortions = calc.lines.reduce((sum, row) => sum + row.sold, 0);
  const select = (ingredientId: string) => {
    const item = exposure.choices.find((row) => row.id === ingredientId);
    if (!item) return;
    choose(item.id);
    price(changes.find((change) => change.id === item.id && change.unit === item.unit)?.price ?? cents(item.price));
  };
  const mutate = (edit: PurchaseScenarioMutation, name: string) => {
    setMessage(""); setError("");
    const accept = (nextChanges: SavedPurchaseChange[]) => {
      setChanges(nextChanges);
      if (edit.price === null && raw?.id === edit.id) price(cents(raw.price));
      setMessage(edit.price === null ? `${name} — изменение удалено.` : `${name} — изменение ${scenario.canSave ? "сохранено" : "добавлено в расчёт"}.`);
    };
    if (!scenario.canSave) {
      accept(edit.price === null ? changes.filter((change) => change.id !== edit.id) :
        [...changes.filter((change) => change.id !== edit.id), { id: edit.id, price: edit.price, unit: edit.unit, name }].sort((a, b) => a.name.localeCompare(b.name, "ru")));
      return;
    }
    startTransition(async () => {
      try {
        const response = await savePurchasePriceChange(location, scenario.identityKey, edit);
        if (response.error !== null) setError(response.error);
        else accept(response.changes);
      } catch {
        setError("Не удалось сохранить изменение. Попробуйте ещё раз.");
      }
    });
  };
  return <div className={s.board}>
    <div className={s.flow}>
      <section className={s.panel}>
        <h2>Изменить закупочную цену</h2>
        {raw ? <fieldset disabled={pending} className={styles.editor}>
          <label className={s.field}><span>Ингредиент</span><select aria-label="Ингредиент" value={id} disabled={pending} onChange={(event) => select(event.target.value)}>
            {exposure.choices.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select></label>
          <div className={s.line}><span className={s.muted}>Текущая цена</span><strong>{formatRub(raw.price, 2)}/{raw.unit}</strong></div>
          <Numeric key={id} label={`Новая цена, ₽/${raw.unit}`} value={next} change={price} max={1000000}/>
          <div className={s.actions}>{[-15, -10, 0, 10, 15, 25].map((n) => <button key={n} type="button" className={s.pill} aria-pressed={cents(raw.price * (1 + n / 100)) === next} onClick={() => price(cents(raw.price * (1 + n / 100)))}>{n ? `${n > 0 ? "+" : ""}${n}%` : "Как сейчас"}</button>)}</div>
          <button type="button" className={styles.primary} disabled={pending || !draft || next > 1000000} onClick={() => mutate({ id: raw.id, unit: raw.unit, price: next }, raw.name)}><Plus size={16} aria-hidden="true"/>{pending ? "Сохраняем…" : saved ? "Обновить изменение" : "Добавить в сценарий"}</button>
          {draft && <p className={s.muted}>В итогах уже учтён черновик для «{raw.name}». Добавьте его в список, чтобы вернуться к расчёту позже.</p>}
        </fieldset> : <p className={s.empty}>Для расчёта нужны продажи с активными техкартами и ценами ингредиентов.</p>}
        {error && <p className={s.warning} role="alert">{error}</p>}
        {message && <p className={s.muted} role="status">{message}</p>}
      </section>
      <section className={s.panel}>
        <div className={s.intro}><h2>Изменения в сценарии</h2><span className={s.muted}>{changes.length} поз.</span></div>
        <p className={s.muted}>{scenario.canSave ? "Личный список для выбранной точки или группы точек. Сохраняется после обновления страницы." : scenario.storageAvailable ? "В этом режиме изменения списка действуют до обновления страницы." : "Хранилище пока недоступно. Временный список действует до обновления страницы."}</p>
        {changes.length ? <ul className={styles.savedList}>{changes.map((change) => {
          const item = exposure.choices.find((row) => row.id === change.id && row.unit === change.unit);
          return <li key={change.id}>
            <div className={styles.savedText}><strong>{change.name}</strong><span>{formatRub(change.price, 2)}/{change.unit}</span><small className={styles.soldLabel}>{item ? `${formatRub(item.price, 2)} → ${formatRub(change.price, 2)} · ${change.price > item.price ? "+" : ""}${formatPercent((change.price / item.price - 1) * 100)}` : "В выбранном периоде нет подходящих данных"}</small></div>
            {item && <button type="button" title={`Изменить ${change.name}`} aria-label={`Изменить ${change.name}`} className={styles.iconButton} disabled={pending} onClick={() => select(change.id)}><Pencil size={16} aria-hidden="true"/></button>}
            <button type="button" title={`Удалить ${change.name}`} aria-label={`Удалить ${change.name}`} className={styles.iconButton} disabled={pending} onClick={() => mutate({ id: change.id, unit: change.unit, price: null }, change.name)}><Trash2 size={16} aria-hidden="true"/></button>
          </li>;
        })}</ul> : <p className={s.empty}>Сохранённых изменений пока нет.</p>}
      </section>
      <section className={s.panel}>
        <h2>Цены меню</h2>
        <div role="group" aria-label="Изменение цен блюд" className={s.actions}>
          {([ ["same", "Оставить"], ["flat", calc.flat === null ? "Единая надбавка" : `Всем ${delta(calc.flat)}`], ["recipe", "По техкартам"], ["manual", "Своя надбавка"] ] as const).map(([value, label]) => <button key={value} type="button" className={s.pill} aria-pressed={policy === value} onClick={() => apply(value)}>{label}</button>)}
        </div>
        {policy === "manual" && <Numeric label="На каждое затронутое блюдо, ₽" value={extra} change={add} max={100000}/>}
        <p className={s.muted}>{policy === "recipe" ? "Компенсируем суммарное подорожание по блюду с округлением надбавки вверх до рубля." : policy === "flat" ? "Единая надбавка покрывает общую разницу закупки с учётом скидок." : "Проданные порции и доли скидок сохраняются такими же, как в выбранном периоде."} {policy === "flat" || policy === "recipe" ? "При суммарном снижении затрат надбавка равна нулю." : ""}</p>
      </section>
    </div>
    <section className={s.panel} aria-live="polite">
      <div className={s.intro}><h2>Общий эффект для заведения</h2><span className={s.muted}>{calc.activeCount} ингредиентов · {formatNumber(affectedPortions, 2)} порций</span></div>
      <dl className={s.metricRow}>
        <Stat name="Изменение валовой прибыли" value={delta(calc.change, 2)} signal={calc.change} detail={`За ${formatNumber(days)} дн.`}/>
        <Stat name="Изменение затрат на сырьё" value={delta(calc.total, 2)} signal={-calc.total}/>
        <Stat name="Дополнительная выручка" value={delta(calc.added, 2)}/>
      </dl>
      {calc.lines.length ? <TableSort searchLabel="Поиск по блюду или ингредиенту">
        <div className={s.scroll} tabIndex={0} role="region" aria-label="Влияние закупочных цен на блюда"><table className={s.table}>
        <thead><tr><SortHeader column="name">Блюдо</SortHeader><SortHeader column="cost" defaultDirection="desc">Затраты<br/>на порцию</SortHeader><SortHeader column="price" defaultDirection="desc">Цена меню</SortHeader><SortHeader column="profit" defaultDirection="desc">Прибыль<br/>за период</SortHeader></tr></thead>
        <SortBody emptyColSpan={4} rows={calc.lines.map((row) => {
          const composition = row.ingredients.map((id) => exposure.choices.find((item) => item.id === id)?.name).filter(Boolean).join(", ");
          return {
            key: row.id,
            values: { name: row.name, cost: row.unitCost, price: row.price, profit: row.change },
            searchText: `${row.name} ${composition}`,
            content: <tr>
              <td><strong>{row.name}</strong><small>{formatNumber(row.sold, 2)} порц. · {row.ingredients.length} изм.</small><small>{composition}</small></td>
              <td>{delta(row.unitCost, 2)}<small>Всего {delta(row.expense, 2)}</small></td>
              <td>{formatRub(row.price, 2)}{row.extra === null ? <small>Нет выручки</small> : row.extra > 0 && <small><ArrowRight size={13} className="inline" aria-hidden="true"/> {formatRub(row.price + row.extra, 2)}</small>}</td>
              <td data-tone={tone(row.change)}><strong>{delta(row.change, 2)}</strong></td>
        </tr>
          };
        })}/>
      </table></div></TableSort> : <p className={s.empty}>Выберите ингредиент и измените цену, чтобы увидеть эффект по блюдам.</p>}
      <p className={s.muted}>Учитываются текущие цены закупки, подтверждённый состав и фактически проданные порции. Для блюда с несколькими изменёнными ингредиентами затраты складываются, а надбавка и выручка применяются к затронутой порции один раз. Результат приведён до комиссий, возвратов и операционных расходов.</p>
      {unavailable.length > 0 && <p className={s.warning}>Без данных в выбранном периоде {unavailable.length} поз. из списка. Эти изменения сохранены для других периодов.</p>}
      {exposure.skipped > 0 && <p className={s.warning}>За пределами расчёта {formatNumber(exposure.skipped, 2)} из {formatNumber(exposure.total, 2)} порций. Проверьте состав и цены ингредиентов.</p>}
    </section>
  </div>;
}
