"use server";

import { z } from "zod";
import { assertTrustedRequestOrigin } from "@/lib/security/csrf";
import { getAnalyticsScope } from "@/lib/analytics/permissions";
import { answerOwner } from "@/lib/analytics/owner-briefing";
import { getDateKey } from "@/lib/analytics/periods";
import type { AssistantAnswer } from "@/lib/analytics/advisor";

const input = z.union([
  z.strictObject({ kind: z.enum(["profit", "menu", "locations", "forecast", "yesterday", "hall"]) }),
  z.strictObject({ kind: z.literal("price"), percent: z.number().int().min(-30).max(60) }),
  z.strictObject({
    kind: z.literal("stock"),
    ingredient: z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/),
    horizon: z.number().int().min(1).max(7)
  })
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
    if (scope.role === "manager" || scope.locationIds !== null)
      return { title: "Нет доступа", body: "Расчёты по всей сети доступны владельцу и администратору." };
    return await answerOwner(scope, parsed.data, now);
  } catch {
    console.warn("analytics.assistant.unavailable");
    return {
      title: "Не удалось получить данные",
      body: "Обновите страницу или повторите расчёт через минуту."
    };
  }
}
