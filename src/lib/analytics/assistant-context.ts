import { z } from "zod";
import { readMeasure, simpleStep, type Catalog, type MeasureStep } from "./assistant-plan";
import { validWindow } from "./assistant-periods";
import type { IngredientScenario } from "./advisor";
import type { Reference } from "./assistant-calculations";

const ingredientId = z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
const calculation = {
  operation: z.enum(["share", "divide", "subtract"]).optional(),
  base: z.string().max(80).optional(),
  condition: z
    .strictObject({
      field: z.string().max(80),
      op: z.enum(["gt", "gte", "lt", "lte", "eq"]),
      value: z.number().finite().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER)
    })
    .optional(),
  parameters: z
    .record(
      z.string().regex(/^VALUE_[A-L]$/),
      z.strictObject({
        value: z.number().finite().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER),
        kind: z.enum(["money", "percent"])
      })
    )
    .optional(),
  tokens: z.array(z.string().max(80)).min(3).max(11).optional()
};
const pendingIngredient = z.strictObject({
  task: z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("ingredient"),
      percent: z
        .number()
        .min(-90)
        .max(500)
        .refine((n) => n !== 0),
      mode: z.literal("loss").optional()
    }),
    z.strictObject({ kind: z.literal("stock"), horizon: z.number().int().min(1).max(7) }),
    z.strictObject({
      kind: z.literal("inventory"),
      ...calculation,
      metric: z
        .string()
        .regex(/^inventory\.[a-zA-Z]+$/)
        .max(80)
    })
  ]),
  candidates: z.array(ingredientId).max(6)
});
export type PendingIngredient = z.infer<typeof pendingIngredient>;

const state = z.strictObject({
  pending: pendingIngredient.optional(),
  day: z.string().length(10),
  scenario: z
    .strictObject({
      kind: z.literal("ingredient"),
      ingredient: ingredientId,
      percent: z.number().min(-90).max(500),
      mode: z.literal("loss").optional()
    })
    .optional(),
  refs: z
    .array(
      z.strictObject({
        metric: z.string().max(80),
        key: z.string().max(240).nullable(),
        selection: z.enum(["all", "highest", "lowest", "focus", "named"]),
        menuReport: z.enum(["menu", "total", "rate", "unit"]).optional(),
        limit: z.number().int().min(1).max(10).optional(),
        ...calculation,
        span: z.strictObject({
          from: z.string().length(10),
          to: z.string().length(10),
          months: z.number().int().min(1).max(12).optional()
        })
      })
    )
    .max(8)
});

// Only store report references or explicit scenario inputs. Never trust a calculated value.
type DialogContext = { refs: Reference[]; scenario?: IngredientScenario; pending?: PendingIngredient };
export function readContext(token: string | null, day: string, catalog: Catalog): DialogContext {
  const empty: DialogContext = { refs: [] };
  if (!token) return empty;
  try {
    const context = state.parse(JSON.parse(token));
    if (context.day !== day) return empty;
    const validCalculation = (ref: Omit<Reference, "selection" | "key" | "span">) =>
      readMeasure(catalog, ref.metric) &&
      (!ref.condition || readMeasure(catalog, ref.condition.field)) &&
      (!ref.tokens ||
        ref.tokens.every(
          (token) =>
            readMeasure(catalog, token) ||
            (ref.parameters && Object.hasOwn(ref.parameters, token)) ||
            ["add", "subtract", "divide", "multiply", "share"].includes(token)
        )) &&
      (ref.operation ? ref.base && readMeasure(catalog, ref.base) : ref.base === undefined);
    const refs = context.refs.filter((ref) => validWindow(ref.span, day) && validCalculation(ref));
    const pending = context.pending;
    if (
      pending?.task.kind === "inventory" &&
      (!validCalculation(pending.task) ||
        (pending.task.tokens && !pending.task.tokens.includes(pending.task.metric)))
    )
      return empty;
    return { refs, scenario: context.scenario, pending };
  } catch {
    return empty;
  }
}
export function remember(
  day: string,
  refs: Reference[],
  scenario?: IngredientScenario,
  pending?: PendingIngredient
) {
  const kept = refs.slice(0, 8);
  const encode = () => JSON.stringify({ day, refs: kept, scenario, pending });
  while (kept.length > 1 && encode().length > 8192) kept.pop();
  return encode();
}

