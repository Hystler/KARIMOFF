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
