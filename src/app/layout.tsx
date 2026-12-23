import { BRAND_NAME } from "@/lib/brand";
import { PUBLIC_ORIGIN } from "@/lib/public-origin";
import type { Metadata } from "next";
import { Manrope, Rubik } from "next/font/google";
import { Footer } from "@/components/Footer";
import { SiteChrome } from "@/components/SiteChrome";
import { getGuestMenu } from "@/lib/guest-menu";
import { getSiteSettings } from "@/lib/settings";
import "./globals.css";

export const metadata: Metadata = {
  title: `${BRAND_NAME} | Городское бистро`,
  description:
    `Городское бистро ${BRAND_NAME}. Выберите блюда, измените состав по вкусу и оформите заказ.`,
  metadataBase: new URL(PUBLIC_ORIGIN),
  alternates: { canonical: "/" }
};

export const dynamic = "force-dynamic";

const manrope = Manrope({
  subsets: ["cyrillic", "latin"],
  variable: "--font-manrope",
  display: "swap"
});

const rubik = Rubik({
  subsets: ["cyrillic", "latin"],
  weight: ["400", "500", "600", "700", "800", "900"],
  variable: "--font-rubik",
  display: "swap"
});

export default async function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [settings, guest] = await Promise.all([getSiteSettings(), getGuestMenu()]);
  const themeBootstrap = `(() => { const root = document.documentElement; if (!root) return; try { const saved = localStorage.getItem("karimoff_theme_preference_v2"); const theme = saved === "dark" || saved === "light" ? saved : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"; root.setAttribute("data-theme", theme); } catch { root.setAttribute("data-theme", ${JSON.stringify(settings.theme)}); } })();`;

  return (
    <html lang="ru" data-scroll-behavior="smooth" className={`${manrope.variable} ${rubik.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootstrap }} />
      </head>
      <body>
        <SiteChrome
          guest={guest}
          defaultTheme={settings.theme}
          maintenanceMode={process.env.MAINTENANCE_MODE === "true"}
          footer={<Footer settings={settings} />}
        >
          {children}
        </SiteChrome>
      </body>
    </html>
  );
}
