"use client";

import { ArrowDownToLine, ArrowUpFromLine, ChevronDown, History, Plus, Search, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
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
type Operation = "receipt" | "write-off" | "correction";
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

export function InventoryWorkspace({ cards, receiptAction, writeOffAction, correctionAction, createAction }: {
  cards: InventoryRow[];
  receiptAction: Action;
  writeOffAction: Action;
  correctionAction: Action;
  createAction: Action;
}) {
  const sorting = useTableSorting();
  const [operation, setOperation] = useState<Operation>("receipt");
  const [stockFilter, setStockFilter] = useState<StockFilter>("all");
  const [query, setQuery] = useState("");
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

  function openOperation(next: Operation, id: string) {
    setOperation(next);
    if (disclosure.current) disclosure.current.open = true;
    const ingredientSelect = disclosure.current?.querySelector<HTMLSelectElement>(`#${next} select[name="ingredient_id"]`);
    if (ingredientSelect) ingredientSelect.value = id;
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
          {operations.map((item) => (
            <form key={item.id} id={item.id} action={actions[item.id]} hidden={operation !== item.id}>
              <div className={styles.formGrid}>
                <label className={`${styles.field} ${styles.spanTwo}`}>
                  Ингредиент
                  <select name="ingredient_id" required defaultValue="">
                    <option value="">Выберите ингредиент</option>
                    {availableCards.map((card) => <option key={card.id} value={card.id}>{card.name} ({card.quantity})</option>)}
                  </select>
                </label>
                <label className={styles.field}>
                  {item.id === "correction" ? "Новый остаток" : "Количество"}
                  <input name={item.id === "correction" ? "new_quantity" : "quantity"} required type="number" min="0" step="0.001" />
                </label>
                {item.id === "receipt" ? <label className={styles.field}>Сумма закупки, ₽<input name="package_price" type="number" min="0" step="0.01" /></label> : null}
                {item.id === "write-off" ? <label className={styles.field}>Причина<select name="reason">{writeOffReasons.map((reason) => <option key={reason}>{reason}</option>)}</select></label> : null}
                <label className={`${styles.field} ${styles.spanTwo}`}>Комментарий<textarea name="comment" rows={1} /></label>
                {item.id === "receipt" ? <label className={`${styles.check} ${styles.spanTwo}`}><input name="update_cost_per_unit" type="checkbox" />Обновить себестоимость по закупке</label> : null}
              </div>
              <div className={styles.formFooter}>
                <OperationsSubmitButton className={styles.primary} disabled={!availableCards.length}><item.icon size={15} />{item.submit}</OperationsSubmitButton>
                {!availableCards.length ? <p className={styles.muted}>Сначала создайте складскую карточку ингредиента.</p> : null}
              </div>
            </form>
          ))}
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
