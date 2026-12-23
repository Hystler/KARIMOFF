import { HallReport } from "@/components/admin/analytics/HallReport";
import { ReportShell } from "@/components/admin/analytics/ReportShell";
import { reportContext, type ReportProps } from "@/lib/analytics/workspace";

export const dynamic = "force-dynamic";

export default async function Page(props: ReportProps) {
  const context = await reportContext(props, "hall");
  return (
    <ReportShell title="Аналитика зала" active="hall" context={context}>
      {!context.denied && !context.unavailable && <HallReport {...context} />}
    </ReportShell>
  );
}
