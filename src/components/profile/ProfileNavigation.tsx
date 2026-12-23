import Link from "next/link";
import { LayoutGrid, ReceiptText, Settings2, WalletCards } from "lucide-react";

const sections = [
  { key: "overview", href: "/profile", label: "Кабинет", icon: LayoutGrid },
  { key: "orders", href: "/profile/orders", label: "Заказы", icon: ReceiptText },
  { key: "loyalty", href: "/profile/loyalty", label: "Бонусы", icon: WalletCards },
  { key: "settings", href: "/profile?tab=settings", label: "Настройки", icon: Settings2 }
] as const;

export function ProfileNavigation({ current }: { current: typeof sections[number]["key"] }) {
  return (
    <nav className="profile-navigation" aria-label="Личный кабинет">
      {sections.map(({ key, href, label, icon: Icon }) => (
        <Link key={key} href={href} aria-current={current === key ? "page" : undefined}>
          <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
          <span>{label}</span>
        </Link>
      ))}
    </nav>
  );
}
