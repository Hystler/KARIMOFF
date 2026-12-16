import { ArrowRight, BookOpenText, ChevronDown, ClipboardCheck, Clock3, History, Pencil, Plus, Soup, Trash2, WalletCards } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ProductionExample } from "@/components/admin/ProductionExample";
import { OperationsSubmitButton } from "@/components/admin/OperationsSubmitButton";
import { productionUnitLabels, toBaseProductionQuantity } from "@/lib/production-calculations";
import { ProductionRunForm } from "@/components/admin/ProductionRunForm";
import styles from "@/components/admin/ProductionWorkspace.module.css";
import { getCurrentStaff } from "@/lib/admin-auth";
import { formatNumber, formatPercent, formatRub } from "@/lib/format";
import { formatInventoryQuantity } from "@/lib/inventory";
import { getProductionOutputCostLabel, getProductionWorkspace, type ProductionOverhead, type ProductionRecipeView, type ProductionRun } from "@/lib/production";
import { completeProductionRunAction, deleteProductionOverheadAction, saveProductionOverheadAction } from "./actions";

type PageProps = { searchParams?: Promise<{ error?: string; saved?: string; view?: string; recipe?: string }> };

const overheadCategories = [
  { label: "Фонд оплаты труда", value: "payroll" },
  { label: "Аренда", value: "rent" },
  { label: "Коммунальные", value: "utilities" },
  { label: "Санитария и лаборатория", value: "sanitation" },
  { label: "Ремонт оборудования", value: "maintenance" },
  { label: "Бухгалтерия", value: "accounting" },
  { label: "Канцелярия", value: "stationery" },
  { label: "Логистика", value: "logistics" },
  { label: "Другое", value: "other" }
] as const;

export const dynamic = "force-dynamic";

function savedMessage(value?: string) {
  if (value === "recipe") return "Производственная карта сохранена.";
  if (value === "overhead") return "Ежемесячный расход сохранён.";
  if (value === "overhead_deleted") return "Расход удалён.";
  if (value === "run") return "Выпуск проведён. Сырьё списано, остаток и себестоимость заготовки обновлены.";
  return null;
}

function formatRunDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Дата неизвестна";
  return new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(date);
}

