"use client";

import { CalendarDays, ChevronDown, Clock3, Filter, LoaderCircle, RotateCcw, ShoppingBag, Tags, Truck, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useOptimistic, useRef, useTransition } from "react";
import { channelLabels } from "@/lib/analytics/channels";
import { analyticsFiltersToParams, parseAnalyticsFilters } from "@/lib/analytics/filters";
import { paymentMethodLabels } from "@/lib/analytics/metrics";
import { formatHour, hourEnds } from "@/lib/analytics/operating-hours";
import type { AnalyticsFilterOptions, AnalyticsFilters } from "@/lib/analytics/types";
import { RussianDateRangePicker } from "@/components/admin/RussianDateRangePicker";

import { periods } from "./period-options";
import { CostControl } from "./ReportControls";

const weekdays = [
  [1, "Пн"], [2, "Вт"], [3, "Ср"], [4, "Чт"], [5, "Пт"], [6, "Сб"], [7, "Вс"]
] as const;

const comparisons = [
  ["previous_period", "Периодом ранее"],
  ["previous_week", "Неделей ранее"],
  ["previous_month", "Месяцем ранее"],
  ["previous_year", "Годом ранее"]
] as const;

const providerLabels: Record<string, string> = {
  evotor: "Кассовый терминал",
  mixed: "Несколько провайдеров",
  unknown: "Не определён",
  yookassa: "YooKassa"
};

type Props = {
  filters: AnalyticsFilters;
  options: AnalyticsFilterOptions;
  showSearch?: boolean;
};

