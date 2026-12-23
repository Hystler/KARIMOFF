import { redirect } from "next/navigation";
import { getCurrentStaff } from "@/lib/admin-auth";
import { boardFor, canManageRooms, diningLocations } from "@/lib/reservations/queries";
import { isStagingUiMode } from "@/lib/staging-ui-mode";
import { isMaintenanceMode } from "@/lib/maintenance";
import { ReservationWorkspace } from "@/components/admin/reservations/ReservationWorkspace";
import { validDate } from "@/lib/reservations/model";

export const dynamic = "force-dynamic";
export const metadata = { title: "Зал и брони · ACORE" };

export default async function ReservationsPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const staff = await getCurrentStaff();
  if (!staff) redirect("/admin/login?next=reservations");
  if (staff.role === "cook") redirect("/kitchen");
  const locations = await diningLocations(staff);
  if (!locations.length) {
    return (
      <main className="admin-content">
        <div className="admin-heading"><h1>Зал и брони</h1></div>
        <p>Нет доступных точек. Попросите владельца проверить доступ к заведению.</p>
      </main>
    );
  }
  const params = await searchParams;
  const location = locations.find(l => l.id === params.point) ?? locations[0];
  const day = typeof params.day === "string" && validDate(params.day) ? params.day : undefined;
  const view = params.view === "calendar" || params.view === "list" || params.view === "prep" ? params.view : "floor";
  const time = typeof params.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(params.time) ? params.time : undefined;
  return (
    <ReservationWorkspace
      initial={await boardFor(location, day)}
      initialView={view}
      initialTime={params.time === "now" ? null : time}
      initialRoom={typeof params.room === "string" ? params.room : undefined}
      locations={locations}
      manage={canManageRooms(staff)}
      readOnly={isMaintenanceMode() || isStagingUiMode()}
      demo={process.env.ACORE_DEMO === "1"}
    />
  );
}
