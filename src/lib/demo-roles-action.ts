"use server";

import { headers } from "next/headers";
import { getCurrentStaff, setDemoRole } from "./admin-auth";
import { demoRoles, isDemoRole, type DemoRole } from "./demo-roles";
import { getOrderLocations } from "./order-flow/queries";

export async function switchDemoRole(role: DemoRole, locationId?: string) {
  const request = await headers();
  if (request.get("origin") !== `http://${request.get("host")}` || !isDemoRole(role)) return null;
  const staff = await getCurrentStaff();
  if (!staff?.demoRole) return null;

  const locations = await getOrderLocations();
  const selected = locationId || staff.demoLocationId;
  const location = locations.find(item => item.id === selected || item.key === selected)
    ?? locations.find(item => item.isDefault) ?? locations[0];
  await setDemoRole(role, location?.id ?? "");
  const effectiveRole = demoRoles[role].role;
  const path = effectiveRole === "cashier" ? "/pos" : effectiveRole === "cook" ? "/kitchen" : "/admin";
  return location ? `${path}?location=${encodeURIComponent(location.id)}` : path;
}
