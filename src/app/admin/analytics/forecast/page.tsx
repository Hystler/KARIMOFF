import { ForecastReport } from "@/components/admin/analytics/ForecastReport";
import { ReportShell } from "@/components/admin/analytics/ReportShell";
import { reportContext, type ReportProps } from "@/lib/analytics/workspace";

export const dynamic = "force-dynamic";

export default async function Page(props: ReportProps) {
  const context = await reportContext(props, "network");
  return (
    <ReportShell title="План и прогноз" active="forecast" context={context}>
      {!context.denied && !context.unavailable && <ForecastReport {...context} />}
    </ReportShell>
  );
}
