"use server";

import { z } from "zod";
import { assertTrustedRequestOrigin } from "@/lib/security/csrf";
import { getAnalyticsScope } from "@/lib/analytics/permissions";
import { answerOwner, assistantIngredients } from "@/lib/analytics/owner-briefing";
import { getDateKey } from "@/lib/analytics/periods";
import { containsCredential, interpretQuestion, type AssistantAnswer } from "@/lib/analytics/advisor";
import { answerDialog, type DialogReply } from "@/lib/analytics/assistant-dialog";
import { routeQuestion } from "@/lib/analytics/assistant-openai";

const ingredient = z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
const calculation = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.enum(["profit", "menu", "locations", "forecast", "yesterday", "hall"]) }),
  z.strictObject({
    kind: z.literal("margin"),
    metric: z.enum(["total", "unit", "rate"]),
    days: z.number().int().min(1).max(90)
  }),
  z.strictObject({ kind: z.literal("price"), percent: z.number().int().min(-30).max(60) }),
  z.strictObject({ kind: z.literal("stock"), ingredient, horizon: z.number().int().min(1).max(7) }),
  z.strictObject({
    kind: z.literal("ingredient"),
    ingredient,
    percent: z.number().min(-90).max(500),
    mode: z.literal("loss").optional()
  }),
  z.strictObject({
    kind: z.literal("probability"),
    threshold: z.number().positive().max(1_000_000_000).multipleOf(0.01).nullable()
  })
]);

const input = z.union([
  calculation,
  z.strictObject({ kind: z.literal("question"), question: z.string().trim().min(1).max(240) })
]);

export async function askOwnerAssistant(request: unknown, day: string): Promise<AssistantAnswer> {
  const parsed = input.safeParse(request);
  if (!parsed.success)
    return { title: "Нужны другие параметры", body: "Выберите один из предложенных вопросов." };
  const now = new Date();
  if (day !== getDateKey(now))
    return { title: "Начался новый день", body: "Обновите страницу, чтобы использовать текущие даты." };
  try {
    await assertTrustedRequestOrigin();
    const scope = await getAnalyticsScope();
    if (!["owner", "admin"].includes(scope.role) || scope.locationIds !== null)
      return { title: "Нет доступа", body: "Расчёты по всей сети доступны владельцу и администратору." };
    const data = parsed.data;
    if (data.kind !== "question") return { ...(await answerOwner(scope, data, now)), kind: data.kind };

    if (containsCredential(data.question))
      return { title: "Секретные данные", body: "Введите вопрос без ключей и паролей." };
    const local = interpretQuestion(data.question, await assistantIngredients(scope), day);
    const routing = await routeQuestion(data.question, scope.cacheKey);
    const plan = routing.route === "openai" ? routing.plan : null;
    const candidate = plan?.intent === "clarify" ? undefined : plan?.intent;

    // The model cannot supply parameters. A disagreement can only offer a new, explicit question.
    if ("help" in local || (plan && candidate !== local.query.kind)) {
      return {
        title: "Давайте уточним вопрос",
        body:
          candidate && !["price", "ingredient", "probability", "stock", "margin"].includes(candidate)
            ? "Могу проверить близкий вопрос по данным ACORE. Выберите его ниже, если он подходит."
            : "help" in local
              ? local.help
              : "Есть несколько трактовок. Выберите точный вопрос или задайте условия расчёта.",
        route: routing.route,
        suggestion: candidate
      };
    }
    const query = calculation.parse(local.query);
    const answer = await answerOwner(scope, query, now);
    return {
      ...answer,
      kind: query.kind,
      route: routing.route,
      suggestion: plan && plan.next !== "clarify" && plan.next !== query.kind ? plan.next : undefined
    };
  } catch {
    console.warn("analytics.assistant.unavailable");
    return {
      title: "Не удалось получить данные",
      body: "Обновите страницу или повторите расчёт через минуту."
    };
  }
}

const context = z.string().max(8192).nullable();
const dialogInput = z.union([
  z.strictObject({ question: z.string().trim().min(1).max(900), useAI: z.boolean(), context }),
  z.strictObject({ calculation, context })
]);

export async function askAssistantDialog(input: unknown, day: string): Promise<DialogReply> {
  const fail = (title: string, body: string): DialogReply => ({ answer: { title, body }, context: null });
  const parsed = dialogInput.safeParse(input);
  if (!parsed.success)
    return fail("Проверьте вопрос", "Введите вопрос длиной до 900 символов или начните новый диалог.");
  if ("question" in parsed.data && containsCredential(parsed.data.question))
    return fail("Секретные данные", "Введите вопрос без ключей и паролей.");
  const now = new Date();
  if (day !== getDateKey(now))
    return fail("Начался новый день", "Обновите страницу, чтобы использовать текущие даты.");
  try {
    await assertTrustedRequestOrigin();
    const scope = await getAnalyticsScope();
    if (!["owner", "admin"].includes(scope.role) || scope.locationIds !== null)
      return fail("Нет доступа", "Расчёты по всей сети доступны владельцу и администратору.");
    return await answerDialog(scope, parsed.data, now);
  } catch {
    console.warn("analytics.assistant.dialog_unavailable");
    return fail("Не удалось получить данные", "Повторите вопрос через минуту.");
  }
}
