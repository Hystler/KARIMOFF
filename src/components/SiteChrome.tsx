"use client";

import { usePathname } from "next/navigation";
import { Header } from "./Header";
import { CookieConsentBanner } from "./CookieConsentBanner";
import { CartDrawer } from "./cart/CartDrawer";
import { CartProvider } from "./cart/CartProvider";
import { MaintenanceBanner } from "./MaintenanceBanner";
import { ThemeProvider } from "./theme/ThemeProvider";
import type { SiteTheme } from "@/lib/settings";

export function SiteChrome({
  children,
  defaultTheme,
  maintenanceMode,
  footer
}: {
  children: React.ReactNode;
  defaultTheme: SiteTheme;
  maintenanceMode: boolean;
  footer: React.ReactNode;
}) {
  const pathname = usePathname();
  const isAdmin = pathname.startsWith("/admin");
  const isOperational = pathname === "/pos" || pathname.startsWith("/kitchen") || pathname.startsWith("/display") || pathname === "/integrations/max/app";

  if (isAdmin || isOperational) {
    return (
      <ThemeProvider defaultTheme={defaultTheme}>
        <div className="admin-root min-h-screen">{children}</div>
        {maintenanceMode ? <MaintenanceBanner /> : null}
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider defaultTheme={defaultTheme}>
      <CartProvider>
        <a href="#main-content" className="skip-link">Перейти к содержимому</a>
        <Header />
        <div id="main-content" tabIndex={-1}>
          {children}
        </div>
        {footer}
        <CartDrawer />
        <CookieConsentBanner />
        {maintenanceMode ? <MaintenanceBanner /> : null}
      </CartProvider>
    </ThemeProvider>
  );
}
