"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ChevronLeft, ChevronRight, Link2, LoaderCircle, Search, X } from "lucide-react";
import { changeHallReceipt, loadHallReceiptChoices } from "@/app/admin/analytics/hall/actions";
import type { HallVisitReceipts, HallVisitRow } from "@/lib/analytics/hall-model";
import { TableSort, SortHeader, useTableSorting } from "../TableSort";
import { sortTableRows } from "@/lib/table-sort";
import { formatNumber, formatRub } from "@/lib/format";
import styles from "./HallReport.module.css";

const PAGE_SIZE = 8;
function dayLabel(day: string) {
  return new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
}
function paymentLabel(paidAt: string, timezone: string) {
  return new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: timezone }).format(new Date(paidAt));
}

export function HallReceiptPanel({ rows, readOnly }: { rows: HallVisitRow[]; readOnly: boolean }) {
  const sorting = useTableSorting({ column: "date", direction: "desc" });
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [choices, setChoices] = useState<HallVisitReceipts | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [mutating, setMutating] = useState(false);
  const request = useRef(0);
  const mutationLock = useRef(false);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const selected = rows.find(row => row.id === selectedId);
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("ru-RU");
    return needle ? rows.filter(row => `${row.day} ${dayLabel(row.day)} ${row.time} ${row.locationName} ${row.roomName} стол ${row.tables}`
      .toLocaleLowerCase("ru-RU").includes(needle)) : rows;
  }, [query, rows]);
  const sorted = useMemo(() => sortTableRows(filtered.map(row => ({ row, values: { date: row.seatedAt, table: `${row.roomName} ${row.tables} ${row.locationName}`, guests: row.guests, linked: row.linked } })), sorting.sort), [filtered, sorting.sort]);
  const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const visible = sorted.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE).map(item => item.row);

  useEffect(() => {
    if (selectedId) detailHeading.current?.focus();
  }, [selectedId]);

  function closeDetails(returnFocus = false) {
    request.current += 1;
    if (returnFocus && selectedId) document.getElementById(`hall-receipt-${selectedId}`)?.focus();
    setSelectedId(null);
    setSearch("");
    setAppliedSearch("");
    setChoices(null);
    setError("");
    setNotice("");
    setLoading(false);
  }

  async function load(visitId: string, receiptNumber: string) {
    const sequence = ++request.current;
    setLoading(true);
    setError("");
    setNotice("");
    setAppliedSearch(receiptNumber);
    try {
      const result = await loadHallReceiptChoices(visitId, receiptNumber);
      if (sequence !== request.current) return;
      if (result.ok) setChoices(result.data);
      else { setChoices(null); setError(result.message); }
    } catch {
      if (sequence === request.current) { setChoices(null); setError("Список чеков недоступен. Повторите загрузку."); }
    } finally {
      if (sequence === request.current) setLoading(false);
    }
  }

  function select(row: HallVisitRow) {
    if (mutationLock.current) return;
    if (row.id === selectedId) { closeDetails(true); return; }
    setSelectedId(row.id);
    setSearch("");
    setChoices(null);
    void load(row.id, "");
  }

  function submitReceiptSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selectedId && !mutationLock.current) void load(selectedId, search);
  }

  async function change(saleId: string, attach: boolean) {
    if (!selectedId || loading || mutationLock.current || readOnly) return;
    mutationLock.current = true;
    setMutating(true);
    setError("");
    setNotice("");
    try {
      const result = await changeHallReceipt(selectedId, saleId, attach, appliedSearch);
      if (result.ok) {
        setChoices(result.data);
        setNotice(attach ? "Чек привязан к визиту. Показатели выручки обновлены." : "Связь удалена. Показатели выручки обновлены.");
      } else setError(result.message);
    } catch {
      setError("Не удалось сохранить изменение. Обновите список чеков и повторите попытку.");
    } finally {
      mutationLock.current = false;
      setMutating(false);
    }
  }

  const linked = choices?.receipts.filter(receipt => receipt.linked) ?? [];
  const available = choices?.receipts.filter(receipt => !receipt.linked) ?? [];

  return (
    <section id="hall-receipts" className={styles.panel}>
      <header className={styles.panelHeading}>
        <div><h2>Чеки посетителей зала</h2><p>Выберите состоявшийся визит и сопоставьте с одним или несколькими оплаченными чеками.</p></div>
        <span className={styles.counter}>{formatNumber(rows.length)} визитов</span>
      </header>
      {readOnly && <p className={styles.status}>Изменение связей недоступно в текущем режиме.</p>}
      {rows.length ? <>
        <label className={styles.search}><Search size={17} aria-hidden="true" /><input aria-label="Поиск визита" placeholder="Дата, точка, зал или стол" value={query} disabled={mutating}
          onChange={event => { setQuery(event.target.value); setPage(0); closeDetails(); }} /></label>
        <div className={selected && !readOnly ? styles.receiptSplit : styles.receiptSingle}>
          <div className={styles.receiptList}>
            <div className={styles.scroll}>
              <TableSort controller={{ ...sorting, setSort: value => { closeDetails(); setPage(0); sorting.setSort(value); } }}><table className={styles.table}>
                <thead><tr><SortHeader column="date" disabled={mutating} defaultDirection="desc">Посадка</SortHeader><SortHeader column="table" disabled={mutating}>Зал и столы</SortHeader><SortHeader column="guests" disabled={mutating} defaultDirection="desc">Гостей</SortHeader><SortHeader column="linked" disabled={mutating} defaultDirection="desc">Чеки</SortHeader>{!readOnly && <th scope="col"><span className={styles.visuallyHidden}>Действие</span></th>}</tr></thead>
                <tbody>{visible.map(row => (
                  <tr key={row.id} data-selected={selectedId === row.id || undefined}>
                    <td><strong>{dayLabel(row.day)} · {row.time}</strong><small>{row.finished ? "Завершён" : "Посадка"}</small></td>
                    <td><strong>{row.roomName}{row.tables ? ` · ${row.tables}` : ""}</strong><small>{row.locationName}</small></td>
                    <td>{formatNumber(row.guests)}</td>
                    <td><strong>{row.linked ? formatNumber(row.linked) : "—"}</strong>{row.revenue !== null && <small>{formatRub(row.revenue)}</small>}{row.stale > 0 && <small className={styles.warningText}>Проверить: {row.stale}</small>}</td>
                    {!readOnly && <td><button id={`hall-receipt-${row.id}`} className={styles.secondaryButton} type="button" aria-expanded={selectedId === row.id}
                      aria-controls={selectedId === row.id ? "hall-receipt-detail" : undefined} disabled={mutating} onClick={() => select(row)}>
                      {selectedId === row.id ? "Скрыть" : "Чеки"}
                    </button></td>}
                  </tr>
                ))}</tbody>
              </table></TableSort>
              {!visible.length && <p className={styles.empty}>Визиты по этому запросу не найдены.</p>}
            </div>
            {filtered.length > PAGE_SIZE && <nav className={styles.pagination} aria-label="Страницы визитов">
              <button type="button" aria-label="Предыдущая страница" disabled={currentPage === 0 || mutating} onClick={() => { closeDetails(); setPage(currentPage - 1); }}><ChevronLeft size={19} /></button>
              <span>Страница {currentPage + 1} из {pageCount}</span>
              <button type="button" aria-label="Следующая страница" disabled={currentPage >= pageCount - 1 || mutating} onClick={() => { closeDetails(); setPage(currentPage + 1); }}><ChevronRight size={19} /></button>
            </nav>}
          </div>
          {selected && !readOnly && <aside className={styles.receiptDetail} id="hall-receipt-detail" aria-labelledby="hall-receipt-detail-title" aria-busy={loading || mutating}>
            <div className={styles.detailHeading}>
              <div><h3 id="hall-receipt-detail-title" ref={detailHeading} tabIndex={-1}>Чеки визита</h3><p>{dayLabel(selected.day)} · {selected.time}<br />{selected.locationName}, {selected.roomName}{selected.tables ? `, столы ${selected.tables}` : ""}</p></div>
              <button type="button" className={styles.iconButton} aria-label="Закрыть чеки визита" disabled={mutating} onClick={() => closeDetails(true)}><X size={19} /></button>
            </div>
            <p className={styles.note}>Кассовые продажи этой точки. Окно оплаты включает 15 минут до посадки и после завершения визита. Сопоставьте номер и время с чеком гостя.</p>
            <form className={styles.receiptSearch} onSubmit={submitReceiptSearch}>
              <label className={styles.search}><input aria-label="Номер чека" placeholder="Номер чека" maxLength={80} disabled={mutating} value={search} onChange={event => setSearch(event.target.value)} /></label>
              <button type="submit" disabled={loading || mutating} className={styles.secondaryButton}>Найти</button>
            </form>
            {error && <p className={styles.error} role="alert">{error} <button type="button" disabled={loading || mutating} onClick={() => void load(selected.id, appliedSearch)}>Обновить чеки</button></p>}
            {notice && <p className={styles.success} role="status">{notice}</p>}
            {loading && <p className={styles.loading}><LoaderCircle size={17} /> Загрузка чеков…</p>}
            {!loading && choices && <>
              <h4>Привязанные чеки · {linked.length}</h4>
              {linked.length ? <ul className={styles.choiceList}>{linked.map(receipt => <li key={receipt.saleId}>
                <div><strong>{receipt.number ? `№ ${receipt.number}` : `Недоступный чек · ${receipt.saleId.slice(-8)}`}</strong>
                  {receipt.paidAt && receipt.netRevenue !== null ? <small>{paymentLabel(receipt.paidAt, selected.timezone)} · {formatRub(receipt.netRevenue)}{receipt.terminal ? ` · ${receipt.terminal}` : ""}</small>
                    : <small className={styles.warningText}>Чек требует повторного сопоставления.</small>}</div>
                <button type="button" className={styles.secondaryButton} disabled={mutating} onClick={() => void change(receipt.saleId, false)}>Отвязать</button>
              </li>)}</ul> : <p className={styles.note}>Связанных чеков пока нет.</p>}
              <h4>Доступные чеки</h4>
              {available.length ? <ul className={styles.choiceList}>{available.map(receipt => <li key={receipt.saleId}>
                <div><strong>№ {receipt.number}</strong><small>{receipt.paidAt && paymentLabel(receipt.paidAt, selected.timezone)} · {formatRub(receipt.netRevenue)}{receipt.terminal ? ` · ${receipt.terminal}` : ""}</small></div>
                <button type="button" className={styles.primaryButton} disabled={mutating} onClick={() => void change(receipt.saleId, true)}><Link2 size={15} />Привязать</button>
              </li>)}</ul> : <p className={styles.note}>{appliedSearch ? "Совпадений по номеру нет." : "Свободных оплаченных чеков за это время нет."}</p>}
              {choices.moreAvailable && <p className={styles.note}>Найдено больше 80 чеков. Уточните номер чека.</p>}
            </>}
          </aside>}
        </div>
      </> : <p className={styles.empty}>За выбранный период нет зарегистрированных посадок.</p>}
    </section>
  );
}
