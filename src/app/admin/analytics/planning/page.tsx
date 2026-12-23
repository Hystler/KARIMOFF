import { redirect } from "next/navigation";
import styles from "@/components/admin/analytics/PurchasePlanning.module.css";
import { PurchasePlanning } from "@/components/admin/analytics/PurchasePlanning";
import { getCurrentStaff } from "@/lib/admin-auth";
import { getPurchasePlanning, parsePlanningOptions } from "@/lib/analytics/planning";

export const dynamic = "force-dynamic";

export default async function PlanningPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await getCurrentStaff();
  if (!staff) redirect("/admin/login");
  if (!["owner", "admin"].includes(staff.role)) return (
    <main className="admin-content">
      <h1 className="admin-page-title">План закупок</h1>
      <p role="alert" className={styles.error}>Доступ к плану есть только у владельца и администратора.</p>
    </main>
  );
  let plan: Awaited<ReturnType<typeof getPurchasePlanning>> | null = null;
  try {
    plan = await getPurchasePlanning(parsePlanningOptions(searchParams ? await searchParams : {}));
  } catch {
    console.warn("analytics.planning.unavailable");
  }
  return <main className={`admin-content admin-content-wide ${styles.workspace}`}>
    <header className="admin-heading"><div><h1>План закупок</h1><p>Рассчитайте, сколько сырья докупить с учётом продаж и остатков.</p></div></header>
    {plan ? <PurchasePlanning plan={plan} /> : <p role="alert" className={styles.error}>Не удалось получить данные для расчёта. Обновите страницу позже.</p>}
  </main>;
}
