"use client";

import { useEffect, useRef } from "react";
import { ListTree, ChevronDown } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

const links = [
  ["overview", "Обзор"],
  ["sales", "Продажи"],
  ["profit", "Прибыль"],
  ["menu", "Меню"],
  ["audience", "Гости"],
  ["hall", "Зал"],
  ["losses", "Потери"],
  ["forecast", "Прогноз"],
  ["scenarios", "Сценарии"]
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
  "period",
  "from",
  "to",
  "cost",
  "compare",
  "channel",
  "fulfillment",
  "location",
  "terminal",
  "employee",
  "payment",
  "provider",
  "category",
  "categories",
  "product",
  "weekday",
  "hourFrom",
  "hourTo"
] as const;

export function AnalyticsSubnav({ active, restricted = false }: { active: ReportKey; restricted?: boolean }) {
  const searchParams = useSearchParams();
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = nav.current;
    const current = el?.querySelector<HTMLElement>('[aria-current="page"]');
    if (el && current && el.scrollWidth > el.clientWidth)
      el.scrollLeft = current.offsetLeft - (el.clientWidth - current.offsetWidth) / 2;
  }, [active]);
  return (
    <nav ref={nav} className="analytics-subnav" aria-label="Разделы аналитики">
      {links.map(([key, label]) => {
        if (restricted && key === "forecast") return null;
        const isActive = active === key;
        const href = key === "overview" ? "/admin/analytics" : "/admin/analytics/" + key;
        const shared = new URLSearchParams();
        const keys =
          key === "forecast"
            ? []
            : ["overview", "sales", "audience"].includes(key)
              ? sharedFilterKeys
              : ["period", "from", "to", "location", "cost"];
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
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

export function AnalyticsOverviewContents() {
  const contents = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function outside(e: PointerEvent) {
      if (contents.current && !contents.current.contains(e.target as Node)) contents.current.open = false;
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  return (
    <details
      ref={contents}
      className="report-index"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.currentTarget.open = false;
          e.currentTarget.querySelector("summary")?.focus();
        }
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
      }}
    >
      <summary aria-label="Содержание обзора">
        <ListTree size={17} />
        <span>К разделу</span>
        <ChevronDown size={15} />
      </summary>
      <nav aria-label="Содержание обзора">
        {overviewSections.map(([id, label]) => (
          <a
            href={`#${id}`}
            key={id}
            onClick={() => {
              if (contents.current) contents.current.open = false;
            }}
          >
            {label}
          </a>
        ))}
      </nav>
    </details>
  );
}
