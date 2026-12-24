import { z } from "zod";
import { readMeasure, simpleStep, type Catalog, type MeasureStep } from "./assistant-plan";
import { validWindow } from "./assistant-periods";
import type { Reference } from "./assistant-calculations";

const state = z.strictObject({
  day: z.string().length(10),
  refs: z
    .array(
      z.strictObject({
        metric: z.string().max(80),
        key: z.string().max(240).nullable(),
        selection: z.enum(["all", "highest", "lowest", "focus", "named"]),
        operation: z.enum(["share", "divide", "subtract"]).optional(),
        base: z.string().max(80).optional(),
        span: z.strictObject({ from: z.string().length(10), to: z.string().length(10) })
      })
    )
    .max(8)
});

// Remember identifiers and periods only. Never accept financial values from a client.
export function readContext(token: string | null, day: string, catalog: Catalog): Reference[] {
  if (!token) return [];
  try {
    const context = state.parse(JSON.parse(token));
    if (context.day !== day) return [];
    return context.refs.filter(
      (ref) =>
        validWindow(ref.span, day) &&
        readMeasure(catalog, ref.metric) &&
        (ref.operation ? ref.base && readMeasure(catalog, ref.base) : ref.base === undefined)
    );
  } catch {
    return [];
  }
}
export function remember(day: string, refs: Reference[]) {
  return JSON.stringify({ day, refs: refs.slice(0, 8) });
}
export function contextTags(refs: Reference[]) {
  return refs.map(
    (ref) =>
      ref.metric +
      (ref.operation ? ":" + ref.operation + ":" + ref.base : "") +
      ":" +
      ref.selection +
      (ref.key && ref.key !== "all" ? ":focus" : "")
  );
}

export function asksPercentage(q: string) {
  return /^(?:(?:ну|и|а) )*(?:в процентах|в процентах сколько|сколько в процентах|в %|процент|какая маржа|маржа)[?!.]*$/i.test(
    q.trim()
  );
}

export function followUp(q: string, last?: Reference): MeasureStep | null {
  if (!last) return null;
  const text = q
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/^(?:ну |и |а )+/, "")
    .replace(/[?!.]+$/, "")
    .trim();
  const [table, field] = last.metric.split(".");
  const selected = last.key && last.key !== "all" ? "focus" : "all";
  if (asksPercentage(text) && !last.operation) {
    if (/маржа/.test(text) && ["menu", "categories", "finance", "channels", "locations"].includes(table))
      return simpleStep(table + ".margin", { selection: selected });
    const percent: Record<string, string> = {
      profit: "margin",
      unitProfit: "margin",
      operating: "operatingMargin",
      cost: "foodCost",
      unitCost: "foodCost",
      returningGuests: "returningShare",
      noShows: "noShowRate"
    };
    if (table === "menu" || table === "categories") {
      percent.sold = "soldShare";
      percent.revenue = "revenueShare";
    }
    if (Object.hasOwn(percent, field))
      return simpleStep(table + "." + percent[field], { selection: selected });
  }
  if (
    /^(?:сравни с прошлым периодом|сравни с предыдущим периодом|как изменилось|динамика|по сравнению с прошлым периодом)$/.test(
      text
    )
  )
    return simpleStep(last.metric, { selection: selected, operation: "compare" });
  if (/^(?:period_a|за period_a|на period_a|в period_a)$/.test(text))
    return simpleStep(last.metric, {
      selection: selected,
      period: "A",
      operation: last.operation ?? "value",
      base: last.base ?? "none"
    });
  if (!["menu", "categories"].includes(table)) return null;
  const next = [
    [/^(?:в рублях|деньгами|по валу|валовая прибыль)$/, "profit"],
    [/^(?:с (?:одной )?порции|прибыль с порции|на порцию)$/, "unitProfit"],
    [/^(?:сколько (?:его |ее )?(?:продали|порций|продано)|продажи в штуках)$/, "sold"],
    [/^(?:выручка|какая выручка)$/, "revenue"],
    [/^(?:себестоимость порции|какая себестоимость порции)$/, "unitCost"],
    [/^(?:вклад в валовую прибыль|доля в прибыли)$/, "profitShare"]
  ] as const;
  const match = next.find(([pattern]) => pattern.test(text.replace(/\s+(?:за |в |на )?period_a$/, "")));
  return match ? simpleStep(table + "." + match[1], { selection: selected }) : null;
}

export function suggestions(ref?: Reference) {
  if (!ref) return [];
  const [table, field] = ref.metric.split(".");
  const picks: string[] = [];
  if (["menu", "categories"].includes(table) && ref.key && !ref.operation) {
    if (["profit", "unitProfit", "revenue", "sold", "cost", "unitCost"].includes(field))
      picks.push("А в процентах?");
    if (field !== "unitProfit") picks.push("А с порции?");
    if (field !== "sold") picks.push("Сколько продали?");
  }
  if (table !== "stock") picks.push("Сравни с прошлым периодом");
  return picks.slice(0, 3);
}
