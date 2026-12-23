import { MenuReport } from "@/components/admin/analytics/MenuReport";
import { ReportShell } from "@/components/admin/analytics/ReportShell";
import { reportContext, type ReportProps } from "@/lib/analytics/workspace";

export const dynamic = "force-dynamic";

export default async function Page(props: ReportProps) {
  const context = await reportContext(props, "sales");
  return (
    <ReportShell title="Эффективность меню" active="menu" context={context}>
      {!context.denied && !context.unavailable && <MenuReport {...context} />}
    </ReportShell>
  );
}