export default async function ProductionPage({ searchParams }: PageProps) {
  const staff = await getCurrentStaff();
  if (!staff || !["owner", "admin", "manager"].includes(staff.role)) redirect("/admin/login");
  const params = searchParams ? await searchParams : {};
  const workspace = await getProductionWorkspace();
  const activeRecipes = workspace.recipes.filter((recipe) => recipe.is_active);
  const view = params.view === "costs" || params.view === "runs" ? params.view : "recipes";
  const message = savedMessage(params.saved);
  const selected = activeRecipes.find((recipe) => recipe.id === params.recipe);
  const unavailable = workspace.error || workspace.notConfigured;

  return (
    <main className={styles.page}>
      <header className={styles.heading}>
        <div>
          <h1>Производство</h1>
          <p>Здесь вы превращаете сырьё в заготовки и учитываете их на складе.</p>
        </div>
        {view === "recipes" && workspace.recipes.length > 0 && (
          <Link href="/admin/production/new" className={styles.primary}><Plus size={18} />Создать карту</Link>
        )}
      </header>
      <nav className={styles.tabs} aria-label="Производство">
        <Link href="/admin/production" aria-current={view === "recipes" ? "page" : undefined}><BookOpenText size={17}/>Карты</Link>
        <Link href="/admin/production?view=runs" aria-current={view === "runs" ? "page" : undefined}><History size={17}/>Выпуски</Link>
        <Link href="/admin/production?view=costs" aria-current={view === "costs" ? "page" : undefined}><WalletCards size={17}/>Расходы</Link>
      </nav>
      {message && <div role="status" className={styles.notice} data-tone="success">{message}</div>}
      {params.error && <div role="alert" className={styles.notice} data-tone="error">{params.error}</div>}
      {unavailable ? <div role="alert" className={styles.notice} data-tone="error">{workspace.error || "База данных не подключена."}</div> : (
        <>
          {view === "recipes" && (!workspace.recipes.length ? <FirstRecipe /> : (
            <section aria-label="Карты производства" className={styles.stack}>
              <div className={styles.row}>
                <h2>Карты производства</h2>
                <span className={styles.muted}>Активно {activeRecipes.length} из {workspace.recipes.length}</span>
              </div>
              {workspace.recipes.map((recipe) => <RecipeRow key={recipe.id} recipe={recipe}/>)}
            </section>
          ))}
          {view === "runs" && <>
            {activeRecipes.length ? (
              <ProductionRunForm key={`${selected?.id ?? "choose"}-${workspace.runs[0]?.id ?? "initial"}`} action={completeProductionRunAction} recipes={activeRecipes} initialId={selected?.id} />
            ) : (
              <section className={styles.section}>
                <h2>Для выпуска нужна активная карта</h2>
                <p className={styles.muted}>Укажите в ней состав и выход одной партии. Тогда вы сможете списать сырьё и оприходовать заготовку.</p>
                <Link href={workspace.recipes.length ? "/admin/production" : "/admin/production/new"} className={styles.primary}>
                  {workspace.recipes.length ? "Выбрать карту" : "Создать карту"} <ArrowRight size={16}/>
                </Link>
              </section>
            )}
            <RunHistory runs={workspace.runs}/>
          </>}
          {view === "costs" && <>
            <section className={styles.section}>
              <div className={styles.row}>
                <h2>Ежемесячные расходы</h2>
                <strong className={styles.total}>{formatRub(workspace.monthlyOverhead, 2)} / мес.</strong>
              </div>
              <p className={styles.muted}>Добавьте аренду, зарплату и другие постоянные расходы цеха. Они распределяются между партиями по времени приготовления. Разовые расходы, например упаковку, укажите в самой карте.</p>
              {workspace.monthlyOverhead > 0 && !workspace.totalPlannedMinutes && (
                <p className={styles.notice} data-tone="warning">Укажите план партий хотя бы в одной активной карте. Пока план равен нулю, ежемесячные расходы не входят в себестоимость.</p>
              )}
              <details className={styles.disclosure}>
                <summary><Plus size={17}/>Новый ежемесячный расход<ChevronDown size={16}/></summary>
                <OverheadForm />
              </details>
              {workspace.overheads.map((item) => (
                <details className={styles.disclosure} key={item.id}>
                  <summary>
                    <Pencil size={16} />
                    <span>{item.name}<small className={styles.subline}>{overheadCategories.find((category) => category.value === item.category)?.label}{!item.is_active && " · Не учитывается"}</small></span>
                    <strong className={styles.trailing}>{formatRub(item.monthly_amount, 2)}</strong>
                    <ChevronDown size={16}/>
                  </summary>
                  <OverheadForm overhead={item} />
                  <details className={styles.delete}>
                    <summary><Trash2 size={15}/>Удалить расход</summary>
                    <form action={deleteProductionOverheadAction} className={styles.row}>
                      <input type="hidden" name="id" value={item.id} />
                      <span>Удалить «{item.name}» из расчёта будущих партий?</span>
                      <OperationsSubmitButton className={styles.button}>Да, удалить</OperationsSubmitButton>
                    </form>
                  </details>
                </details>
              ))}
            </section>
            {activeRecipes.length > 0 && <section className={styles.section}>
              <h2>План на месяц</h2>
              <div className={styles.stats}>
                <Stat label="Время цеха" value={`${formatNumber(workspace.totalPlannedMinutes / 60, 1)} ч`}/>
                <Stat label="Плановая выручка" value={formatRub(activeRecipes.reduce((sum, r) => sum + r.metrics.plannedMonthlyRevenue, 0))}/>
                <Stat label="Плановая валовая прибыль" value={formatRub(activeRecipes.reduce((sum, r) => sum + r.metrics.plannedMonthlyGrossProfit, 0))}/>
              </div>
              <p className={styles.muted}>Прогноз основан на ценах и количестве партий из активных карт. Если цена продажи не задана, выручка по этой карте равна нулю.</p>
            </section>}
          </>}
        </>
      )}
    </main>
  );
}

