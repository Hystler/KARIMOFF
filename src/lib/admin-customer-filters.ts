import type { AdminCustomerListItem } from "./admin-customers";

const customerFields = [
  ["recent", "Регистрация", "desc"],
  ["total", "Сумма заказов", "desc"],
  ["points", "Баллы", "desc"],
  ["frequency", "Заказы", "desc"],
  ["name", "Гость", "asc"],
  ["earned", "Начислено", "desc"],
  ["spent", "Списано", "desc"],
  ["login", "Последний вход", "desc"]
] as const;
export type CustomerColumn = typeof customerFields[number][0];
export type CustomerSort = CustomerColumn | `${CustomerColumn}-reverse`;
export const customerSorts = customerFields.flatMap(([field, title, preferred]) =>
  ([preferred, preferred === "desc" ? "asc" : "desc"] as const).map(direction => ({
    field, direction, title,
    value: (direction === preferred ? field : `${field}-reverse`) as CustomerSort,
    label: `${title} ${direction === "desc" ? "↓" : "↑"}`
  }))
);

export const operationFilters = [
  { value: "all", label: "Все операции" }, { value: "earn", label: "Начисления" },
  { value: "spend", label: "Списания" }, { value: "adjust", label: "Корректировки" }
] as const;
export const customerChannels = [
  { value: "all", label: "Все способы" },
  { value: "phone", label: "Есть телефон" },
  { value: "max", label: "Есть MAX" },
  { value: "both", label: "Телефон и MAX" },
  { value: "telegram", label: "Есть Telegram" },
  { value: "none", label: "Нет привязок" }
] as const;

export type CustomerChannel = typeof customerChannels[number]["value"];
export type CustomerQuery = { q: string; sort: CustomerSort; channel: CustomerChannel; operation: typeof operationFilters[number]["value"]; page: number };
export type CustomerSearchParams = Record<string, string | string[] | undefined>;

export function readCustomerQuery(searchParams: CustomerSearchParams, defaultSort: CustomerSort = "recent"): CustomerQuery {
  const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;
  const sort = first(searchParams.sort);
  const channel = first(searchParams.channel);
  const page = Number(first(searchParams.page));
  return {
    operation: operationFilters.find((option) => option.value === first(searchParams.operation))?.value ?? "all",
    q: (first(searchParams.q) ?? "").trim().slice(0, 160),
    sort: customerSorts.find((option) => option.value === sort)?.value ?? defaultSort,
    channel: customerChannels.find((option) => option.value === channel)?.value ?? "all",
    page: Number.isSafeInteger(page) && page > 0 ? page : 1
  };
}

export function customerCenterHref(path: "/admin/customers" | "/admin/loyalty", query: CustomerQuery) {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.channel !== "all") params.set("channel", query.channel);
  params.set("sort", query.sort);
  if (query.operation !== "all") params.set("operation", query.operation);
  if (query.page > 1) params.set("page", String(query.page));
  return `${path}?${params}`;
}

function matchesChannel(customer: AdminCustomerListItem, channel: CustomerChannel) {
  const providers = new Set(customer.identities.map((identity) => identity.provider));
  if (channel === "all") return true;
  if (channel === "none") return providers.size === 0;
  if (channel === "both") return providers.has("phone") && providers.has("max");
  return providers.has(channel);
}

const collator = new Intl.Collator("ru", { sensitivity: "base", numeric: true });
const normalizedSearch = (value: string) => value.toLocaleLowerCase("ru-RU").replace(/ё/g, "е");
const phoneDigits = (value: string) => value.replace(/\D/g, "").replace(/^8(?=\d{10}$)/, "7");

export function filterCustomerPage(customers: AdminCustomerListItem[], query: CustomerQuery, pageSize = 20) {
  const search = normalizedSearch(query.q);
  const searchDigits = /^[+\d\s()\-]+$/.test(query.q) ? phoneDigits(query.q) : "";
  const matches = customers.filter((customer) => {
    if (!matchesChannel(customer, query.channel)) return false;
    return !search || normalizedSearch(`${customer.name} ${customer.phone} ${customer.id}`).includes(search)
      || Boolean(searchDigits && phoneDigits(customer.phone).includes(searchDigits));
  });
  const { field, direction } = customerSorts.find(option => option.value === query.sort) ?? customerSorts[0];
  const compare = (a: AdminCustomerListItem, b: AdminCustomerListItem) => {
    switch (field) {
      case "name": return collator.compare(a.name, b.name);
      case "points": return a.points_balance - b.points_balance;
      case "total": return a.order_total - b.order_total;
      case "frequency": return a.order_count - b.order_count;
      case "earned": return a.total_earned - b.total_earned;
      case "spent": return a.total_spent - b.total_spent;
      case "login": return Date.parse(a.last_login_at ?? "") - Date.parse(b.last_login_at ?? "");
      case "recent": return Date.parse(a.created_at) - Date.parse(b.created_at);
    }
  };
  matches.sort((a, b) => {
    if (field === "login" && Boolean(a.last_login_at) !== Boolean(b.last_login_at)) return a.last_login_at ? -1 : 1;
    const comparison = compare(a, b) * (direction === "asc" ? 1 : -1);
    return comparison || collator.compare(a.name, b.name) || a.id.localeCompare(b.id);
  });
  const pageCount = Math.max(1, Math.ceil(matches.length / pageSize));
  const page = Math.min(query.page, pageCount);
  const start = (page - 1) * pageSize;
  return { customers: matches.slice(start, start + pageSize), total: matches.length, page, pageCount, start };
}
