import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ProductionRecipeForm } from "@/components/admin/ProductionRecipeForm";
import styles from "@/components/admin/ProductionWorkspace.module.css";
import { getCurrentStaff } from "@/lib/admin-auth";
import { getProductionWorkspace } from "@/lib/production";
import { saveProductionRecipeAction } from "../actions";

type PageProps = { searchParams?: Promise<{ error?: string }> };

export const dynamic = "force-dynamic";

export default async function NewProductionRecipePage({ searchParams }: PageProps) {
  const staff = await getCurrentStaff();
  if (!staff || !["owner", "admin", "manager"].includes(staff.role)) redirect("/admin/login");
  const params = searchParams ? await searchParams : {};
  const workspace = await getProductionWorkspace();

  const assigned = workspace.recipes.map((item) => item.output_ingredient_id);
  return (
    <main className={styles.page}>
      <header className={styles.heading}>
        <div>
          <Link href="/admin/production" className={styles.back}><ArrowLeft size={15}/>Все карты</Link>
          <h1>Новая карта заготовки</h1>
        </div>
      </header>
      {params.error ? <div role="alert" className={styles.notice} data-tone="error">{params.error}</div> : null}
      {workspace.notConfigured && <div role="alert" className={styles.notice} data-tone="error">База данных не подключена.</div>}
      {workspace.error ? <div role="alert" className={styles.notice} data-tone="error">{workspace.error}</div> : null}
      {!workspace.error && !workspace.notConfigured && (
        <ProductionRecipeForm
          action={saveProductionRecipeAction}
          ingredients={workspace.ingredients.filter((item) => item.is_active)}
          assigned={assigned}
          monthlyOverhead={workspace.monthlyOverhead}
          totalPlannedMinutes={workspace.totalPlannedMinutes}
        />
      )}
    </main>
  );
}
