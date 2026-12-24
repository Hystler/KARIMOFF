"use client";

import { ArrowDownToLine, ArrowUpFromLine, ChevronDown, History, Plus, Search, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useActionState, useRef, useState } from "react";
import { TableSort, SortHeader, SortBody, SortSelect, useTableSorting } from "./TableSort";
import { OperationsSubmitButton } from "./OperationsSubmitButton";
import styles from "./InventoryWorkspace.module.css";

type InventoryRow = {
  id: string;
  name: string;
  category: string | null;
  location: string | null;
  hasItem: boolean;
  quantity: string;
  minimum: string;
  cost: string;
  stockValue: string;
  rawQuantity: number | null;
  rawMinimum: number | null;
  rawCost: number | null;
  rawStockValue: number | null;
  status: "normal" | "low" | "empty" | "missing" | "deficit";
};

type Action = (formData: FormData) => void | Promise<void>;
type MovementResult = { ok: boolean; message?: string };
type MovementAction = (formData: FormData) => Promise<MovementResult>;
type Operation = "receipt" | "write-off" | "correction";
type MovementDraft = { quantity: string; price: string; reason: string; comment: string; updateCost: boolean };
const operations = [
  { id: "receipt", label: "Приход", submit: "Добавить приход", icon: ArrowDownToLine },
  { id: "write-off", label: "Списание", submit: "Списать", icon: ArrowUpFromLine },
  { id: "correction", label: "Корректировка", submit: "Сохранить остаток", icon: SlidersHorizontal }
] as const;
const statusLabels = { normal: "В норме", low: "Низкий остаток", empty: "Нет остатка", missing: "Нет карточки", deficit: "Дефицит" };
type StockFilter = "all" | "needs-stock" | "missing";
const stockFilters: { id: StockFilter; label: string }[] = [
  { id: "all", label: "Все позиции" },
  { id: "needs-stock", label: "К пополнению" },
  { id: "missing", label: "Без карточки" },
];

const writeOffReasons = ["Порча", "Истёк срок годности", "Брак", "Тестовая готовка", "Инвентаризация", "Другое"];
const emptyDraft: MovementDraft = { quantity: "", price: "", reason: writeOffReasons[0], comment: "", updateCost: false };

