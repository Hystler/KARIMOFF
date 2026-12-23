"use client";

import { ArrowDown, ArrowUp, ArrowUpDown, Search, X } from "lucide-react";
import { createContext, Fragment, useContext, useMemo, useRef, useState, type ComponentPropsWithoutRef, type ReactNode } from "react";
import { nextTableSort, sortTableRows, type SortableRow, type SortDirection, type TableSortState } from "@/lib/table-sort";
import styles from "./TableSort.module.css";

export function useTableSorting(initialSort: TableSortState = null) {
  const [sort, setSort] = useState(initialSort);
  const [query, setQuery] = useState("");
  return { sort, setSort, query, setQuery };
}

type SortController = ReturnType<typeof useTableSorting>;
const SortContext = createContext<SortController | null>(null);

type TableSortProps = {
  children: ReactNode;
  initialSort?: TableSortState;
  searchLabel?: string;
  controller?: SortController;
};

export function TableSort({ children, initialSort = null, searchLabel, controller }: TableSortProps) {
  const local = useTableSorting(initialSort);
  const state = controller ?? local;
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <SortContext.Provider value={state}>
      {searchLabel && (
        <div className={styles.toolbar}>
          <label className={styles.search}>
            <Search aria-hidden="true" size={16} />
            <input ref={inputRef} type="search" aria-label={searchLabel} placeholder={searchLabel} value={state.query}
              onChange={(event) => state.setQuery(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} />
          </label>
          {state.query && <button className={styles.clear} type="button" onClick={() => { state.setQuery(""); inputRef.current?.focus(); }} aria-label="Очистить поиск"><X size={16} aria-hidden="true" /></button>}
        </div>
      )}
      {children}
    </SortContext.Provider>
  );
}

export function useOptionalTableSort() {
  return useContext(SortContext);
}

function useSortContext() {
  const context = useOptionalTableSort();
  if (!context) throw new Error("TableSort provider is required");
  return context;
}

type SortHeaderProps = ComponentPropsWithoutRef<"th"> & {
  column: string;
  defaultDirection?: SortDirection;
  disabled?: boolean;
  responsiveLabel?: boolean;
};

export function SortHeader({ column, defaultDirection = "asc", children, disabled, responsiveLabel, ...props }: SortHeaderProps) {
  const { sort } = useSortContext();
  const active = sort?.column === column;
  return (
    <th {...props} scope={props.scope ?? "col"} aria-sort={active ? (sort.direction === "asc" ? "ascending" : "descending") : undefined}>
      {responsiveLabel && <span data-sort-label className={styles.fallback}>{children}</span>}
      <SortButton column={column} defaultDirection={defaultDirection} disabled={disabled}>{children}</SortButton>
    </th>
  );
}

export function SortButton({ column, defaultDirection = "asc", children, disabled, pressed = false }: {
  column: string; defaultDirection?: SortDirection; children: ReactNode; disabled?: boolean; pressed?: boolean;
}) {
  const { sort, setSort } = useSortContext();
  const active = sort?.column === column;
  const direction = active ? sort.direction : null;
  const Icon = direction === "asc" ? ArrowUp : direction === "desc" ? ArrowDown : ArrowUpDown;
  const upcoming = nextTableSort(sort, column, defaultDirection)?.direction;
  return (
    <button type="button" disabled={disabled} data-sort-button className={styles.header} data-active={active || undefined}
      aria-pressed={pressed ? active : undefined}
      onClick={() => setSort((current) => nextTableSort(current, column, defaultDirection))}
      title={upcoming === "asc" ? "Сортировать по возрастанию" : "Сортировать по убыванию"}>
      <span>{children}</span><Icon className={styles.arrow} aria-hidden="true" size={14} />
      <span className={styles.visuallyHidden}>{upcoming === "asc" ? ", сортировать по возрастанию" : ", сортировать по убыванию"}</span>
    </button>
  );
}

type TableRow = SortableRow & { key: string | number; content: ReactNode };

export function SortSelect({ columns, className }: { columns: readonly (readonly [string, string])[]; className?: string }) {
  const { sort, setSort } = useSortContext();
  return <label className={className ?? styles.select}>
    Сортировка
    <select value={sort ? `${sort.column}:${sort.direction}` : ""} onChange={event => {
      const [column, direction] = event.target.value.split(":");
      setSort(column ? { column, direction: direction === "asc" ? "asc" : "desc" } : null);
    }}>
      <option value="">По умолчанию</option>
      {columns.flatMap(([key, label]) => [
        <option key={`${key}:asc`} value={`${key}:asc`}>{label} ↑</option>,
        <option key={`${key}:desc`} value={`${key}:desc`}>{label} ↓</option>
      ])}
    </select>
  </label>;
}

export function SortList({ rows, empty }: { rows: readonly TableRow[]; empty?: ReactNode }) {
  const { sort, query } = useSortContext();
  const shown = useMemo(() => sortTableRows(rows, sort, query), [rows, sort, query]);
  return shown.length ? shown.map(row => <Fragment key={row.key}>{row.content}</Fragment>) : empty;
}

export function SortBody({ rows, emptyColSpan, ...props }: ComponentPropsWithoutRef<"tbody"> & {
  rows: readonly TableRow[];
  emptyColSpan?: number;
}) {
  const { sort, query } = useSortContext();
  const shown = useMemo(() => sortTableRows(rows, sort, query), [rows, sort, query]);
  return (
    <tbody {...props}>
      {shown.length ? shown.map((row) => <Fragment key={row.key}>{row.content}</Fragment>) :
        query && <tr><td className={styles.empty} colSpan={emptyColSpan}><span role="status">По вашему запросу ничего не найдено.</span></td></tr>}
    </tbody>
  );
}
