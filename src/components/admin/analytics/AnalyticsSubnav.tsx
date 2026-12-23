"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

const links = [
  ["overview", "Обзор"], ["sales", "Продажи"], ["profit", "Прибыль"],
  ["menu", "Меню"], ["audience", "Гости"], ["hall", "Зал"],
  ["losses", "Потери"], ["forecast", "Прогноз"], ["scenarios", "Сценарии"]
] as const;

export type ReportKey = (typeof links)[number][0];

const overviewSections = [
  ["main-analytics-chart", "График"],
  ["heatmap", "Время и дни"],
  ["fulfillment", "Выдача и каналы"],
  ["payments", "Оплата"],
  ["category-intelligence", "Категории"],
  ["hourly-demand", "Спрос"],
  ["sales-treemap", "Карта продаж"],
  ["products", "Товары"],
  ["locations", "Точки и сотрудники"],
  ["fiscal-receipts", "Фискальные чеки"],
  ["basket-sizes", "Корзины"]
] as const;

const sharedFilterKeys = [
  "period", "from", "to", "cost", "compare", "channel", "fulfillment", "location", "terminal", "employee",
  "payment", "provider", "category", "categories", "product", "weekday", "hourFrom", "hourTo"
] as const;

export function AnalyticsSubnav({ active, restricted = false }: { active: ReportKey; restricted?: boolean }) {
  const searchParams = useSearchParams();
  return (
    <nav className="analytics-subnav" aria-label="Разделы аналитики">
      {links.map(([key, label]) => {
        if (restricted && key === "forecast") return null;
        const isActive = active === key;
        const href = key === "overview" ? "/admin/analytics" : "/admin/analytics/" + key;
        const shared = new URLSearchParams();
        const keys = key === "forecast" ? [] : ["overview", "sales", "audience"].includes(key)
          ? sharedFilterKeys : ["period", "from", "to", "location", "cost"];
        for (const field of keys) {
          for (const value of searchParams.getAll(field)) shared.append(field, value);
        }
        const query = isActive ? searchParams.toString() : shared.toString();
        return (
          <Link
            key={key}
            href={query ? `${href}?${query}` : href}
            prefetch={false}
            className={isActive ? "is-active" : ""}
            aria-current={isActive ? "page" : undefined}
          >{label}</Link>
        );
      })}
    </nav>
  );
}

export function AnalyticsOverviewContents() {
  return (
    <nav aria-label="Содержание обзора" className="mb-5 border-b border-black/10 pb-3 text-sm">
      <ul className="flex flex-wrap gap-x-5 gap-y-1">
        {overviewSections.map(([id, label]) => (
          <li key={id}>
            <a href={`#${id}`} className="inline-block py-2 text-karimoff-muted underline decoration-black/20 underline-offset-4 hover:text-karimoff-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">{label}</a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
