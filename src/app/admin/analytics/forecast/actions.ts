"use server";

import { revalidatePath } from "next/cache";
import { getAnalyticsScope } from "@/lib/analytics/permissions";
import { forecastCalendar, parseForecastTarget, type ForecastGoalState } from "@/lib/analytics/forecast-math";
import { isMaintenanceMode } from "@/lib/maintenance";
import { getPostgresSql } from "@/lib/postgres/server";
import { isStagingUiMode } from "@/lib/staging-ui-mode";
import { assertTrustedRequestOrigin } from "@/lib/security/csrf";

export async function saveForecastGoalAction(_state: ForecastGoalState, formData: FormData): Promise<ForecastGoalState> {
  const failure = (message: string): ForecastGoalState => ({ status: "error", message, target: _state?.target ?? null, updatedAt: _state?.updatedAt ?? null });
  if (isMaintenanceMode() || isStagingUiMode()) return failure("Сохранение цели сейчас недоступно.");
  try {
    await assertTrustedRequestOrigin();
    const scope = await getAnalyticsScope();
    if (scope.locationIds !== null || !["owner", "admin"].includes(scope.role)) return failure("У вашей учётной записи нет доступа к сохранению цели.");
    const month = formData.get("month");
    const target = parseForecastTarget(formData.get("targetProfit"));
    if (month !== forecastCalendar().monthStart) return failure("Начался новый месяц. Обновите страницу и задайте цель на текущий месяц.");
    if (target === null) return failure("Введите сумму от 0 до 10 млрд ₽, не более двух знаков после запятой.");
    const [saved] = await getPostgresSql()<{ target: number; updatedAt: Date }[]>`
      insert into public.analytics_profit_goals (month_start, target_profit)
      values (${month}::date, ${target})
      on conflict (month_start) do update set target_profit = excluded.target_profit, updated_at = now()
      returning target_profit::float8 as target, updated_at as "updatedAt"
    `;
    revalidatePath("/admin/analytics/forecast");
    return { status: "success", message: "Цель месяца сохранена.", target: saved.target, updatedAt: saved.updatedAt.toISOString() };
  } catch {
    return failure("Не удалось сохранить цель. Проверьте подключение и попробуйте ещё раз.");
  }
}
