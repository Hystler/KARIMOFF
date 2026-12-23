import type { ReactNode } from "react";
import { CalendarDays } from "lucide-react";
import type { ReportContext } from "@/lib/analytics/workspace";
import { AnalyticsSubnav, type ReportKey } from "./AnalyticsSubnav";
import { ReportControls } from "./ReportControls";
import s from "./Reports.module.css";

export function ReportShell({
  title,
  active,
  context,
  children
}: {
  title: string;
  active: ReportKey;
  context: ReportContext;
  children: ReactNode;
}) {
  const { range, filters, locations, scope, denied, unavailable } = context;
  return (
    <main className="admin-content admin-content-wide analytics-page">
      <header className="admin-heading analytics-heading">
        <div>
          <h1>{title}</h1>
        </div>
        {active !== "forecast" && (
          <span className={s.meta}>
            <CalendarDays size={16} />
            {range.label}
          </span>
        )}
      </header>
      <AnalyticsSubnav active={active} restricted={scope.role === "manager"} />
      {!denied && active !== "forecast" && (
        <ReportControls
          filters={filters}
          locations={locations}
          withCost={active === "menu" || active === "profit"}
        />
      )}
      {denied ? (
        <p role="alert" className={s.empty}>
          {active === "forecast"
            ? "Общий прогноз доступен владельцу и администратору."
            : "Для этого отчёта нужна назначенная точка."}
        </p>
      ) : unavailable ? (
        <p role="alert" className={s.empty}>
          Эта точка недоступна в отчёте. Выберите другую точку.
        </p>
      ) : (
        <div className={s.stack}>{children}</div>
      )}
    </main>
  );
}
