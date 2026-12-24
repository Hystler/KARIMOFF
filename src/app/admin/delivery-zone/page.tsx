import { CircleAlert, CircleCheck, MapPinned } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DeliveryZonePreview } from "@/components/admin/DeliveryZonePreview";
import { getCurrentStaff } from "@/lib/admin-auth";
import { hasAvailableDeliveryAddresses } from "@/lib/delivery/address-whitelist";
import { getSiteSettings } from "@/lib/settings";
import { getDeliveryLocationSettings } from "@/lib/delivery/settings";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { referrer: "strict-origin-when-cross-origin" };

export default async function DeliveryZonePage() {
  const staff = await getCurrentStaff();
  if (!staff) redirect("/admin/login");
  if (!staff.legacy && !["owner", "admin"].includes(staff.role)) redirect("/admin");

  const [settings, site] = await Promise.all([getDeliveryLocationSettings(), getSiteSettings()]);
  const enabled = process.env.ACORE_DEMO !== "1" && settings?.enabled && site.delivery_enabled
    && site.delivery_coverage_enabled && await hasAvailableDeliveryAddresses(settings.locationId);
  return (
    <main className="admin-content admin-content-wide">
      <header className="admin-heading">
        <div>
          <p className="admin-eyebrow">Доставка · проверка конфигурации</p>
          <h1 className="flex items-center gap-3"><MapPinned size={27} />Зона доставки</h1>
          <p>Центр, радиус и исключения для основной точки.</p>
        </div>
        {enabled ? (
          <span className="inline-flex items-center gap-2 rounded-md bg-emerald-100 px-3 py-2 text-sm font-bold text-emerald-900">
            <CircleCheck size={16} /> Доставка включена
          </span>
        ) : (
          <span className="inline-flex items-center gap-2 rounded-md bg-amber-100 px-3 py-2 text-sm font-bold text-amber-900">
            <CircleAlert size={16} /> Доставка выключена
          </span>
        )}
      </header>
      {settings ? (
        <DeliveryZonePreview settings={settings} />
      ) : (
        <section className="mt-6 rounded-lg border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950">
          Настройки зоны не найдены. Проверьте, что основная точка активна и для неё задана зона доставки.
        </section>
      )}
    </main>
  );
}