function FirstRecipe() {
  return (
    <section className={styles.welcome} aria-label="Карты производства">
      <div className={styles.start}>
        <h2>Первая заготовка</h2>
        <ol className={styles.steps}>
          <li><BookOpenText/><div><strong>Создайте карту</strong><p>Одна партия — всё, что готовите за один раз. Укажите, сколько получится штук и сколько весит одна. Для соуса можно задать общий вес.</p></div></li>
          <li><Soup/><div><strong>Рассчитайте себестоимость</strong><p>Добавьте сырьё и укажите расход. Стоимость всей партии разделим на количество штук.</p></div></li>
          <li><ClipboardCheck/><div><strong>Подтвердите выпуск</strong><p>Когда приготовите, укажите фактический выход. После подтверждения спишем сырьё и добавим заготовку на склад.</p></div></li>
        </ol>
        <Link href="/admin/production/new" className={styles.primary}><Plus size={18}/>Создать карту</Link>
      </div>
      <ProductionExample/>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div><span className={styles.muted}>{label}</span><strong>{value}</strong></div>;
}

function RecipeRow({ recipe }: { recipe: ProductionRecipeView }) {
  const { metrics, output_unit: unit } = recipe;
  const cost = getProductionOutputCostLabel(recipe);
  const price = recipe.sale_price_per_output_unit;
  const portions = recipe.portions_per_batch;
  const missingPrice = recipe.components.some((item) => item.ingredient.cost_per_unit <= 0);
  const pieceSize = portions ? recipe.output_quantity / portions : null;
  return (
    <article className={styles.section}>
      <div className={styles.row}>
        <div>
          <h3>{recipe.name}</h3>
          <div className={styles.meta}>
            {recipe.category && <span>{recipe.category}</span>}
            <span><Clock3 size={14}/>{recipe.batch_duration_minutes} мин</span>
            <span>{recipe.is_active ? `Полных партий из остатков — ${recipe.available_batches}` : "Карта выключена"}</span>
          </div>
        </div>
        <div className={styles.buttons}>
          <Link href={`/admin/production/${recipe.id}/edit`} className={styles.button}><Pencil size={15}/>Изменить</Link>
          {recipe.is_active && <Link className={styles.primary} href={`/admin/production?view=runs&recipe=${recipe.id}`}>Выпустить <ArrowRight size={16}/></Link>}
        </div>
      </div>
      <div className={styles.stats}>
        <Stat label={portions ? formatNumber(portions) + " шт. × " + formatInventoryQuantity(pieceSize, unit) : "Выход партии"} value={formatInventoryQuantity(recipe.output_quantity, unit)}/>
        <Stat label="Стоимость партии" value={missingPrice ? "Не все цены" : formatRub(metrics.totalCost, 2)}/>
        <Stat label={`Себестоимость ${cost.label}`} value={missingPrice ? "—" : formatRub(cost.amount, 2)}/>
        <Stat label="На складе" value={formatInventoryQuantity(recipe.output_stock, recipe.output_ingredient.unit)}/>
      </div>
      <details className={styles.disclosure}>
        <summary>Состав и расчёт<ChevronDown size={16}/></summary>
        <div className={styles.detailsBody}>
          {recipe.components.map((item) => <div key={item.id} className={styles.row}>
            <span>{item.ingredient.name}</span>
            <strong>{formatInventoryQuantity(item.quantity, item.unit)} · {item.ingredient.cost_per_unit > 0 ? formatRub(toBaseProductionQuantity(item.quantity, item.unit) * item.ingredient.cost_per_unit, 2) : "Нет цены"}</strong>
          </div>)}
          <div className={styles.row}><span>Получим</span><strong>{recipe.output_ingredient.name}</strong></div>
          <div className={styles.row}><span>Сырьё</span><strong>{missingPrice ? "Расчёт неполный" : formatRub(metrics.materialCost, 2)}</strong></div>
          <div className={styles.row}><span>Расходы на партию</span><strong>{formatRub(metrics.directCost, 2)}</strong></div>
          <div className={styles.row}><span>Доля ежемесячных расходов</span><strong>{formatRub(metrics.overheadPerBatch, 2)}</strong></div>
          {metrics.inputWeight !== null && <div className={styles.row}><span>Вес до приготовления</span><strong>{formatInventoryQuantity(metrics.inputWeight, "g")}</strong></div>}
          {metrics.inputWeight !== null && <div className={styles.row}><span>Выход от веса всего сырья</span><strong>{formatPercent(metrics.outputBaseQuantity / metrics.inputWeight * 100)}</strong></div>}
          {price > 0 && !missingPrice && <><div className={styles.row}><span>Цена за {portions ? "1 шт." : productionUnitLabels[unit]}</span><strong>{formatRub(price * (pieceSize ?? 1), 2)}</strong></div>
            <div className={styles.row}><span>Плановая выручка</span><strong>{formatRub(metrics.plannedRevenue, 2)}</strong></div>
            <div className={styles.row}><span>Валовая прибыль и маржа</span><strong>{formatRub(metrics.grossProfit, 2)} · {formatPercent(metrics.grossMarginPercent)}</strong></div></>}
          {recipe.notes && <p>{recipe.notes}</p>}
        </div>
      </details>
    </article>
  );
}

function RunHistory({ runs }: { runs: ProductionRun[] }) {
  return (
    <section className={styles.section}>
      <div className={styles.row}><h2>История выпусков</h2><span className={styles.muted}>Последние 30 записей</span></div>
      {!runs.length && <p className={styles.muted}>Здесь появятся проведённые партии с фактическим выходом и себестоимостью.</p>}
      {runs.map((run) => (
        <details key={run.id} className={styles.disclosure}>
          <summary>
            <span>{run.recipe_name}<small className={styles.subline}>{formatRunDate(run.run_date)} · {run.created_by}</small></span>
            <strong className={styles.trailing}>{formatInventoryQuantity(run.output_quantity, run.output_unit)}</strong>
            <ChevronDown size={16}/>
          </summary>
          <div className={styles.detailsBody}>
            <div className={styles.stats}>
              <Stat label="Партий" value={formatNumber(run.batch_count, 3)}/>
              <Stat label="Себестоимость" value={formatRub(run.total_cost, 2)}/>
              <Stat label="Сырьё" value={formatRub(run.material_cost, 2)}/>
              <Stat label="Прочие расходы" value={formatRub(run.direct_cost + run.overhead_cost, 2)}/>
            </div>
            {run.sale_price_per_output_unit > 0 && <p>Плановая выручка {formatRub(run.planned_revenue, 2)} · Валовая прибыль {formatRub(run.gross_profit, 2)} · Маржа {formatPercent(run.gross_margin_percent)}</p>}
            {run.notes && <p>{run.notes}</p>}
          </div>
        </details>
      ))}
    </section>
  );
}

function OverheadForm({ overhead }: { overhead?: ProductionOverhead }) {
  return (
    <form action={saveProductionOverheadAction} className={styles.editForm}>
      {overhead ? <input type="hidden" name="id" value={overhead.id} /> : null}
      <div className={styles.formGrid}>
        <label className={`${styles.field} ${styles.spanTwo}`}>Название<input name="name" required minLength={2} maxLength={120} defaultValue={overhead?.name ?? ""} placeholder="Зарплата производственной смены" /></label>
        <label className={styles.field}>Категория<select name="category" defaultValue={overhead?.category ?? "payroll"}>{overheadCategories.map((category) => <option key={category.value} value={category.value}>{category.label}</option>)}</select></label>
        <label className={styles.field}>Количество<input name="quantity" type="number" required min="0" step="0.01" defaultValue={overhead?.quantity ?? 1} /></label>
        <label className={styles.field}>Сумма за единицу, ₽<input name="amount_per_unit" type="number" required min="0" step="0.01" defaultValue={overhead?.amount_per_unit ?? 0} /></label>
        {overhead ? <input type="hidden" name="sort_order" value={overhead.sort_order} /> : <label className={styles.field}>Порядок<input name="sort_order" type="number" required min="0" step="1" defaultValue="100" /></label>}
        <label className={`${styles.field} ${styles.spanTwo}`}>Комментарий<input name="comment" maxLength={500} defaultValue={overhead?.comment ?? ""} placeholder="Ставка, источник или пояснение" /></label>
      </div>
      <div className={styles.formFooter}>
        <label className={styles.check}><input name="is_active" type="checkbox" defaultChecked={overhead?.is_active ?? true} />Учитывать в расчёте</label>
        <OperationsSubmitButton className={styles.primary}>{overhead ? "Сохранить" : "Добавить расход"}</OperationsSubmitButton>
      </div>
    </form>
  );
}
