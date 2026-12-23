export type MenuRow = {
  key: string;
  name: string;
  category: string;
  sold: number;
  orders: number;
  revenue: number;
  saleRevenue: number | null;
  profit: number | null;
  unitProfit: number | null;
  estimated: boolean;
  minutes: number | null;
  timed: number;
  trend: { date: string; sold: number; price: number | null; cost: number | null }[];
  pairs: { name: string; orders: number }[];
};

export const segments = {
  star: { name: "Звёзды", advice: "Сохраните наличие и заметное место в меню." },
  volume: {
    name: "Рабочие лошадки",
    advice: "Проверьте расход дорогих ингредиентов и смоделируйте изменение цены."
  },
  hidden: {
    name: "Скрытый потенциал",
    advice: "Попробуйте переставить блюдо выше в меню или предложить его в паре."
  },
  review: {
    name: "На пересмотр",
    advice: "Сверьте дни доступности, состав и спрос перед решением о выводе."
  },
  unknown: {
    name: "Без оценки",
    advice:
      "Проверьте сопоставление, техкарту и цены ингредиентов. Для сравнения нужны продажи минимум двух блюд."
  }
};
export type Segment = keyof typeof segments;

export function menuMatrix(rows: MenuRow[], category: string) {
  const selected = rows.filter((r) => !category || r.category === category);
  const eligible = selected.filter((r) => r.sold > 0 && r.unitProfit !== null && r.profit !== null);
  const count = eligible.reduce((sum, r) => sum + r.sold, 0);
  const mean = count > 0 ? eligible.reduce((sum, r) => sum + r.sold * r.unitProfit!, 0) / count : 0;
  const cutoff = eligible.length ? (0.7 * count) / eligible.length : 0;
  const total = selected.reduce((sum, r) => sum + (r.profit ?? 0), 0);
  const items = selected.map((row) => {
    const { sold, unitProfit, profit, minutes } = row;
    const segment: Segment =
      eligible.length < 2 || unitProfit === null || profit === null || sold <= 0
        ? "unknown"
        : sold >= cutoff
          ? unitProfit >= mean
            ? "star"
            : "volume"
          : unitProfit >= mean
            ? "hidden"
            : "review";
    return {
      ...row,
      segment,
      share: total > 0 && profit !== null ? (100 * profit) / total : null,
      profitPerMinute: minutes && unitProfit !== null && row.timed >= 3 ? unitProfit / minutes : null
    };
  });
  return { items, total, mean, cutoff, comparable: eligible.length };
}
