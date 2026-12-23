type DemoEnvironment = Readonly<Record<string, string | undefined>>;

// A demo flag by itself must never grant access to a customer on an ordinary site.
export function localDemoOrigin(environment: DemoEnvironment) {
  if (environment.ACORE_DEMO !== "1" || environment.STAGING_UI_MODE === "true" ||
      environment.PAYMENTS_ENABLED !== "false" || environment.ORDER_STATUS_NOTIFICATIONS_ENABLED !== "false") return null;
  try {
    const site = new URL(environment.APP_ORIGIN ?? "");
    const db = new URL(environment.DATABASE_URL ?? "");
    if (site.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(site.hostname) ||
        site.origin !== environment.APP_ORIGIN || !["postgresql:", "postgres:"].includes(db.protocol) ||
        db.hostname !== "127.0.0.1" || db.pathname !== "/acore_demo" || db.search || db.hash) return null;
    return site.origin;
  } catch {
    return null;
  }
}

const guestDestinations = ["/profile", "/profile/orders", "/profile/loyalty", "/profile?tab=settings", "/checkout", "/menu", "/"];

export function demoGuestDestination(value: unknown) {
  return typeof value === "string" && guestDestinations.includes(value) ? value : "/profile";
}
