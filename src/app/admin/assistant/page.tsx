import { OwnerAssistant } from "@/components/admin/analytics/OwnerAssistant";
import { assistantModel } from "@/lib/analytics/assistant-router";
import { assistantConfigured } from "@/lib/analytics/assistant-openai";
import { ownerBriefing } from "@/lib/analytics/owner-briefing";
import { reportContext } from "@/lib/analytics/workspace";
import s from "@/components/admin/analytics/Reports.module.css";

export const dynamic = "force-dynamic";

export default async function AssistantPage() {
  const context = await reportContext({}, "network");
  const data = context.denied
    ? null
    : await ownerBriefing(context.scope).catch(() => {
        console.warn("analytics.assistant.summary_unavailable");
        return null;
      });
  return (
    <main className="admin-content admin-content-wide analytics-page">
      <header className="admin-heading analytics-heading">
        <div>
          <h1>
            Умный помощник <small className="assistant-beta">Бета</small>
          </h1>
        </div>
        {data && <span className={s.muted}>Все точки · {data.updatedAt} мск</span>}
      </header>
      {data ? (
        <OwnerAssistant data={data} model={(await assistantConfigured()) ? assistantModel : null} />
      ) : (
        <p role="alert" className={s.empty}>
          {context.denied
            ? "Доступ есть у владельца и администратора."
            : "Не удалось получить сводку. Обновите страницу и попробуйте ещё раз."}
        </p>
      )}
    </main>
  );
}
