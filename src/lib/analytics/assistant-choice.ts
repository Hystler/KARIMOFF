import type { IngredientOption } from "./advisor";
import type { IngredientMatch } from "./assistant-plan";
import type { PendingIngredient } from "./assistant-context";
import { matchIngredients } from "./assistant-match";
import { formatPercent } from "@/lib/format";

type Task = PendingIngredient["task"];
const normalized = (s: string) => s.trim().toLowerCase().replaceAll("ё", "е").replace(/\s+/g, " ");

export function clarify(task: Task, choices: IngredientOption[]) {
  const options = choices.slice(0, 6);
  const operation =
    task.kind === "ingredient"
      ? "Изменение закупочной цены " +
        (task.percent > 0 ? "+" : "") +
        formatPercent(task.percent, 15) +
        ". " +
        (task.mode === "loss" ? "Проверю блюда на убыточность." : "Пересчитаю себестоимость.")
      : task.kind === "stock"
        ? "Срок закупки в днях — " + task.horizon + "."
        : "Проверю данные склада.";
  const prompt =
    options.length === 0
      ? "Не нашёл однозначного совпадения. Напишите название или часть названия из справочника."
      : options.length === 1
        ? "Подтвердите найденный вариант или напишите другое название."
        : "Выберите вариант или уточните название в сообщении.";
  return {
    answer: {
      choosingIngredient: true,
      title: "Нужно уточнение по ингредиенту",
      body: operation + " " + prompt,
      followUps: options.map((item) => item.name)
    },
    pending: { task, candidates: options.map((item) => item.id) }
  };
}

// Exact user-supplied names take precedence. Otherwise only a single,
// unambiguous selection from the server's snapshot can start a calculation.
export function resolveIngredient(
  task: Task,
  name: string,
  items: IngredientOption[],
  match?: IngredientMatch,
  quoted = false
) {
  const exact = items.filter((item) => normalized(item.name) === normalized(name));
  if (exact.length === 1 && (quoted || !match || (match.certain && match.candidates[0]?.id === exact[0].id)))
    return exact[0];
  if (quoted) {
    const local = exact.length ? exact : matchIngredients(name, items);
    return local.length === 1 ? local[0] : clarify(task, local);
  }
  if (exact.length) {
    const candidates = [...new Set([...exact, ...(match?.candidates ?? [])])];
    return clarify(task, candidates);
  }
  if (!match) return clarify(task, []);
  if (match.certain && match.candidates.length === 1) return match.candidates[0];
  return clarify(task, match.candidates);
}

const order = ["перв", "втор", "трет", "четверт", "пят", "шест"];

// Re-read the active catalogue, including on a button click. Never take a
// displayed name, a price or a completed calculation from the browser.
export function pickIngredient(
  text: string,
  pending: PendingIngredient,
  items: IngredientOption[],
  local = false
) {
  const { task, candidates } = pending;
  const offered = candidates.map((id) => items.find((i) => i.id === id));
  const selected = offered.filter((i) => i !== undefined);
  const q = normalized(text)
    .replace(/^(?:имел[аи]? в виду |имею в виду |я про |возьми |бери |давай |это |вариант )/, "")
    .replace(/(?: вариант)?[.?!]*$/, "")
    .replace(/^[«"]|[»"]$/g, "")
    .trim();
  const position = /^[1-6]$/.test(q)
    ? Number(q) - 1
    : /^[а-я]+$/.test(q)
      ? order.indexOf(q.replace(/(?:ый|ой|ий|ая|ое|ье|ья|ью|ую|ого|ей)$/, ""))
      : -1;
  if (position >= 0) return offered[position] ?? clarify(task, selected);
  if (offered.length === 1 && /^(?:да|верно|подтверждаю|точно)$/.test(q))
    return offered[0] ?? clarify(task, selected);
  const exact = items.filter((item) => normalized(item.name) === q);
  if (exact.length === 1) return exact[0];
  if (
    !q ||
    q.length > 100 ||
    /[?!;]|(?:^|\s)(?:почему|покажи|сколько|если|что|како[йея]|какие|продажи|выручка|прибыль)(?:\s|$)/.test(q)
  )
    return null;
  const matches = matchIngredients(q, selected);
  const found = matches.length || !local ? matches : matchIngredients(q, items);
  if (found.length === 1) return found[0];
  if (found.length) return clarify(task, found);
  return null;
}