export function conversationalText(text: string) {
  return text
    .trim()
    .replace(/\s+/g, " ")
    .replace(
      /^(?:(?:ну|и|а|ок|ok|окей|ладно|хорошо|понял[ао]?|тогда|теперь|давай|спасибо|пожалуйста)[\s,.!–—-]+)+/i,
      ""
    )
    .replace(/[, ]+пожалуйста$/i, "")
    .trim();
}
export function contextTags(refs: Reference[]) {
  return refs.map(
    (ref) =>
      (ref.tokens?.map((t) => ref.parameters?.[t]?.kind ?? t).join(" ") ?? ref.metric) +
      (ref.operation ? ":" + ref.operation + ":" + ref.base : "") +
      ":" +
      ref.selection +
      (ref.key && ref.key !== "all" ? ":focus" : "") +
      (ref.condition ? ":filter:" + ref.condition.field + ":" + ref.condition.op : "") +
      (ref.menuReport === "menu" ? ":menu_review" : "")
  );
}

export function asksPercentage(q: string) {
  return /^(?:(?:ну|и|а) )*(?:в процентах|в процентах сколько|сколько в процентах|в %|процент|какая маржа|маржа)[?!.]*$/i.test(
    q.trim()
  );
}

// Drop conversational filler only for short metric lookups. Explicit names,
// filters, modifiers and compound questions must still reach the planner.
function metricTerm(text: string) {
  return text
    .replace(/,/g, " ")
    .replace(/(?:^|\s)(?:(?:за|на|в) )?period_a(?=\s|$)/, " ")
    .replace(
      /(?:^|\s)(?:како[йе]|какая|каков[ао]?|покажи|скажи|там|тут|получается|получился|составляет|у него|у нее|у этого блюда|по нему|по ней|по этому блюду)(?=\s|$)/g,
      " "
    )
    .replace(/\s+/g, " ")
    .trim();
}

export function followUp(q: string, last?: Reference): MeasureStep | null {
  if (!last) return null;
  const text = conversationalText(q)
    .toLowerCase()
    .replaceAll("ё", "е")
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
      foodCost: "foodCost",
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
  if (/^(?:покажи |посчитай |посмотри |если )?(?:(?:за|на|в) )?period_a$/.test(text))
    return simpleStep(last.metric, {
      selection: last.selection === "highest" || last.selection === "lowest" ? last.selection : selected,
      period: "A",
      operation: last.operation ?? "value",
      base: last.base ?? "none"
    });
  if (
    selected === "focus" &&
    /^(?:по нему|у него|по этой позиции|по этому блюду) (?:(?:за|на|в) )?period_a$/.test(text)
  )
    return simpleStep(last.metric, { selection: selected });
  if (!["menu", "categories"].includes(table) || selected !== "focus") return null;
  const term = metricTerm(text);
  const cost = ["cost", "unitCost", "foodCost"].includes(field);
  const next = [
    [/^(?:фуд[ -]?кост|food[ -]?cost)(?: в процентах|(?: в)? %)?$/, "foodCost"],
    [/^себестоимость (?:в процентах|(?:в )?%)$/, "foodCost"],
    [/^себестоимость(?: в рублях)?$/, "cost"],
    [/^себестоимость (?:порции|на порцию|за порцию)$/, "unitCost"],
    [/^(?:в рублях|деньгами)$/, cost ? "cost" : field === "revenueShare" ? "revenue" : "profit"],
    [/^(?:по валу|валовая прибыль)$/, "profit"],
    [/^(?:с (?:одной )?порции|на порцию)$/, cost ? "unitCost" : "unitProfit"],
    [/^прибыль с порции$/, "unitProfit"],
    [/^(?:сколько (?:его |ее )?(?:продали|порций|продано)|продажи в штуках)$/, "sold"],
    [/^выручка$/, "revenue"],
    [/^маржа(?: в процентах)?$/, "margin"],
    [/^(?:вклад в валовую прибыль|доля в прибыли)$/, "profitShare"]
  ] as const;
  const match = next.find(([pattern]) => pattern.test(term));
  return match ? simpleStep(table + "." + match[1], { selection: selected }) : null;
}

export function suggestions(ref?: Reference) {
  if (!ref) return [];
  const [table, field] = ref.metric.split(".");
  const picks: string[] = [];
  if (["menu", "categories"].includes(table) && ref.key && !ref.operation && !ref.tokens) {
    if (field === "unitProfit") picks.push("Какой фудкост?");
    if (field === "foodCost") picks.push("А в рублях?");
    if (["profit", "unitProfit", "revenue", "sold", "cost", "unitCost"].includes(field))
      picks.push("А в процентах?");
    if (field === "foodCost" || field === "cost") picks.push("Себестоимость порции?");
    else if (field !== "unitProfit" && field !== "unitCost") picks.push("А с порции?");
    if (field !== "sold") picks.push("Сколько продали?");
  }
  if (table !== "stock" && table !== "inventory") picks.push("Сравни с прошлым периодом");
  return picks.slice(0, 3);
}
