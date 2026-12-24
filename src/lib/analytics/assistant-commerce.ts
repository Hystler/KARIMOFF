import "server-only";
import type { DatasetSpec, DatasetRows } from "./assistant-dataset";
import { getChannelLabel } from "./channels";
import { loadMenu } from "./menu-report";
import type { MenuRow } from "./menu-math";
import { financialInputs, loadTrade, type ChannelLedger } from "./trade";
import { incomeStatement, reportCosts, summarizeTrade, type Totals } from "./trade-math";
import type { ReportInput } from "./workspace";

function measure(label: string, unit: DatasetSpec["measures"][string]["unit"], formula: string) {
  return { label, unit, formula };
}

const goods = {
  cost: measure("Себестоимость", "rub", "Стоимость проданных позиций за вычетом возвращённых."),
  foodCost: measure("Фудкост", "percent", "Себестоимость / выручка позиций × 100."),
  profit: measure(
    "Валовая прибыль",
    "rub",
    "Выручка позиций после скидок и возвратов минус себестоимость, без доставки."
  ),
  margin: measure("Маржа", "percent", "Валовая прибыль / выручка позиций × 100.")
};

const sales = {
  revenue: measure("Выручка", "rub", "Сумма по чекам с учётом скидок, доставки и возвратов."),
  itemRevenue: measure("Выручка блюд", "rub", "Сумма по позициям после скидок и возвратов."),
  orders: measure("Количество заказов", "count", "Количество чеков продажи, без отдельных чеков возврата."),
  averageCheck: measure("Средний чек", "rub", "Продажи после скидок до возвратов / количество продаж."),
  refunds: measure("Сумма возвратов", "rub", "Возвращённые суммы, уже вычтенные из выручки."),
  returned: measure("Количество возвратов", "count", "Число операций с положительной суммой возврата."),
  discounts: measure("Сумма скидок", "rub", "Скидки в чеках продаж при наличии полной разбивки."),
  discounted: measure(
    "Заказы со скидкой",
    "count",
    "Чеки продаж со скидкой больше нуля при полной разбивке."
  ),
  deliveries: measure("Заказы с доставкой", "count", "Продажи с указанным типом заказа «доставка»."),
  deliveryFees: measure(
    "Плата за доставку",
    "rub",
    "Оплаченная доставка в пределах суммы чека сверх стоимости позиций."
  ),
  profitPerOrder: measure(
    "Валовая прибыль с заказа",
    "rub",
    "Валовая прибыль блюд за период / количество продаж."
  ),
  coverage: measure(
    "Покрытие себестоимости",
    "percent",
    "Доля абсолютного оборота позиций с известной себестоимостью."
  ),
  ...goods
};

const dishes = {
  revenue: measure("Выручка", "rub", "Выручка позиций после скидок и возвратов."),
  sold: measure("Продано порций", "count", "Количество проданных порций до возвратов."),
  price: measure("Средняя цена порции", "rub", "Сумма продаж после скидок до возвратов / проданные порции."),
  unitProfit: measure(
    "Прибыль с порции",
    "rub",
    "Валовая прибыль по продажам до возвратов / проданные порции."
  ),
  unitCost: measure("Себестоимость порции", "rub", "Средняя цена порции минус прибыль с порции."),
  soldShare: measure("Доля продаж в штуках", "percent", "Проданные порции / все проданные порции × 100."),
  revenueShare: measure("Доля выручки", "percent", "Выручка позиций / выручка всего меню × 100."),
  profitShare: measure(
    "Доля валовой прибыли",
    "percent",
    "Валовая прибыль позиций / валовая прибыль всего меню × 100."
  ),
  ...goods
};

