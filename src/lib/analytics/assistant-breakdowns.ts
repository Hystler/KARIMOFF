import "server-only";

import { getInventoryCards, type InventoryCard } from "@/lib/inventory";
import { getPostgresSql } from "@/lib/postgres/server";
import type { DatasetRows, DatasetSpec } from "./assistant-dataset";
import { buildSalesWhere } from "./query";
import { getSaleFoodCostSql } from "./sale-food-cost";
import type { ReportInput } from "./workspace";

function measure(label: string, unit: DatasetSpec["measures"][string]["unit"], formula: string) {
  return { label, unit, formula };
}

const sales = {
  revenue: measure("Выручка", "rub", "Сумма по чекам с учётом скидок, доставки и возвратов."),
  orders: measure("Количество заказов", "count", "Чеки продаж без отдельных чеков возврата."),
  averageCheck: measure("Средний чек", "rub", "Продажи после скидок до возвратов / число чеков продаж."),
  refunds: measure("Сумма возвратов", "rub", "Сумма возвратов, уже вычтенная из выручки."),
  cost: measure("Себестоимость", "rub", "Стоимость проданных позиций за вычетом возвращённых."),
  profit: measure("Валовая прибыль", "rub", "Выручка позиций без доставки за вычетом себестоимости.")
};

export const breakdowns = {
  daily: {
    label: "Продажи по календарным датам",
    path: "/admin/analytics",
    measures: sales
  },
  weekdays: {
    label: "Продажи по дням недели",
    path: "/admin/analytics",
    measures: {
      ...sales,
      days: measure("Дни с операциями", "count", "Число разных дат с продажами или возвратами."),
      revenuePerDay: measure("Средняя выручка за день", "rub", "Выручка / дни с операциями."),
      ordersPerDay: measure("Среднее число заказов за день", "number", "Заказы / дни с операциями."),
      costPerDay: measure("Средняя себестоимость за день", "rub", "Себестоимость / дни с операциями."),
      profitPerDay: measure("Средняя валовая прибыль за день", "rub", "Валовая прибыль / дни с операциями.")
    }
  },
  inventory: {
    label: "Остатки по ингредиентам",
    path: "/admin/inventory",
    period: "current",
    measures: {
      stockValue: measure("Стоимость остатка", "rub", "Текущий остаток × учётная цена ингредиента."),
      shortageValue: measure(
        "Стоимость пополнения до минимума",
        "rub",
        "Нехватка × учётная цена ингредиента."
      ),
      stockKg: measure("Остаток в кг", "kg", "Текущий остаток в граммах / 1 000."),
      minimumKg: measure("Минимум в кг", "kg", "Минимальный запас в граммах / 1 000."),
      shortageKg: measure("Нехватка в кг", "kg", "Сколько килограммов не хватает до минимума, от нуля."),
      pricePerKg: measure("Цена за кг", "rub", "Учётная цена грамма × 1 000."),
      stockLiter: measure("Остаток в литрах", "liter", "Текущий остаток в миллилитрах / 1 000."),
      minimumLiter: measure("Минимум в литрах", "liter", "Минимальный запас в миллилитрах / 1 000."),
      shortageLiter: measure("Нехватка в литрах", "liter", "Сколько литров не хватает до минимума, от нуля."),
      pricePerLiter: measure("Цена за литр", "rub", "Учётная цена миллилитра × 1 000."),
      stockPiece: measure("Остаток в штуках", "pcs", "Текущий остаток в штуках."),
      minimumPiece: measure("Минимум в штуках", "pcs", "Минимальный запас в штуках."),
      shortagePiece: measure("Нехватка в штуках", "pcs", "Сколько штук не хватает до минимума, от нуля."),
      pricePerPiece: measure("Цена за штуку", "rub", "Учётная цена одной штуки.")
    }
  }
} satisfies Record<string, DatasetSpec>;

const weekdayNames = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"];
const dateFormat = new Intl.DateTimeFormat("ru-RU", { dateStyle: "long", timeZone: "UTC" });

type SalesGroup = {
  key: string;
  days: number;
  revenue: number;
  orders: number;
  refunds: number;
  cost: number | null;
  profit: number | null;
  estimated: boolean;
};