export function InventoryWorkspace({ cards, receiptAction, writeOffAction, correctionAction, createAction }: {
  cards: InventoryRow[];
  receiptAction: MovementAction;
  writeOffAction: MovementAction;
  correctionAction: MovementAction;
  createAction: Action;
}) {
  const sorting = useTableSorting();
  const [operation, setOperation] = useState<Operation>("receipt");
  const [stockFilter, setStockFilter] = useState<StockFilter>("all");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Record<Operation, string>>({ receipt: "", "write-off": "", correction: "" });
  const [drafts, setDrafts] = useState<Record<string, MovementDraft>>({});
  const disclosure = useRef<HTMLDetailsElement>(null);
  const availableCards = cards.filter((card) => card.hasItem);
  const stockCounts = {
    all: cards.length,
    "needs-stock": cards.filter((card) => card.status === "low" || card.status === "empty" || card.status === "deficit").length,
    missing: cards.length - availableCards.length,
  };
  const searchTerms = query.trim().toLocaleLowerCase("ru").split(/\s+/);
  const visibleCards = cards.filter((card) => {
    if (stockFilter === "needs-stock" && (card.status === "normal" || card.status === "missing")) return false;
    if (stockFilter === "missing" && card.hasItem) return false;
    const searchable = [card.name, card.category, card.location].join(" ").toLocaleLowerCase("ru");
    return searchTerms.every((term) => searchable.includes(term));
  });
  const actions = { receipt: receiptAction, "write-off": writeOffAction, correction: correctionAction };

  const [submission, submit, pending] = useActionState(async (_previous: (MovementResult & { key: string }) | null, data: FormData) => {
    const movement = data.get("operation");
    if (movement !== "receipt" && movement !== "write-off" && movement !== "correction") return null;
    const key = movement + ":" + data.get("ingredient_id");
    const result = await actions[movement](data);
    if (result.ok) {
      setDrafts((current) => Object.fromEntries(Object.entries(current).filter(([draftKey]) => draftKey !== key)));
    }
    return { ...result, key };
  }, null);

  function selectIngredient(movement: Operation, id: string) {
    setSelected((current) => ({ ...current, [movement]: id }));
  }

  function updateDraft(key: string, patch: Partial<MovementDraft>) {
    setDrafts((current) => {
      const draft = { ...emptyDraft, ...current[key], ...patch };
      const next = { ...current };
      if (Object.entries(draft).every(([field, value]) => value === emptyDraft[field as keyof MovementDraft])) {
        delete next[key];
      } else {
        next[key] = draft;
      }
      return next;
    });
  }

  function openOperation(next: Operation, id: string) {
    setOperation(next);
    selectIngredient(next, id);
    if (disclosure.current) disclosure.current.open = true;
    requestAnimationFrame(() => {
      disclosure.current?.querySelector<HTMLInputElement>(`#${next} input[type="number"]`)?.focus();
    });
  }

  return (
    <>
      <details ref={disclosure} className={`${styles.disclosure} ${styles.section} group`}>
        <summary>
          <span className={styles.accentIcon}><SlidersHorizontal size={18} aria-hidden="true" /></span>
          <span>Складская операция<span className={styles.subline}>Приход, списание или корректировка остатка</span></span>
          <ChevronDown size={18} className={styles.chevron} aria-hidden="true" />
        </summary>
        <div className={styles.disclosureBody}>
          <div className={styles.modeSwitch} role="group" aria-label="Тип складской операции">
            {operations.map((item) => <button key={item.id} type="button" aria-pressed={operation === item.id} aria-controls={item.id} onClick={() => setOperation(item.id)}>{item.label}</button>)}
          </div>
          {operations.map((item) => {
            const ingredientId = selected[item.id];
            const key = item.id + ":" + ingredientId;
            const draft = drafts[key] ?? emptyDraft;
            const result = submission?.key === key ? submission : null;
            return (
            <form key={item.id} id={item.id} action={submit} hidden={operation !== item.id}>
              <input type="hidden" name="operation" value={item.id} />
              <div className={styles.formGrid}>
                <label className={`${styles.field} ${styles.spanTwo}`}>
                  Ингредиент
                  <select name="ingredient_id" required value={ingredientId} disabled={pending} onChange={(event) => selectIngredient(item.id, event.target.value)}>
                    <option value="">Выберите ингредиент</option>
                    {availableCards.map((card) => <option key={card.id} value={card.id}>{card.name} ({card.quantity})</option>)}
                  </select>
                </label>
                <label className={styles.field}>
                  {item.id === "correction" ? "Новый остаток" : "Количество"}
                  <input name={item.id === "correction" ? "new_quantity" : "quantity"} required type="number" min={item.id === "correction" ? "0" : "0.001"} step="0.001" disabled={!ingredientId || pending} value={draft.quantity} onChange={(event) => updateDraft(key, { quantity: event.target.value })} />
                </label>
                {item.id === "receipt" ? <label className={styles.field}>Сумма закупки, ₽<input name="package_price" type="number" min={draft.updateCost ? "0.01" : "0"} step="0.01" required={draft.updateCost} disabled={!ingredientId || pending} value={draft.price} onChange={(event) => updateDraft(key, { price: event.target.value })} /></label> : null}
                {item.id === "write-off" ? <label className={styles.field}>Причина<select name="reason" disabled={!ingredientId || pending} value={draft.reason} onChange={(event) => updateDraft(key, { reason: event.target.value })}>{writeOffReasons.map((reason) => <option key={reason}>{reason}</option>)}</select></label> : null}
                <label className={`${styles.field} ${styles.spanTwo}`}>Комментарий<textarea name="comment" rows={1} disabled={!ingredientId || pending} value={draft.comment} onChange={(event) => updateDraft(key, { comment: event.target.value })} /></label>
                {item.id === "receipt" ? <label className={`${styles.check} ${styles.spanTwo}`}><input name="update_cost_per_unit" type="checkbox" disabled={!ingredientId || pending} checked={draft.updateCost} onChange={(event) => updateDraft(key, { updateCost: event.target.checked })} />Обновить себестоимость по закупке</label> : null}
              </div>
              <div className={styles.formFooter}>
                <OperationsSubmitButton className={styles.primary} disabled={!ingredientId || pending}><item.icon size={15} />{item.submit}</OperationsSubmitButton>
                {drafts[key] ? <button type="button" className={styles.button} disabled={pending} onClick={() => updateDraft(key, emptyDraft)}>Сбросить черновик</button> : null}
                {!availableCards.length ? <p className={styles.muted}>Сначала создайте складскую карточку ингредиента.</p> : null}
              </div>
              {result ? <p role={result.ok ? "status" : "alert"} className={styles.notice} data-tone={result.ok ? "success" : "error"}>{result.ok ? "Склад обновлён." : result.message}</p> : null}
            </form>
          );})}
          {Object.keys(drafts).length ? <p role="status" className={styles.muted}>Черновиков операций: {Object.keys(drafts).length}. Откройте нужную операцию и ингредиент, чтобы продолжить.</p> : null}
        </div>
      </details>
      <section className={styles.section} aria-labelledby="inventory-stock-heading">
        <div className={styles.sectionHeading}>
          <h2 id="inventory-stock-heading">Остатки ингредиентов</h2>
          <span className={styles.muted} role="status">Показано {visibleCards.length} из {cards.length}</span>
        </div>
        {cards.length ? (
          <div className={styles.stockToolbar}>
            <label className={styles.search}>
              <Search size={17} aria-hidden="true" />
              <span className="sr-only">Поиск по ингредиентам, категориям и локациям</span>
              <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Поиск по складу" />
            </label>
            <div className={styles.filters} role="group" aria-label="Статус остатка">
              {stockFilters.map(({ id, label }) => (
                <button key={id} type="button" aria-pressed={stockFilter === id} onClick={() => setStockFilter(id)}>
                  {label}<span>{stockCounts[id]}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <TableSort controller={sorting}>
        {cards.length > 0 && <div className={styles.mobileSort}><SortSelect className={styles.mobileSortLabel}
          columns={[["name", "Название"], ["quantity", "Остаток"], ["minimum", "Порог закупки"], ["status", "Статус"], ["cost", "Себестоимость"], ["value", "Стоимость остатка"]]} /></div>}
        {visibleCards.length ? (
          <div className={styles.tableScroll} role="region" aria-label="Остатки ингредиентов" tabIndex={0}>
            <table className={styles.table} role="table">
              <thead role="rowgroup"><tr role="row"><SortHeader responsiveLabel role="columnheader" scope="col" column="name">Ингредиент</SortHeader><SortHeader responsiveLabel role="columnheader" scope="col" className={styles.numeric} column="quantity" defaultDirection="desc">Остаток</SortHeader><SortHeader responsiveLabel role="columnheader" scope="col" className={styles.numeric} title="Заказать, когда остаток равен порогу или ниже" column="minimum" defaultDirection="desc">Порог закупки</SortHeader><SortHeader responsiveLabel role="columnheader" scope="col" column="status">Статус</SortHeader><SortHeader responsiveLabel role="columnheader" scope="col" className={styles.numeric} column="cost" defaultDirection="desc">Себестоимость</SortHeader><SortHeader responsiveLabel role="columnheader" scope="col" className={styles.numeric} column="value" defaultDirection="desc">Стоимость остатка</SortHeader><th role="columnheader" scope="col">Действия</th></tr></thead>
              <SortBody role="rowgroup" rows={visibleCards.map((card) => ({ key: card.id, values: { name: card.name, quantity: card.rawQuantity, minimum: card.rawMinimum, status: statusLabels[card.status], cost: card.rawCost, value: card.rawStockValue }, content: (
                <tr role="row" key={card.id}>
                  <td role="cell"><strong>{card.name}</strong><span className={styles.subline}>{card.category ?? "Без категории"} · {card.location ?? "Локация не задана"}</span></td>
                  <td role="cell" className={styles.numeric}><span className={styles.mobileLabel} aria-hidden="true">Остаток</span><strong className={card.status === "deficit" ? styles.negative : undefined}>{card.quantity}</strong></td>
                  <td role="cell" className={styles.numeric}><span className={styles.mobileLabel} aria-hidden="true">Порог закупки</span>{card.minimum}</td>
                  <td role="cell"><span className={styles.status} data-tone={card.status}>{statusLabels[card.status]}</span></td>
                  <td role="cell" className={styles.numeric}><span className={styles.mobileLabel} aria-hidden="true">Себестоимость</span>{card.cost}</td>
                  <td role="cell" className={styles.numeric}><span className={styles.mobileLabel} aria-hidden="true">Стоимость остатка</span><strong>{card.stockValue}</strong></td>
                  <td role="cell"><div className={styles.actions}>
                    {card.hasItem ? operations.map(({ id, label, icon: Icon }) => (
                      <button key={id} type="button" className={styles.iconButton} title={label} aria-label={`${label}: ${card.name}`} onClick={() => openOperation(id, card.id)}><Icon size={15} /></button>
                    )) : (
                      <form action={createAction}>
                        <input type="hidden" name="ingredient_id" value={card.id} />
                        <input type="hidden" name="return_to" value="/admin/inventory" />
                        <OperationsSubmitButton className={styles.button}><Plus size={14} />Создать карточку</OperationsSubmitButton>
                      </form>
                    )}
                    <Link href={`/admin/inventory/movements?ingredient_id=${card.id}`} className={styles.iconButton} title="История" aria-label={`История: ${card.name}`}><History size={15} /></Link>
                  </div></td>
                </tr>
              ) }))} />
            </table>
          </div>
        ) : <p className={styles.empty}>{cards.length ? "По выбранным условиям ничего не найдено." : "Ингредиентов пока нет."}</p>}
        </TableSort>
      </section>
    </>
  );
}
