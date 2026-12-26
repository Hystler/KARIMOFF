import type { StaffRole } from "./admin-auth";

export const demoRoles = {
  owner: { role: "owner", label: "Владелец", description: "Все точки, финансы, сотрудники и настройки." },
  admin: { role: "admin", label: "Администратор", description: "Заказы, меню, склад и команда всех точек." },
  manager: { role: "manager", label: "Управляющий", description: "Смена, заказы и аналитика одной точки." },
  cashier: { role: "cashier", label: "Кассир", description: "Принимает заказы и проводит оплату на кассе." },
  waiter: { role: "cashier", label: "Официант", description: "Оформляет заказы гостей в зале через кассу." },
  cook: { role: "cook", label: "Повар", description: "Берёт заказы в работу и отмечает готовые блюда." },
  kitchen_worker: { role: "cook", label: "Работник кухни", description: "Видит очередь и берёт заказы в работу." }
} as const satisfies Record<string, { role: StaffRole; label: string; description: string }>;

export type DemoRole = keyof typeof demoRoles;

export function isDemoRole(value: unknown): value is DemoRole {
  return typeof value === "string" && Object.hasOwn(demoRoles, value);
}