async function salesByDate(input: ReportInput, byWeekday: boolean): Promise<DatasetRows> {
  const { filters, range, scope } = input;
  const where = buildSalesWhere(filters, range, scope, { includedOnly: true, includeItemFilters: false });
  const cost = getSaleFoodCostSql(filters.foodCostBasis);
  const group = byWeekday ? "extract(isodow from s.day)::int" : "to_char(s.day, 'YYYY-MM-DD')";
  const groups = await getPostgresSql().unsafe<SalesGroup[]>(
    `
    with ${cost.cte}, picked as materialized (
      select s.sale_id, (s.analytics_at at time zone 'Europe/Moscow')::date as day,
        s.sale_count_eligible, s.net_revenue, s.refund_amount
      from public.canonical_analytics_sales s where ${where.text}
    ), items as (
      select i.sale_id, sum(i.net_revenue) as amount,
        sum(i.net_quantity * product_cost.unit_food_cost) as cost,
        bool_and(coalesce(product_cost.is_complete, false)) as complete,
        bool_or(product_cost.cost_basis = 'estimate') as estimated
      from public.analytics_sale_items i join picked s using (sale_id)
      ${cost.join}
      group by i.sale_id
    )
    select ${group}::text as key, count(distinct s.day)::int as days,
      sum(s.net_revenue)::float8 as revenue,
      count(*) filter (where s.sale_count_eligible)::int as orders,
      coalesce(sum(s.refund_amount), 0)::float8 as refunds,
      case when bool_and(coalesce(i.complete, false)) then sum(i.cost)::float8 end as cost,
      case when bool_and(coalesce(i.complete, false)) then sum(i.amount - i.cost)::float8 end as profit,
      coalesce(bool_or(i.estimated), false) as estimated
    from picked s left join items i using (sale_id)
    group by 1 order by 1`,
    where.values as never[]
  );
  return {
    rows: groups.map(({ key, days, revenue, orders, refunds, cost, profit, estimated }) => {
      const values = {
        revenue,
        orders,
        refunds,
        cost,
        profit,
        averageCheck: orders > 0 ? (revenue + refunds) / orders : null
      };
      if (!byWeekday) return { key, name: dateFormat.format(new Date(key)), estimated, values };
      return {
        key,
        name: weekdayNames[Number(key) - 1],
        estimated,
        values: {
          ...values,
          days,
          revenuePerDay: revenue / days,
          ordersPerDay: orders / days,
          costPerDay: cost === null ? null : cost / days,
          profitPerDay: profit === null ? null : profit / days
        }
      };
    }),
    note: "Даты по Москве. Учтены только дни с зарегистрированными продажами или возвратами.",
    notes: {
      cost: "Для части позиций неизвестна себестоимость.",
      profit: "Для части позиций неизвестна себестоимость.",
      averageCheck: "Для расчёта среднего чека нужны чеки продаж."
    }
  };
}

const units = { g: "Kg", ml: "Liter", pcs: "Piece" };

function ingredientRow({ ingredient, item, stock_value }: InventoryCard) {
  const unit = units[ingredient.unit];
  const scale = ingredient.unit === "pcs" ? 1 : 1000;
  const price = ingredient.cost_per_unit > 0 ? ingredient.cost_per_unit : null;
  const values: Record<string, number | null> = {};
  for (const field of Object.keys(breakdowns.inventory.measures)) values[field] = null;
  if (price !== null) values["pricePer" + unit] = price * scale;
  if (item && item.unit === ingredient.unit) {
    const shortage = Math.max(0, item.min_quantity - item.current_quantity);
    values["stock" + unit] = item.current_quantity / scale;
    values["minimum" + unit] = item.min_quantity / scale;
    values["shortage" + unit] = shortage / scale;
    values.stockValue = price !== null ? stock_value : null;
    values.shortageValue = price !== null ? shortage * price : null;
  }
  return { key: ingredient.id, name: ingredient.name, values };
}

export async function loadBreakdown(
  dataset: keyof typeof breakdowns,
  input: ReportInput
): Promise<DatasetRows> {
  const { scope, filters } = input;
  if ((scope.role !== "owner" && scope.role !== "admin") || scope.locationIds !== null || filters.location) {
    return { rows: [], note: "Для отчёта нужен доступ ко всей сети." };
  }
  if (dataset !== "inventory") return salesByDate(input, dataset === "weekdays");
  const { cards, error, notConfigured } = await getInventoryCards();
  if (error || notConfigured) return { rows: [], note: "Остатки склада сейчас недоступны." };
  return {
    rows: cards.map(ingredientRow),
    note: "Текущие остатки общего склада сети. Для оценки стоимости нужны карточка и учётная цена в той же единице."
  };
}
