import { BRAND_NAME, BRAND_SLUG } from "@/lib/brand";
import { ChevronLeft, ChevronRight, Download, QrCode, RotateCcw, ShieldCheck, WalletCards } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { Metadata } from "next";
import { BrandWordmark } from "@/components/Logo";
import { redirect } from "next/navigation";
import { getCurrentCustomer } from "@/lib/customer-auth";
import { ensureLoyaltyAccount } from "@/lib/loyalty";
import { ensureLoyaltyCard } from "@/lib/loyalty-card";
import { getWalletConfiguration } from "@/lib/wallet/config";
import { joinLoyaltyAction, rotateLoyaltyCardAction } from "./actions";
import { getCurrentConsentState } from "@/lib/legal-consents";
import { LEGAL_VERSION } from "@/lib/legal";
import { GuestBalance } from "@/components/profile/GuestBalance";
import { ProfileNavigation } from "@/components/profile/ProfileNavigation";
import { LoyaltyHistory } from "@/components/profile/LoyaltyHistory";
import { getCustomerLoyaltyHistory } from "@/lib/customer-data";
import "../profile-theme.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: `Мои бонусы | ${BRAND_NAME}`, robots: { index: false, follow: false } };

const HISTORY_PAGE_SIZE = 20;

export default async function LoyaltyCardPage({ searchParams }: { searchParams?: Promise<{ historyPage?: string; error?: string }> }) {
  const params = await searchParams;
  const requestedPage = Number(params?.historyPage ?? 1);
  const historyPage = Number.isSafeInteger(requestedPage) && requestedPage > 0 && requestedPage <= 100_000 ? requestedPage : 1;
  const customer = await getCurrentCustomer();
  if (!customer) redirect("/login?redirectTo=/profile/loyalty");
  const [consent, history] = await Promise.all([
    getCurrentConsentState(customer.id, "loyalty_rules"),
    getCustomerLoyaltyHistory(customer.id, HISTORY_PAGE_SIZE + 1, (historyPage - 1) * HISTORY_PAGE_SIZE)
  ]);
  if (!history.error && historyPage > 1 && !history.transactions.length) redirect("/profile/loyalty#loyalty-history");
  const historySection = <LoyaltyHistorySection history={history} page={historyPage} />;
  if (consent?.granted !== true || consent.document_version !== LEGAL_VERSION) {
    return (
      <main className="profile-theme pt-24 sm:pt-28">
        <section className="container-page profile-page pb-16">
          <header className="profile-welcome"><h1 className="text-3xl font-black leading-tight sm:text-4xl">Бонусы</h1><p className="profile-muted mt-2 text-sm">Карта гостя ACORE Bonus</p></header>
          <ProfileNavigation current="loyalty" />
          <div className="profile-surface profile-border profile-card max-w-2xl p-7 sm:p-10">
            <h2 className="text-2xl font-black">Присоединиться к программе лояльности</h2>
            <p className="profile-muted mt-4 text-sm leading-6">Участие добровольное. Нажимая кнопку, вы принимаете действующую версию <Link href="/legal/loyalty" className="profile-accent font-bold">правил программы</Link>. Выбор сохранится в профиле и не будет повторно запрашиваться для каждого заказа.</p>
            {params?.error && <p className="profile-danger mt-4 text-sm font-semibold" role="alert">Не удалось присоединиться. Попробуйте ещё раз.</p>}
            <form action={joinLoyaltyAction} className="mt-6"><button className="public-button-primary px-6">Присоединиться и принять правила</button></form>
            <Link href="/profile" className="public-button-secondary mt-3 px-6">Назад в профиль</Link>
          </div>
          {(history.transactions.length > 0 || history.error || historyPage > 1) && historySection}
        </section>
      </main>
    );
  }
  const [card, account] = await Promise.all([
    ensureLoyaltyCard(customer.id),
    ensureLoyaltyAccount(customer.id)
  ]);
  const wallet = getWalletConfiguration();

  return (
    <main className="profile-theme pt-24 sm:pt-28">
      <section className="container-page profile-page pb-16">
        <header className="profile-welcome">
          <h1 className="text-3xl font-black leading-tight sm:text-4xl">Мои бонусы</h1>
          <p className="profile-muted mt-2 text-sm">Карта гостя и история начислений.</p>
        </header>
        <ProfileNavigation current="loyalty" />

        <div className="mt-3 grid gap-4 sm:mt-5 sm:gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(320px,0.75fr)]">
          <section className="profile-inverse overflow-hidden rounded-2xl">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3 sm:px-6 sm:py-5">
              <div><BrandWordmark inverse size="sm" /><p className="mt-1 text-xs font-bold uppercase profile-inverse-muted">Карта гостя</p></div>
              <WalletCards className="profile-accent" size={30} />
            </div>
            <div className="grid gap-4 p-4 sm:grid-cols-[1fr_230px] sm:items-center sm:gap-6 sm:p-6">
              <div className="order-2 min-w-0 sm:order-1">
                <GuestBalance amount={account?.points_balance ?? 0} card />
                <div className="mt-8">
                  <p className="text-xs font-bold uppercase profile-inverse-muted">Владелец</p>
                  <p className="mt-2 truncate text-lg font-black">{customer.name}</p>
                  <p className="mt-5 text-xs font-bold uppercase profile-inverse-muted">Номер карты</p>
                  <p className="mt-2 font-mono text-base font-bold tracking-[0.12em]">{card.publicCode}</p>
                </div>
              </div>
              {card.status === "active" ? <div data-loyalty-qr className="order-1 mx-auto w-full max-w-[256px] rounded-lg p-3 sm:order-2" style={{ backgroundColor: "#FFFFFF" }}>
                <Image src={`/api/loyalty/card/qr?v=${card.tokenVersion}`} loading="eager" width={520} height={520} unoptimized alt={`QR-код карты гостя ${BRAND_NAME}`} className="aspect-square h-auto w-full" />
              </div> : <p className="profile-inverse-muted text-sm">Карта неактивна. Перевыпустите QR, чтобы использовать её снова.</p>}
            </div>
            {card.status === "active" && <p className="px-4 pb-4 text-sm leading-5 text-white/70 sm:px-6 sm:pb-6">Покажите QR кассиру до оплаты. Оплата баллами пока недоступна.</p>}
          </section>

          <aside className="space-y-5">
            {card.status === "active" && (
              <section className="profile-surface profile-border profile-card p-5">
                <div className="flex items-start gap-3"><span className="profile-transaction-icon"><QrCode size={22} /></span><div><h2 className="text-xl font-black">Всегда под рукой</h2><p className="profile-muted mt-2 text-sm leading-6">Откройте карту на телефоне или сохраните QR. На кассе достаточно показать код.</p></div></div>
                <a href="/api/loyalty/card/qr?download=1" download={`${BRAND_SLUG}-${card.publicCode}.svg`} className="public-button-secondary mt-5 w-full px-5"><Download size={18} />Скачать QR</a>
              </section>
            )}

            {card.status === "active" && (wallet.apple || wallet.google) && (
              <section className="profile-surface profile-border profile-card p-5">
                <h2 className="text-xl font-black">Добавить в Wallet</h2>
                <p className="profile-muted mt-2 text-sm leading-6">В Wallet сохраняются номер карты, баланс на момент добавления и тот же QR.</p>
                <div className="mt-5 grid gap-3">
                  {wallet.apple ? <a href="/api/loyalty/wallet/apple" className="public-button-primary w-full px-5"><WalletCards size={18} />Apple Wallet</a> : null}
                  {wallet.google ? <a href="/api/loyalty/wallet/google" className="public-button-secondary w-full px-5"><WalletCards size={18} />Google Wallet</a> : null}
                </div>
              </section>
            )}

            <section className="profile-surface profile-border profile-card p-5">
              <div className="flex items-start gap-3"><ShieldCheck className="mt-0.5 shrink-0" size={21} /><p className="text-sm leading-6">QR не содержит телефон и не позволяет списать баллы. При перевыпуске старый код перестанет работать. Сохраните новый QR вместо прежнего.</p></div>
              <form action={rotateLoyaltyCardAction} className="mt-4">
                <button type="submit" className="public-button-secondary public-button-compact px-4"><RotateCcw size={17} />Перевыпустить QR</button>
              </form>
            </section>
          </aside>
        </div>
        {historySection}
      </section>
    </main>
  );
}

function LoyaltyHistorySection({ history, page }: { history: Awaited<ReturnType<typeof getCustomerLoyaltyHistory>>; page: number }) {
  const hasMore = history.transactions.length > HISTORY_PAGE_SIZE;
  return (
    <div className="mt-6">
      <LoyaltyHistory transactions={history.transactions.slice(0, HISTORY_PAGE_SIZE)} error={history.error} />
      {!history.error && (hasMore || page > 1) && <nav className="mt-5 flex flex-wrap items-center justify-between gap-3" aria-label="Страницы истории баллов">
        {page > 1 ? <Link href={`/profile/loyalty?historyPage=${page - 1}#loyalty-history`} className="public-button-secondary public-button-compact"><ChevronLeft size={17} />Предыдущая</Link> : <span />}
        <span className="profile-muted text-sm font-semibold">Страница {page}</span>
        {hasMore ? <Link href={`/profile/loyalty?historyPage=${page + 1}#loyalty-history`} className="public-button-secondary public-button-compact">Следующая<ChevronRight size={17} /></Link> : <span />}
      </nav>}
    </div>
  );
}
