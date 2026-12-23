"use client";

import { Fragment, createContext, useContext, useRef, useState, type ReactNode } from "react";
import { useOptionalTableSort } from "./TableSort";
import { sortTableRows, type SortableRow } from "@/lib/table-sort";
import { Search, X } from "lucide-react";

const SearchQuery = createContext("");

function normalize(value: string) {
  return value.normalize("NFC").toLowerCase().replaceAll("ё", "е");
}

export function IngredientSearch({ children }: { children: ReactNode }) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  function clear() {
    setQuery("");
    inputRef.current?.focus();
  }

  return (
    <SearchQuery.Provider value={query}>
      <div role="search" aria-label="Поиск ингредиентов" className="border-b border-karimoff-line px-4 py-3">
        <div className="relative w-full sm:max-w-sm">
          <Search size={18} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-karimoff-muted" />
          <input
            ref={inputRef}
            type="search"
            aria-label="Поиск по названию или категории"
            placeholder="Название или категория"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="min-h-11 w-full rounded-lg border border-karimoff-line bg-white py-2 pl-10 pr-12 text-base text-karimoff-black outline-none focus:border-karimoff-orange focus:ring-2 focus:ring-karimoff-orange/20 sm:text-sm [&::-webkit-search-cancel-button]:appearance-none"
          />
          {query ? (
            <button
              type="button"
              aria-label="Очистить поиск"
              onClick={clear}
              className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-lg text-karimoff-muted hover:text-karimoff-orange focus-visible:outline focus-visible:outline-karimoff-orange"
            >
              <X size={18} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>
      {children}
    </SearchQuery.Provider>
  );
}

type SearchRow = {
  id: string;
  name: string;
  category: string | null;
  content: ReactNode;
  values?: SortableRow["values"];
};

export function IngredientSearchResults({ rows, columns }: { rows: SearchRow[]; columns?: number }) {
  const query = normalize(useContext(SearchQuery)).trim();
  const terms = query ? query.split(/\s+/) : [];
  const sort = useOptionalTableSort()?.sort ?? null;
  const ordered = sort ? sortTableRows(rows.map(row => ({ ...row, values: row.values ?? {} })), sort) : rows;
  const results = ordered.map(({ id, name, category, content }) => {
    const searchableText = normalize(`${name} ${category ?? "Без категории"}`);
    return { id, content, matches: terms.every((term) => searchableText.includes(term)) };
  });
  const matchCount = results.filter(({ matches }) => matches).length;
  const hasMatches = matchCount > 0;
  const emptyMessage = query
    ? "Ингредиенты не найдены. Измените запрос или очистите поиск."
    : "Активных ингредиентов пока нет.";
  const countMessage = query ? `Найдено ингредиентов: ${matchCount}` : "";
  const message = (
    <p role="status" className={hasMatches ? "sr-only" : "max-w-[calc(100vw-3rem)] px-4 py-5 text-sm text-karimoff-muted"}>
      {hasMatches ? countMessage : emptyMessage}
    </p>
  );

  return (
    <>
      {/* Keep price forms mounted so filtering preserves unsaved edits. */}
      {results.map(({ id, content, matches }) => columns
        ? (matches && <Fragment key={id}>{content}</Fragment>)
        : <div key={id} hidden={!matches}>{content}</div>
      )}
      {columns ? <tr className={hasMatches ? "sr-only" : undefined}><td colSpan={columns}>{message}</td></tr> : message}
    </>
  );
}
