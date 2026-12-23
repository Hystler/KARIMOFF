import Link from "next/link";
import { redirect } from "next/navigation";
import styles from "@/components/admin/InventoryWorkspace.module.css";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import { formatInventoryQuantity, getInventoryMovements, type InventoryMovementType } from "@/lib/inventory";

type MovementsPageProps = {
  searchParams?: Promise<{
    ingredient_id?: string;
    movement_type?: string;
  }>;
};

const movementLabels: Record<InventoryMovementType, string> = {
  correction: "Корректировка",
  production_consumption: "Сырьё в производство",
  production_output: "Выпуск производства",
  receipt: "Приход",
  return: "Возврат",
  sale: "Автосписание",
  write_off: "Списание"
};

export const dynamic = "force-dynamic";

function formatDate(date: string) {
  return new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "short",
    timeStyle: "short"
  }).format(new Date(date));
}

function movementTone(type: InventoryMovementType) {
  if (type === "receipt" || type === "return" || type === "production_output") {
    return "normal";
  }

  if (type === "write_off" || type === "sale" || type === "production_consumption") {
    return "deficit";
  }

  return "low";
}

export default async function InventoryMovementsPage({ searchParams }: MovementsPageProps) {
  const isAuthed = await isAdminAuthenticated();

  if (!isAuthed) {
    redirect("/admin/login");
  }

  const params = searchParams ? await searchParams : {};
  const { ingredients, movements, notConfigured, error } = await getInventoryMovements({
    ingredientId: params.ingredient_id || undefined,
    movementType: params.movement_type || undefined
  });

  return (
    <main className={styles.page}>
      <header className={styles.heading}>
        <div>
          <Link href="/admin/inventory">Склад</Link>
          <h1>Движения склада</h1>
        </div>
      </header>

      <form className={`${styles.section} ${styles.journalFilters}`}>
        <label className={styles.field}>
          Ингредиент
          <select name="ingredient_id" defaultValue={params.ingredient_id ?? ""}>
            <option value="">Все ингредиенты</option>
            {ingredients.map((ingredient) => (
              <option key={ingredient.id} value={ingredient.id}>
                {ingredient.name}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          Тип движения
          <select name="movement_type" defaultValue={params.movement_type ?? ""}>
            <option value="">Все типы</option>
            {Object.entries(movementLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={styles.primary}>Показать</button>
      </form>

      <section className={styles.section} aria-label="Журнал движений">
        {notConfigured ? (
          <p className={styles.empty}>База данных не подключена. Заполните переменные окружения.</p>
        ) : error ? (
          <p role="alert" className={styles.notice} data-tone="error">{error}</p>
        ) : movements.length === 0 ? (
          <p className={styles.empty}>{params.ingredient_id || params.movement_type ? "По выбранным фильтрам движений нет." : "Движений пока нет."}</p>
        ) : (
          <div className={styles.tableScroll} role="region" aria-label="Таблица движений" tabIndex={0}>
            <table className={styles.journalTable}>
              <thead>
                <tr>
                  <th scope="col">Дата</th>
                  <th scope="col">Ингредиент</th>
                  <th scope="col">Тип</th>
                  <th scope="col">Количество</th>
                  <th scope="col">Причина</th>
                  <th scope="col">Заказ</th>
                  <th scope="col">Связь</th>
                  <th scope="col">Комментарий</th>
                  <th scope="col">Кем</th>
                </tr>
              </thead>
              <tbody>
                {movements.map((movement) => (
                  <tr key={movement.id}>
                    <td className={styles.muted}>{formatDate(movement.created_at)}</td>
                    <td className="font-semibold">{movement.ingredient_name ?? "Ингредиент удалён"}</td>
                    <td>
                      <span className={styles.status} data-tone={movementTone(movement.movement_type)}>
                        {movementLabels[movement.movement_type] ?? movement.movement_type}
                      </span>
                    </td>
                    <td className={`font-semibold ${movement.quantity < 0 ? styles.negative : styles.positive}`}>
                      {formatInventoryQuantity(movement.quantity, movement.unit)}
                    </td>
                    <td className={styles.muted}>{movement.reason ?? "—"}</td>
                    <td className={styles.muted}>{movement.order_id ?? "—"}</td>
                    <td className={styles.muted}>{movement.production_run_id ? `Выпуск ${movement.production_run_id.slice(0, 8)}` : "—"}</td>
                    <td className={styles.muted}>{movement.comment ?? "—"}</td>
                    <td className={styles.muted}>{movement.created_by}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