export const commerce = {
  finance: {
    label: "Финансы сети",
    path: "/admin/analytics/profit",
    measures: {
      ...sales,
      profitWithDelivery: measure(
        "Валовая прибыль с доставкой",
        "rub",
        "Валовая прибыль блюд плюс плата за доставку."
      ),
      operating: measure(
        "Операционная прибыль",
        "rub",
        "Валовая прибыль с доставкой за вычетом операционных расходов."
      ),
      operatingMargin: measure(
        "Операционная рентабельность",
        "percent",
        "Операционная прибыль / выручка блюд и доставки × 100."
      ),
      expenses: measure(
        "Операционные расходы",
        "rub",
        "Постоянные расходы, комиссии, налоги, курьеры и упаковка без себестоимости блюд."
      ),
      fixedOpex: measure(
        "Постоянные расходы",
        "rub",
        "Аренда, зарплаты, коммунальные платежи, маркетинг и прочие расходы за период."
      ),
      commissions: measure(
        "Комиссии и налоги",
        "rub",
        "Эквайринг, налоги, роялти и прочие процентные расходы."
      ),
      rent: measure("Аренда", "rub", "Месячная аренда × дни периода / 30,4375."),
      payroll: measure("Фонд оплаты труда", "rub", "Месячный фонд оплаты труда × дни периода / 30,4375."),
      utilities: measure(
        "Коммунальные расходы",
        "rub",
        "Месячные коммунальные расходы × дни периода / 30,4375."
      ),
      marketing: measure("Маркетинг", "rub", "Месячный бюджет маркетинга × дни периода / 30,4375."),
      other: measure("Прочие постоянные расходы", "rub", "Месячные прочие расходы × дни периода / 30,4375."),
      tax: measure("Налоги", "rub", "Выручка блюд и доставки × ставка налога."),
      acquiring: measure("Эквайринг", "rub", "Сумма эквайринга кассы и сайта по ставкам заведения."),
      breakEven: measure(
        "Порог безубыточности",
        "rub",
        "Постоянные расходы / доля выручки после себестоимости и переменных расходов."
      )
    }
  },
  channels: { label: "Каналы продаж", path: "/admin/analytics/profit", measures: sales },
  locations: { label: "Точки продаж", path: "/admin/analytics/profit", measures: sales },
  menu: {
    label: "Блюда",
    path: "/admin/analytics/menu",
    measures: {
      ...dishes,
      orders: measure("Заказы с блюдом", "count", "Число разных чеков продажи с позицией."),
      minutes: measure(
        "Время приготовления",
        "minutes",
        "Медиана времени от начала приготовления до готовности по продажам."
      )
    }
  },
  categories: { label: "Категории меню", path: "/admin/analytics/menu", measures: dishes }
} satisfies Record<string, DatasetSpec>;

function ratio(value: number | null, base: number) {
  return value !== null && base > 0 ? value / base : null;
}

function percent(value: number | null, base: number | null) {
  return base !== null && base > 0 && value !== null ? (100 * value) / base : null;
}

function itemValues(revenue: number, profit: number | null) {
  const cost = profit === null ? null : revenue - profit;
  return { profit, cost, margin: percent(profit, revenue), foodCost: percent(cost, revenue) };
}

