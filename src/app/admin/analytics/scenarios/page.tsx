import { ScenarioReport } from "@/components/admin/analytics/ScenarioReport";
import { ReportShell } from "@/components/admin/analytics/ReportShell";
import { reportContext, type ReportProps } from "@/lib/analytics/workspace";

export const dynamic = "force-dynamic";

export default async function Page(props: ReportProps) {
  const context = await reportContext(props, "sales");
  return (
    <ReportShell title="Финансовые сценарии" active="scenarios" context={context}>
      {!context.denied && !context.unavailable && <ScenarioReport {...context} />}
    </ReportShell>
  );
}
