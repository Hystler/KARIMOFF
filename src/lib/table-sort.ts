export type SortDirection = "asc" | "desc";
export type TableSortState = { column: string; direction: SortDirection } | null;
export type SortValue = string | number | null | undefined;
export type SortableRow = {
  values: Readonly<Record<string, SortValue>>;
  searchText?: string;
};

const collator = new Intl.Collator("ru-RU", { numeric: true, sensitivity: "base" });

function missing(value: SortValue) {
  return value == null || (typeof value === "number" && !Number.isFinite(value)) || value === "";
}

function compare(left: SortValue, right: SortValue, direction: SortDirection) {
  if (missing(left)) return missing(right) ? 0 : 1;
  if (missing(right)) return -1;
  const result = typeof left === "number" && typeof right === "number"
    ? left - right
    : collator.compare(String(left), String(right));
  return direction === "asc" ? result : -result;
}

function normalized(value: string) {
  return value.normalize("NFC").toLocaleLowerCase("ru-RU").replaceAll("ё", "е").trim();
}

export function nextTableSort(current: TableSortState, column: string, first: SortDirection): TableSortState {
  return { column, direction: current?.column === column ? (current.direction === "asc" ? "desc" : "asc") : first };
}

export function sortTableRows<T extends SortableRow>(rows: readonly T[], sort: TableSortState, query = ""): T[] {
  const terms = normalized(query).split(/\s+/).filter(Boolean);
  const filtered = rows.filter((row) => {
    if (!terms.length) return true;
    const text = normalized(row.searchText ?? Object.values(row.values).join(" "));
    return terms.every((term) => text.includes(term));
  });
  if (!sort) return filtered;
  return filtered.sort((left, right) => compare(left.values[sort.column], right.values[sort.column], sort.direction));
}
