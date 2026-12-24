import "server-only";

import { formatPercent, formatRub } from "@/lib/format";
import { getPostgresSql } from "@/lib/postgres/server";
import type { AssistantAnswer } from "./advisor";
import { addCalendarDays, startOfZonedDay } from "./periods";
import type { AnalyticsScope } from "./types";

const sampleSize = 12;
const maxAgeDays = 2;
const confidenceZ = 1.959963984540054;
const displayDate = new Intl.DateTimeFormat("ru-RU", {
  dateStyle: "short",
  timeZone: "Europe/Moscow"
});

function formatDay(day: string) {
  return displayDate.format(startOfZonedDay(day));
}

function wilson95(hits: number, count: number) {
  const frequency = hits / count;
  const zSquared = confidenceZ ** 2;
  const denominator = 1 + zSquared / count;
  const center = (frequency + zSquared / (2 * count)) / denominator;
  const margin =
    (confidenceZ * Math.sqrt((frequency * (1 - frequency)) / count + zSquared / (4 * count ** 2))) /
    denominator;

  return [hits === 0 ? 0 : (center - margin) * 100, hits === count ? 100 : (center + margin) * 100] as const;
}

type DailyRevenueRow = { day: string; revenue: number | null };

export async function revenueProbability(
  scope: AnalyticsScope,
  today: string,
  threshold: number | null
): Promise<AssistantAnswer> {
  if (scope.locationIds !== null || (scope.role !== "owner" && scope.role !== "admin")) {
    throw new Error("owner_briefing_denied");
  }

  const tomorrow = addCalendarDays(today, 1);
  const comparisonDay = addCalendarDays(tomorrow, -7);
  const firstWeek = threshold === null ? 2 : 1;
  const sampleDays = Array.from({ length: sampleSize }, (_, index) =>
    addCalendarDays(tomorrow, -7 * (firstWeek + index))
  );
  const latest = sampleDays[0];
  const earliest = sampleDays[sampleDays.length - 1];
  const recentCutoff = addCalendarDays(today, -maxAgeDays);
  const periodRows = [
    { label: "Дата прогноза", value: formatDay(tomorrow) },
    { label: "Период выборки", value: `${formatDay(earliest)} — ${formatDay(latest)} (МСК)` }
  ];
  const links = [
    {
      label: "Сверить продажи по дням",
      href: "/admin/analytics?period=custom&from=" + earliest + "&to=" + addCalendarDays(today, -1)
    }
  ];
  const unavailable = (body: string, rows = periodRows): AssistantAnswer => ({
    title: "Вероятность пока не оценить",
    body,
    links,
    rows
  });

  if (threshold !== null && (!Number.isFinite(threshold) || threshold <= 0 || threshold > 1_000_000_000)) {
    return unavailable("Укажите положительный порог до 1 млрд рублей.");
  }

  const days = await getPostgresSql().begin(async (sql) => {
    await sql.unsafe("set transaction read only");
    await sql.unsafe("set local statement_timeout = '8s'");
    return sql.unsafe<DailyRevenueRow[]>(
      `
      select (s.analytics_at at time zone 'Europe/Moscow')::date::text as day,
        sum(s.net_revenue)::float8 as revenue
      from public.canonical_analytics_sales s
      where s.analytics_included = true
        and s.analytics_at >= $1::timestamptz
        and s.analytics_at < $2::timestamptz
      group by 1
      order by 1 desc
    `,
      [startOfZonedDay(earliest).toISOString(), startOfZonedDay(today).toISOString()]
    );
  });

  const revenueByDay = new Map<string, number>();
  for (const { day, revenue } of days) {
    if (revenue !== null && Number.isFinite(revenue)) revenueByDay.set(day, revenue);
  }
  const latestRecordedDay = revenueByDay.keys().next().value;
  const coverageRows = [
    ...periodRows,
    {
      label: "Последний день с данными",
      value: latestRecordedDay ? formatDay(latestRecordedDay) : "Нет данных"
    }
  ];

  if (!latestRecordedDay || latestRecordedDay < recentCutoff) {
    return unavailable(
      "Для оценки нужны данные хотя бы за один из двух последних завершённых дней. Проверьте загрузку продаж.",
      coverageRows
    );
  }

  const target = threshold ?? revenueByDay.get(comparisonDay);
  if (target === undefined) {
    return unavailable(
      `За ${formatDay(comparisonDay)} нет выручки в аналитике. Укажите сумму порога в рублях.`,
      coverageRows
    );
  }

  const sample = sampleDays
    .map((day) => revenueByDay.get(day))
    .filter((revenue): revenue is number => revenue !== undefined);
  if (sample.length !== sampleSize) {
    return unavailable(
      "Для оценки нужны данные за все 12 сопоставимых дней. Брать более старые дни взамен пропусков может исказить оценку.",
      [...coverageRows, { label: "Дней с данными", value: `${sample.length} из ${sampleSize}` }]
    );
  }

  const hits = sample.filter((revenue) => revenue > target).length;
  const estimate = (hits / sample.length) * 100;
  const [lower, upper] = wilson95(hits, sample.length);
  const targetLabel = formatRub(target, 2);

  const weekday = new Intl.DateTimeFormat("ru-RU", { weekday: "long", timeZone: "Europe/Moscow" }).format(
    startOfZonedDay(tomorrow)
  );
  return {
    title: `Выручка превышала ${targetLabel} в ${formatPercent(estimate)} случаев`,
    links,
    observations: sample.map((revenue, i) => ({
      day: formatDay(sampleDays[i]),
      revenue,
      exceeded: revenue > target
    })),
    body:
      `Завтра — ${weekday}. ` +
      (threshold === null
        ? `Порог — чистая выручка за такой же день прошлой недели (${formatDay(comparisonDay)}). Этот день задаёт порог, а в выборку входят 12 более ранних дат.`
        : "Берём 12 предыдущих таких же дней недели. Учитываем только выручку строго выше порога."),
    rows: [
      ...coverageRows,
      { label: "Порог чистой выручки", value: targetLabel },
      { label: "Дней выше порога", value: `${hits} из ${sample.length}` },
      { label: "Оценка по истории", value: formatPercent(estimate) },
      { label: "95%-й интервал Уилсона", value: `${formatPercent(lower)} — ${formatPercent(upper)}` }
    ],
    note: "Процент показывает частоту за прошлые недели. Завтрашний результат может отличаться из-за акций и праздников. Интервал предполагает, что дни сопоставимы и независимы. Даже если продажи за день есть, часть чеков может ещё не загрузиться."
  };
}
