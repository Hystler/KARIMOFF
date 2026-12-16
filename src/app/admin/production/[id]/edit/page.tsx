import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ProductionRecipeForm } from "@/components/admin/ProductionRecipeForm";
import styles from "@/components/admin/ProductionWorkspace.module.css";
import { getCurrentStaff } from "@/lib/admin-auth";
import { getProductionRecipeById } from "@/lib/production";
import { saveProductionRecipeAction } from "../../actions";

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ error?: string }>;
};

export const dynamic = "force-dynamic";

export default async function EditProductionRecipePage({ params, searchParams }: PageProps) {
  const staff = await getCurrentStaff();
  if (!staff || !["owner", "admin", "manager"].includes(staff.role)) redirect("/admin/login");
  const { id } = await params;
  const currentSearchParams = searchParams ? await searchParams : {};
  const workspace = await getProductionRecipeById(id);
  if (!workspace.error && !workspace.recipe) notFound();

  return (
    <main className={styles.page}>
      <header className={styles.heading}>
        <div>
          <Link href="/admin/production" className={styles.back}><ArrowLeft size={15}/>Все карты</Link>
          <h1>{workspace.recipe?.name ?? "Производственная карта"}</h1>
        </div>
      </header>
      {currentSearchParams.error ? <div role="alert" className={styles.notice} data-tone="error">{currentSearchParams.error}</div> : null}
      {workspace.error ? <div role="alert" className={styles.notice} data-tone="error">{workspace.error}</div> : null}
      {workspace.recipe ? (
        <ProductionRecipeForm
          action={saveProductionRecipeAction}
          ingredients={workspace.ingredients}
          assigned={workspace.recipes.filter((item) => item.id !== id).map((item) => item.output_ingredient_id)}
          monthlyOverhead={workspace.monthlyOverhead}
          recipe={workspace.recipe}
          totalPlannedMinutes={workspace.totalPlannedMinutes}
        />
      ) : null}
    </main>
  );
}
