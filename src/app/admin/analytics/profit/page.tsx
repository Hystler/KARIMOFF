import { ProfitReport } from "@/components/admin/analytics/ProfitReport";
import { ReportShell } from "@/components/admin/analytics/ReportShell";
import { reportContext, type ReportProps } from "@/lib/analytics/workspace";

export const dynamic = "force-dynamic";

export default async function Page(props: ReportProps) {
  const context = await reportContext(props, "sales");
  return (
    <ReportShell title="Прибыль и расходы" active="profit" context={context}>
      {!context.denied && !context.unavailable && <ProfitReport {...context} />}
    </ReportShell>
  );
}