function menuRows(rows: MenuRow[], categories: boolean): DatasetRows {
  const groups = new Map<string, MenuRow[]>();
  for (const row of rows) {
    const key = categories ? row.category : row.key;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  const sum = (items: MenuRow[], field: "sold" | "revenue" | "profit" | "saleRevenue") =>
    items.reduce((total, row) => total + (row[field] ?? 0), 0);
  const soldTotal = sum(rows, "sold");
  const revenueTotal = sum(rows, "revenue");
  const profitTotal = rows.every((r) => r.profit !== null) ? sum(rows, "profit") : null;
  return {
    rows: Array.from(groups, ([key, items]) => {
      const sold = sum(items, "sold");
      const revenue = sum(items, "revenue");
      const profit = items.every((r) => r.profit !== null) ? sum(items, "profit") : null;
      // Returns change the period result. Portion economics only use sales.
      const sales = items.filter((r) => r.sold > 0);
      const price = sales.every((r) => r.saleRevenue !== null)
        ? ratio(sum(sales, "saleRevenue"), sold)
        : null;
      const unitProfit = sales.every((r) => r.unitProfit !== null)
        ? ratio(
            sales.reduce((total, r) => total + r.sold * r.unitProfit!, 0),
            sold
          )
        : null;
      return {
        key,
        name: categories ? key : items[0].name,
        estimated: items.some((r) => r.estimated),
        values: {
          revenue,
          sold,
          price,
          unitProfit,
          unitCost: price !== null && unitProfit !== null ? price - unitProfit : null,
          soldShare: percent(sold, soldTotal),
          revenueShare: percent(revenue, revenueTotal),
          profitShare: percent(profit, profitTotal),
          ...itemValues(revenue, profit),
          ...(categories ? {} : { orders: items[0].orders, minutes: items[0].minutes })
        }
      };
    })
  };
}

function salesRow(key: string, name: string, t: Totals) {
  const profit = t.missing ? null : t.gross;
  const discountsKnown = t.sales > 0 && t.discountKnown === t.sales;
  return {
    key,
    name,
    estimated: t.estimated > 0,
    values: {
      revenue: t.revenue,
      itemRevenue: t.itemRevenue,
      orders: t.sales,
      averageCheck: ratio(t.revenue + t.refunds, t.sales),
      refunds: t.refunds,
      returned: t.returned,
      discounts: discountsKnown ? t.discounts : null,
      discounted: discountsKnown ? t.discounted : null,
      deliveries: t.deliveries,
      deliveryFees: t.deliveryFees,
      profitPerOrder: ratio(profit, t.sales),
      coverage: t.turnover > 0 ? t.coverage : null,
      ...itemValues(t.itemRevenue, profit)
    }
  };
}

async function finance(input: ReportInput): Promise<DatasetRows> {
  const { channels, totals, expenses } = await financialInputs(input);
  if (!channels.length) return { rows: [] };
  const row = salesRow("all", "Все точки", totals);
  const result = expenses ? incomeStatement(totals, reportCosts(expenses)) : null;
  const operating = totals.missing ? null : (result?.operating ?? null);
  const recognized = totals.covered + totals.deliveryFees;
  return {
    rows: [
      {
        ...row,
        values: {
          ...row.values,
          profitWithDelivery: totals.missing ? null : totals.gross + totals.deliveryFees,
          operating,
          operatingMargin: percent(operating, recognized),
          expenses: result ? result.fixedOpex + result.commissions + result.courier + result.packaging : null,
          fixedOpex: result?.fixedOpex ?? null,
          commissions: result?.commissions ?? null,
          rent: expenses?.rent ?? null,
          payroll: expenses?.payroll ?? null,
          utilities: expenses?.utilities ?? null,
          marketing: expenses?.marketing ?? null,
          other: expenses?.other ?? null,
          tax: result?.tax ?? null,
          acquiring: result ? result.posAcquiring + result.webAcquiring : null,
          breakEven: !totals.missing && result && result.fixedOpex > 0 ? result.breakEven : null
        }
      }
    ],
    notes: Object.fromEntries(
      Object.keys(commerce.finance.measures).map((field) => {
        const notes: string[] = [];
        if (!Object.hasOwn(sales, field) && field !== "profitWithDelivery")
          notes.push(
            expenses
              ? "Расходы рассчитаны по текущим настройкам заведения за дни периода."
              : "Настройки расходов недоступны."
          );
        if (
          totals.missing &&
          (Object.hasOwn(goods, field) ||
            ["profitPerOrder", "profitWithDelivery", "operating", "operatingMargin", "breakEven"].includes(
              field
            ))
        )
          notes.push("Для части продаж или возвратов нет себестоимости.");
        if (totals.discountKnown < totals.sales && ["discounts", "discounted"].includes(field))
          notes.push("Часть чеков без разбивки скидок.");
        return [field, notes.join(" ")];
      })
    )
  };
}

export async function loadCommerce(dataset: keyof typeof commerce, input: ReportInput): Promise<DatasetRows> {
  if (
    input.scope.locationIds !== null ||
    !["owner", "admin"].includes(input.scope.role) ||
    input.filters.location
  )
    throw new Error("owner_briefing_denied");
  if (dataset === "menu" || dataset === "categories")
    return menuRows((await loadMenu(input)).rows, dataset === "categories");
  if (dataset === "finance") return finance(input);
  if (dataset === "channels") {
    const channels = await loadTrade(input);
    return {
      rows: channels.map((c) => salesRow(c.channel, getChannelLabel(c.channel), summarizeTrade([c])))
    };
  }
  const locations = new Map<string, { name: string; channels: ChannelLedger[] }>();
  for (const row of await loadTrade(input, true)) {
    if (!row.locationId) continue;
    const point = locations.get(row.locationId);
    if (point) point.channels.push(row);
    else locations.set(row.locationId, { name: row.locationName, channels: [row] });
  }
  return {
    rows: Array.from(locations, ([key, point]) => salesRow(key, point.name, summarizeTrade(point.channels))),
    note: "Общие расходы сети между точками не распределены."
  };
}