export function AnalyticsFilterBar({ filters: applied, options, showSearch = false }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [filters, showSelection] = useOptimistic(applied);
  const filtersRef = useRef<HTMLDetailsElement>(null);
  const inFlight = useRef<URLSearchParams | null>(null);

  useEffect(() => {
    if (!pending) inFlight.current = null;
  }, [pending, applied]);

  // Another click may arrive before the server has returned the previous selection.
  const nextParams = () => new URLSearchParams(inFlight.current ?? analyticsFiltersToParams(applied));
  const apply = (params: URLSearchParams) => {
    params.delete("page");
    inFlight.current = params;
    startTransition(() => {
      showSelection(parseAnalyticsFilters(params));
      router.push(`${pathname}?${params.toString()}`, { scroll: false });
    });
  };

  const navigate = (patch: Record<string, string | null>, keepFiltersOpen = false) => {
    if (filtersRef.current?.open && !keepFiltersOpen) filtersRef.current.open = false;
    const params = nextParams();
    for (const [key, value] of Object.entries(patch)) {
      if (!value) params.delete(key);
      else params.set(key, value);
    }
    apply(params);
  };

  const toggleRepeated = (key: "category" | "weekday", value: string, maximum = 7) => {
    const params = nextParams();
    const current = params.getAll(key);
    const next = current.includes(value)
      ? current.filter((item) => item !== value)
      : [...current, value].slice(0, maximum);
    params.delete(key);
    for (const item of next) params.append(key, item);
    apply(params);
  };

  const hours = options.hoursByLocation[filters.location ?? ""] ?? options.hours;
  const ends = filters.hourFrom === null ? [] : hourEnds(hours, filters.hourFrom);
  const hasDetailedFilters = Boolean(
    filters.location || filters.terminal || filters.employee || filters.payment || filters.provider || filters.categories.length ||
    filters.product || filters.weekdays.length || filters.hourFrom !== null
  );
  const visibleComparisons = comparisons.filter(
    ([value]) => value !== "previous_year" || options.hasPreviousYear || filters.comparison === "previous_year"
  );

  return (
    <div className="analytics-filter-shell">
      <div className="analytics-selection-mobile">
        <label className="analytics-select-control">
          <select aria-label="Канал продаж" value={filters.channel} onChange={e=>navigate({channel:e.target.value})}>
            <option value="all">Все продажи</option>
            {options.channels.map(item=><option key={item.value} value={item.value}>{channelLabels[item.value as keyof typeof channelLabels]??item.label}</option>)}
          </select>
        </label>
        <label className="analytics-select-control">
          <select aria-label="Способ получения" value={filters.fulfillment} onChange={e=>navigate({fulfillment:e.target.value})}>
            <option value="all">Все способы</option>
            <option value="pickup">Самовывоз</option>
            <option value="delivery">Доставка</option>
          </select>
        </label>
      </div>
      <div className="analytics-sales-modes">
      <div className="analytics-channel-row" aria-label="Канал продаж">
        <button
          type="button"
          aria-pressed={filters.channel === "all"}
          className={filters.channel === "all" ? "is-active" : ""}
          onClick={() => navigate({ channel: "all" })}
        >
          Все продажи
        </button>
        {options.channels.map((option) => (
          <button
            type="button"
            key={option.value}
            aria-pressed={filters.channel === option.value}
            className={filters.channel === option.value ? "is-active" : ""}
            onClick={() => navigate({ channel: option.value })}
          >
            {channelLabels[option.value as keyof typeof channelLabels] ?? option.label}
          </button>
        ))}
      </div>

      <div className="analytics-fulfillment-row" aria-label="Способ получения">
        {([
          ["all", "Все", Filter],
          ["pickup", "Самовывоз", ShoppingBag],
          ["delivery", "Доставка", Truck]
        ] as const).map(([value, label, Icon]) => (
          <button
            type="button"
            key={value}
            aria-pressed={filters.fulfillment === value}
            className={filters.fulfillment === value ? "is-active" : ""}
            onClick={() => navigate({ fulfillment: value })}
          >
            <Icon size={14} />{label}
          </button>
        ))}
      </div>

      </div>
      <div className="analytics-filter-main">
        <label className="analytics-select-control">
          <CalendarDays size={17} />
          <span className="sr-only">Период</span>
          <select
            aria-label="Период"
            value={filters.period}
            onChange={(event) =>
              navigate({
                period: event.target.value,
                from: event.target.value === "custom" ? filters.dateFrom : null,
                to: event.target.value === "custom" ? filters.dateTo : null
              })
            }
          >
            {periods.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>

        <label className="analytics-select-control">
          <span className="text-xs font-semibold text-karimoff-muted">Сравнить</span>
          <select aria-label="Сравнить" value={filters.comparison} onChange={(event) => navigate({ compare: event.target.value })}>
            {visibleComparisons.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>

        {filters.period === "custom" ? (
          <div className="analytics-custom-range">
            <RussianDateRangePicker
              key={`${filters.dateFrom}:${filters.dateTo}`}
              from={filters.dateFrom ?? ""}
              to={filters.dateTo ?? ""}
              onApply={(from, to) => navigate({ from, to })}
            />
          </div>
        ) : null}

        {pathname === "/admin/analytics" && <CostControl current={filters.foodCostBasis === "current"} choose={cost=>navigate({cost})} />}
        <details className="analytics-more-filters group" ref={filtersRef}>
          <summary>
            <Filter size={17} />
            Фильтры
            {hasDetailedFilters ? <span className="analytics-filter-dot" /> : null}
            <ChevronDown size={15} className="ml-auto transition-transform group-open:rotate-180" />
          </summary>
          <div className="analytics-filter-popover">
            <div className="analytics-filter-sheet-heading">
              <strong>Фильтры</strong>
              <button type="button" aria-label="Закрыть фильтры" onClick={() => filtersRef.current?.removeAttribute("open")}><X size={19} /></button>
            </div>
            <FilterSelect label="Точка" value={filters.location} options={options.locations} onChange={(value) => {
              const nextHours = options.hoursByLocation[value ?? ""] ?? options.hours;
              const keepTime = filters.hourFrom !== null && filters.hourTo !== null &&
                nextHours.includes(filters.hourFrom) && hourEnds(nextHours, filters.hourFrom).includes(filters.hourTo);
              navigate({ location: value, terminal: null, ...(!keepTime && { hourFrom: null, hourTo: null }) });
            }} />
            <FilterSelect label="Касса" value={filters.terminal} options={options.terminals} onChange={(value) => navigate({ terminal: value })} />
            <FilterSelect label="Сотрудник" value={filters.employee} options={options.employees} onChange={(value) => navigate({ employee: value })} />
            <FilterSelect
              label="Способ оплаты"
              value={filters.payment}
              options={options.payments.map((item) => ({ ...item, label: paymentMethodLabels[item.value] ?? "Не определено" }))}
              onChange={(value) => navigate({ payment: value })}
            />
            <FilterSelect
              label="Платёжный провайдер"
              value={filters.provider}
              options={options.providers.map((item) => ({
                ...item,
                label: providerLabels[item.value] ?? item.label
              }))}
              onChange={(value) => navigate({ provider: value })}
            />
            <fieldset className="analytics-filter-group analytics-filter-group-wide">
              <legend><Tags size={14} />Категории <span>до 5</span></legend>
              <div className="analytics-check-grid">
                {options.categories.map((option) => (
                  <button
                    type="button"
                    key={option.value}
                    aria-pressed={filters.categories.includes(option.value)}
                    className={filters.categories.includes(option.value) ? "is-active" : ""}
                    onClick={() => toggleRepeated("category", option.value, 5)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </fieldset>
            <FilterSelect label="Товар" value={filters.product} options={options.products} onChange={(value) => navigate({ product: value })} />
            <fieldset className="analytics-filter-group analytics-filter-group-wide">
              <legend>Дни недели</legend>
              <div className="analytics-weekday-filter">
                {weekdays.map(([value, label]) => (
                  <button
                    type="button"
                    key={value}
                    aria-pressed={filters.weekdays.includes(value)}
                    className={filters.weekdays.includes(value) ? "is-active" : ""}
                    onClick={() => toggleRepeated("weekday", String(value))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="analytics-time-filter analytics-filter-group-wide">
              <span><Clock3 size={14} />Время внутри суток</span>
              <div>
                <select
                  aria-label="Время с"
                  value={filters.hourFrom ?? ""}
                  onChange={(event) => {
                    const from = event.target.value;
                    const choices = hourEnds(hours, Number(from));
                    const end = filters.hourTo && choices.includes(filters.hourTo) ? filters.hourTo : choices[0];
                    navigate({ hourFrom: from || null, hourTo: from ? String(end) : null }, true);
                  }}
                >
                  <option value="">С любого</option>
                  {filters.hourFrom !== null && !hours.includes(filters.hourFrom) &&
                    <option value={filters.hourFrom}>{formatHour(filters.hourFrom)}</option>}
                  {hours.map(hour => <option value={hour} key={hour}>{formatHour(hour)}</option>)}
                </select>
                <span>—</span>
                <select
                  aria-label="Время до"
                  value={filters.hourTo ?? ""}
                  disabled={filters.hourFrom === null}
                  onChange={(event) => navigate({ hourTo: event.target.value || null }, true)}
                >
                  <option value="">До любого</option>
                  {filters.hourTo !== null && !ends.includes(filters.hourTo) &&
                    <option value={filters.hourTo}>{formatHour(filters.hourTo)}</option>}
                  {ends.map(hour => <option value={hour} key={hour}>{formatHour(hour)}</option>)}
                </select>
              </div>
              {filters.hourTo !== null && filters.hourTo > 24 &&
                <small>Интервал через полночь. Дата и день недели определяются по чеку.</small>}
            </div>
            {hasDetailedFilters ? (
              <button
                type="button"
                className="analytics-reset-button"
                onClick={() => navigate({
                  location: null, terminal: null, employee: null, payment: null, provider: null, category: null,
                  product: null, weekday: null, hourFrom: null, hourTo: null
                })}
              >
                <RotateCcw size={16} />
                Сбросить фильтры
              </button>
            ) : null}
          </div>
        </details>

        {showSearch ? (
          <form
            className="analytics-search"
            onSubmit={(event) => {
              event.preventDefault();
              navigate({ search: String(new FormData(event.currentTarget).get("search") ?? "").trim() });
            }}
          >
            <input
              type="search"
              name="search"
              key={applied.search}
              defaultValue={applied.search}
              maxLength={120}
              placeholder="Чек, заказ, товар, сотрудник"
              aria-label="Поиск по продажам"
            />
            <button type="submit">Найти</button>
          </form>
        ) : null}

        {pending ? (
          <span className="analytics-filter-loading" role="status">
            <LoaderCircle size={17} className="animate-spin" />
            Обновляем
          </span>
        ) : null}
      </div>
      {hasDetailedFilters ? (
        <div className="analytics-active-filters" aria-label="Активные фильтры">
          {filters.categories.map((category) => (
            <button type="button" key={category} onClick={() => toggleRepeated("category", category, 5)}>
              {category}<X size={13} />
            </button>
          ))}
          {filters.weekdays.map((weekday) => (
            <button type="button" key={weekday} onClick={() => toggleRepeated("weekday", String(weekday))}>
              {weekdays.find(([value]) => value === weekday)?.[1]}<X size={13} />
            </button>
          ))}
          {filters.hourFrom !== null && filters.hourTo !== null ? (
            <button type="button" onClick={() => navigate({ hourFrom: null, hourTo: null })}>
              {formatHour(filters.hourFrom)}–{formatHour(filters.hourTo)}<X size={13} />
            </button>
          ) : null}
          {filters.location ? <FilterChip label={options.locations.find((item) => item.value === filters.location)?.label ?? "Точка"} onRemove={() => navigate({ location: null, terminal: null })} /> : null}
          {filters.terminal ? <FilterChip label={options.terminals.find((item) => item.value === filters.terminal)?.label ?? "Касса"} onRemove={() => navigate({ terminal: null })} /> : null}
          {filters.employee ? <FilterChip label={options.employees.find((item) => item.value === filters.employee)?.label ?? "Сотрудник"} onRemove={() => navigate({ employee: null })} /> : null}
          {filters.payment ? <FilterChip label={paymentMethodLabels[filters.payment] ?? "Способ оплаты"} onRemove={() => navigate({ payment: null })} /> : null}
          {filters.provider ? <FilterChip label={providerLabels[filters.provider] ?? "Провайдер"} onRemove={() => navigate({ provider: null })} /> : null}
          {filters.product ? <FilterChip label={options.products.find((item) => item.value === filters.product)?.label ?? "Товар"} onRemove={() => navigate({ product: null })} /> : null}
          <button type="button" className="analytics-active-reset" onClick={() => navigate({
            location: null, terminal: null, employee: null, payment: null, provider: null, category: null,
            product: null, weekday: null, hourFrom: null, hourTo: null
          })}>Сбросить всё</button>
        </div>
      ) : null}
    </div>
  );
}

function FilterChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return <button type="button" onClick={onRemove}>{label}<X size={13} /></button>;
}

function FilterSelect({
  label,
  value,
  options,
  onChange
}: {
  label: string;
  value: string | null;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string | null) => void;
}) {
  return (
    <label>
      <span>{label}</span>
      <select value={value ?? ""} onChange={(event) => onChange(event.target.value || null)}>
        <option value="">Все</option>
        {options.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
      </select>
    </label>
  );
}
