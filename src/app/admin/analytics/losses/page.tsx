import { LossReport } from "@/components/admin/analytics/LossReport";
import { ReportShell } from "@/components/admin/analytics/ReportShell";
import { reportContext, type ReportProps } from "@/lib/analytics/workspace";

export const dynamic = "force-dynamic";

export default async function Page(props: ReportProps) {
  const context = await reportContext(props, "sales");
  return (
    <ReportShell title="Центр потерь" active="losses" context={context}>
      {!context.denied && !context.unavailable && <LossReport {...context} />}
    </ReportShell>
  );
}
