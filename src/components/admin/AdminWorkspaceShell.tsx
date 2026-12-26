"use client";

import { BRAND_NAME } from "@/lib/brand";
import {
  Armchair,
  BellRing,
  BookOpenText,
  BriefcaseBusiness,
  Carrot,
  ChartPie,
  ChartSpline,
  ClipboardList,
  Cookie,
  CookingPot,
  CreditCard,
  IdCardLanyard,
  LayoutGrid,
  ListPlus,
  LogOut,
  MapPinHouse,
  MapPinned,
  Menu,
  MonitorSmartphone,
  Moon,
  NotebookTabs,
  ReceiptText,
  Search,
  Settings,
  Sparkles,
  Soup,
  Sun,
  Users,
  Warehouse,
  X
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { logoutAction } from "@/app/admin/login/actions";
import { useTheme } from "@/components/theme/ThemeProvider";
import { BrandAtom, BrandWordmark } from "@/components/Logo";
import type { CurrentStaff } from "@/lib/admin-auth";
import { DemoRoleSwitcher } from "@/components/operations/DemoRoleSwitcher";

const navigation = [
  { href: "/admin", label: "Обзор", icon: LayoutGrid, group: "Смена", roles: ["owner", "admin", "manager"] },
  { href: "/admin/reservations", label: "Зал и брони", icon: Armchair, group: "Смена", roles: ["owner", "admin", "manager", "cashier"] },
  { href: "/pos", label: "Касса POS", icon: MonitorSmartphone, group: "Смена", roles: ["owner", "admin", "manager", "cashier"] },
  { href: "/admin/kitchen", label: "Кухня", icon: CookingPot, group: "Смена", roles: ["owner", "admin", "manager", "cashier", "cook"] },
  { href: "/admin/orders", label: "Заказы", icon: ReceiptText, group: "Смена", roles: ["owner", "admin", "manager", "cashier"] },
  { href: "/admin/products", label: "Меню", icon: BookOpenText, group: "Меню и склад", roles: ["owner", "admin", "manager"] },
  { href: "/admin/ingredients", label: "Ингредиенты", icon: Carrot, group: "Меню и склад", roles: ["owner", "admin", "manager"] },
  { href: "/admin/ingredients/extras", label: "Допы к блюдам", icon: ListPlus, group: "Меню и склад", roles: ["owner", "admin"] },
  { href: "/admin/production", label: "Производство", icon: Soup, group: "Меню и склад", roles: ["owner", "admin", "manager"] },
  { href: "/admin/inventory", label: "Склад", icon: Warehouse, group: "Меню и склад", roles: ["owner", "admin", "manager"] },
  { href: "/admin/analytics/planning", label: "План закупок", icon: ClipboardList, group: "Меню и склад", roles: ["owner", "admin"] },
  { href: "/admin/analytics", label: "Аналитика", icon: ChartSpline, group: "Продажи и гости", roles: ["owner", "admin", "manager"] },
  { href: "/admin/assistant", label: "Умный помощник", icon: Sparkles, group: "Продажи и гости", roles: ["owner", "admin"] },
  { href: "/admin/economics", label: "Экономика", icon: ChartPie, group: "Продажи и гости", roles: ["owner", "admin", "manager"] },
  { href: "/admin/customers", label: "Гости и лояльность", icon: Users, group: "Продажи и гости", roles: ["owner", "admin", "manager"] },
  { href: "/admin/notifications", label: "Уведомления", icon: BellRing, group: "Продажи и гости", roles: ["owner", "admin"] },
  { href: "/admin/leads", label: "Заявки", icon: NotebookTabs, group: "Продажи и гости", roles: ["owner", "admin", "manager"] },
  { href: "/admin/staff", label: "Сотрудники", icon: IdCardLanyard, group: "Управление", roles: ["owner", "admin"] },
  { href: "/admin/delivery-zone", label: "Зона доставки", icon: MapPinned, group: "Управление", roles: ["owner", "admin"] },
  { href: "/admin/delivery-addresses", label: "Адреса доставки", icon: MapPinHouse, group: "Управление", roles: ["owner", "admin"] },
  { href: "/admin/integrations/evotor", label: "Кассовый терминал", icon: CreditCard, group: "Управление", roles: ["owner", "admin", "manager"] },
  { href: "/admin/vacancies", label: "Вакансии", icon: BriefcaseBusiness, group: "Управление", roles: ["owner", "admin", "manager"] },
  { href: "/admin/cookies", label: "Cookies", icon: Cookie, group: "Управление", roles: ["owner", "admin", "manager"] },
  { href: "/admin/settings", label: "Настройки", icon: Settings, group: "Управление", roles: ["owner", "admin", "manager"] }
] as const;

const roleLabels = {
  owner: "Владелец",
  admin: "Администратор",
  manager: "Управляющий",
  cashier: "Кассир",
  cook: "Повар"
};

export function AdminWorkspaceShell({ staff, demo = false, children }: { staff: CurrentStaff; demo?: boolean; children: ReactNode }) {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState("");
  const searchBox = useRef<HTMLInputElement>(null);
  const nav = useRef<HTMLElement>(null);
  const mobileToggle = useRef<HTMLButtonElement>(null);
  const closeMenu = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!isOpen) return;
    closeMenu.current?.focus();
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsOpen(false);
        mobileToggle.current?.focus();
      }
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [isOpen]);
  useEffect(() => {
    const list = nav.current;
    const active = list?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!list || !active || search) return;
    const top = active.getBoundingClientRect().top - list.getBoundingClientRect().top;
    if (top < 0) list.scrollTop += top - 12;
    else if (top + active.offsetHeight > list.clientHeight) list.scrollTop += top + active.offsetHeight - list.clientHeight + 12;
  }, [pathname, isOpen, search]);
  useEffect(() => {
    const find = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.code !== "KeyK" || window.innerWidth < 1024 || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      searchBox.current?.focus();
      searchBox.current?.select();
    };
    document.addEventListener("keydown", find);
    return () => document.removeEventListener("keydown", find);
  }, []);
  const items = navigation.filter((item) => {
    if (staff.demoRole === "waiter") return item.href === "/pos" || item.href === "/admin/reservations";
    return (item.roles as readonly string[]).includes(staff.role);
  });
  const normalize = (s: string) => s.trim().toLowerCase().replaceAll("ё", "е");
  const matches = items.filter(item => normalize(item.label + " " + item.group).includes(normalize(search)));
  const groups = Array.from(new Set(matches.map(item => item.group)));
  const activeHref = items.filter(({ href }) => pathname === href || (href === "/admin/customers" && pathname === "/admin/loyalty") || (href !== "/admin" && pathname.startsWith(`${href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  return (
    <div className="admin-workspace">
      {isOpen ? <button type="button" className="admin-sidebar-overlay" aria-label="Закрыть меню" onClick={() => setIsOpen(false)} /> : null}
      <aside className={`admin-sidebar ${isOpen ? "admin-sidebar-open" : ""}`}>
        <div className="workspace-brand flex shrink-0 items-center justify-between px-5">
          <Link href={staff.role === "cook" ? "/kitchen" : staff.role === "cashier" ? "/pos" : "/admin"} aria-label={BRAND_NAME} className="inline-flex min-h-11 items-center">
            <BrandWordmark inverse decorative size="sm" />
            {demo && <span className="ml-3 rounded-full bg-[#ded2ff] px-2.5 py-1 text-xs font-bold text-[#402179]">Демо</span>}
          </Link>
          <button type="button" ref={closeMenu} onClick={() => setIsOpen(false)} className="admin-sidebar-close" aria-label="Закрыть">
            <X size={20} />
          </button>
        </div>
        {items.length > 5 && <label className="workspace-search">
          <Search size={16} aria-hidden />
          <input ref={searchBox} type="search" placeholder="Найти раздел" aria-label="Поиск по разделам" value={search}
            onChange={e=>setSearch(e.target.value)}
            onKeyDown={e=>{
              if(e.key==="Escape" && search) { e.preventDefault(); e.stopPropagation(); setSearch(""); }
              if(e.key==="Enter") { e.preventDefault(); nav.current?.querySelector<HTMLAnchorElement>("a")?.click(); }
            }}/>
          {!search && <kbd aria-hidden>⌘ K</kbd>}
        </label>}
        <nav ref={nav} id="admin-menu" className="admin-nav" aria-label="Разделы администрирования">
          {!matches.length && <p className="workspace-no-result" role="status">Такого раздела нет</p>}
          {groups.map(group => (
            <div className="admin-nav-group" key={group}>
              {groups.length > 1 && <p>{group}</p>}
              {matches.filter(item => item.group === group).map(({ href, label, icon: Icon }) => {
                const active = activeHref === href;
                return (
                  <Link key={href} href={href} aria-current={active ? "page" : undefined} onClick={() => { setIsOpen(false); setSearch(""); }} className={`admin-nav-link ${active ? "admin-nav-link-active" : ""}`}>
                    <Icon aria-hidden size={19} strokeWidth={active ? 2.1 : 1.8} className="shrink-0" />
                    <span>{label}</span>
                    {href === "/admin/assistant" && <small className="assistant-beta">Бета</small>}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="admin-account">
          <span className="workspace-initial" aria-hidden>{staff.name.trim().charAt(0).toUpperCase()}</span>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-bold text-white">{staff.name}</p>
            <p className="mt-0.5 truncate text-xs text-white/60">{staff.demoRole ? "Демо ACORE" : roleLabels[staff.role]}</p>
          </div>
          <button type="button" className="admin-theme-toggle" onClick={toggleTheme} aria-label={theme === "dark" ? "Включить светлую тему" : "Включить тёмную тему"} title={theme === "dark" ? "Светлая тема" : "Тёмная тема"}>
            {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <form action={logoutAction}>
            <button type="submit" className="admin-logout" aria-label="Выйти" title="Выйти">
              <LogOut size={18} />
            </button>
          </form>
        </div>
      </aside>

      <div className="admin-main">
        <header className="admin-mobile-header">
          <button type="button" ref={mobileToggle} onClick={() => setIsOpen(true)} className="admin-mobile-menu" aria-expanded={isOpen} aria-controls="admin-menu" aria-label="Открыть меню">
            <Menu size={22} />
          </button>
          <BrandAtom />
          {staff.demoRole ? <DemoRoleSwitcher role={staff.demoRole} /> : (
            <div className="min-w-0">
              <p className="truncate text-sm font-black">{staff.name}</p>
              <p className="text-xs text-karimoff-muted">{demo && "Демо · "}{roleLabels[staff.role]}</p>
            </div>
          )}
          <button type="button" className="admin-mobile-theme" onClick={toggleTheme} aria-label={theme === "dark" ? "Включить светлую тему" : "Включить тёмную тему"} title={theme === "dark" ? "Светлая тема" : "Тёмная тема"}>
            {theme === "dark" ? <Sun size={19} /> : <Moon size={19} />}
          </button>
        </header>
        {staff.demoRole && (
          <div className="hidden justify-end px-7 pt-4 lg:flex">
            <DemoRoleSwitcher role={staff.demoRole} />
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
