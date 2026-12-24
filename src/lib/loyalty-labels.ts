import type { LoyaltyTransaction } from "./loyalty";

export const loyaltyTransactionLabels: Record<LoyaltyTransaction["type"], string> = {
  earn: "Начисление баллов",
  spend: "Списание баллов",
  adjust: "Корректировка баллов"
};

export function loyaltyTransactionReason(transaction: LoyaltyTransaction) {
  const text = transaction.description?.trim();
  if (text?.startsWith("Начисление за выполненный заказ ")) return "За выполненный заказ";
  if (text?.startsWith("Корректировка бонусов при отмене/возврате заказа ")) return "Отмена или возврат заказа";
  if (text) return text;
  if (transaction.type === "earn" && transaction.order_id) return "За заказ";
  return transaction.type === "adjust" ? "Причина корректировки не указана" : "Примечание отсутствует";
}

export function loyaltyAccrualText(settings: { loyalty_enabled: boolean; loyalty_percent: number } | null) {
  if (!settings || !Number.isFinite(settings.loyalty_percent)) {
    return "Условия начисления сейчас недоступны.";
  }
  if (!settings.loyalty_enabled || settings.loyalty_percent <= 0) {
    return "Начисление баллов сейчас отключено.";
  }
  const percent = settings.loyalty_percent.toLocaleString("ru-RU", { maximumFractionDigits: 4 });
  return `Участники получают ${percent}% от суммы заказа, включая доставку. Баллы начисляются после выполнения заказа, если оплата прошла или не требовалась.`;
}
