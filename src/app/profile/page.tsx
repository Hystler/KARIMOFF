import { BRAND_NAME } from "@/lib/brand";
import Link from "next/link";
import Image from "next/image";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AvatarPreview } from "@/components/avatar/AvatarPreview";
import { CustomerOrdersLive } from "@/components/profile/CustomerOrdersLive";
import { getLoyaltyCardForCustomer } from "@/lib/loyalty-card";
import { getCustomerProfileData } from "@/lib/customer-data";
import { LoyaltyHistory } from "@/components/profile/LoyaltyHistory";
import { GuestBalance } from "@/components/profile/GuestBalance";
import { ProfileNavigation } from "@/components/profile/ProfileNavigation";
import { GuestFavourites } from "@/components/GuestFavourites";
import { formatNumber } from "@/lib/format";
import { getMoscowDateKey } from "@/lib/order-time";
import { getConfiguredSocialProviders } from "@/lib/auth/social/config";
import { getUserIdentities } from "@/lib/auth/social/identity";
import { SocialProviderIcon } from "@/components/auth/SocialProviderIcon";
import { ArrowRight, ChevronRight, LogOut, QrCode, ShoppingBag, UserRound, WalletCards } from "lucide-react";
import { TelegramLoginButton } from "@/components/auth/TelegramLoginButton";
import { MaxLoginButton } from "@/components/auth/MaxLoginButton";
import { logoutCustomerAction, unlinkSocialIdentityAction, updateMarketingConsentAction, updateCustomerDetailsAction } from "./actions";
import "./profile-theme.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `Личный кабинет | ${BRAND_NAME}`,
  robots: { index: false, follow: false }
};

type ProfilePageProps = {
  searchParams?: Promise<{ tab?: string; identity?: string; identity_error?: string; consent_saved?: string; avatar?: string; profile_saved?: string; profile_error?: string; error?: string }>;
};

export default async function ProfilePage({ searchParams }: ProfilePageProps) {
  const params = searchParams ? await searchParams : {};
  const showSettings = params.tab === "settings" || Boolean(params.identity || params.identity_error || params.consent_saved || params.error || params.profile_saved || params.profile_error);
  const { customer, account, avatar, orders, transactions, paidOrderCount, marketingConsent, loyaltyJoined, ordersError, transactionsError } = await getCustomerProfileData(showSettings ? "settings" : "overview");
  if (!customer) redirect("/login?redirectTo=/profile");
  // The QR endpoint issues the first card on demand. A reissued card needs a fresh image immediately.
  const card = loyaltyJoined
    ? await getLoyaltyCardForCustomer(customer.id).catch(() => ({ status: "unavailable" as const }))
    : null;
  const cardHint = card?.status === "revoked" ? "Перевыпустите QR-код карты"
    : card?.status === "unavailable" ? "QR-код временно недоступен"
    : loyaltyJoined ? "Покажите QR-код на кассе до оплаты" : "Копите баллы за покупки";
  const firstName = customer.name.trim().split(/\s+/)[0];
  const greeting = firstName ? `Привет, ${firstName}!` : "Привет!";

  return (
    <main className="profile-theme pt-24 sm:pt-28">
      <section className="container-page profile-page pb-16">
        <header className="profile-welcome flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            <Link href={showSettings ? "/profile/avatar" : "/profile?tab=settings"} aria-label={showSettings ? "Изменить аватар" : "Настройки профиля"} className="shrink-0 rounded-full">
              <AvatarPreview avatar={avatar} name={customer.name} size="md" />
            </Link>
            <div className="min-w-0">
              <h1 className="break-words text-3xl font-black leading-tight sm:text-4xl">{showSettings ? "Настройки" : greeting}</h1>
              <p className="profile-muted mt-1.5 text-sm font-medium">{showSettings ? "Управляйте своим профилем" : "Личный кабинет гостя ACORE"}</p>
            </div>
          </div>
          {!showSettings && <Link href="/menu" className="public-button-primary profile-menu-action px-5"><ShoppingBag size={17} aria-hidden="true" />Заказать из меню <ArrowRight size={17} aria-hidden="true" /></Link>}
        </header>
        <ProfileNavigation current={showSettings ? "settings" : "overview"} />
        {showSettings ? (
          <ProfileSettings customer={customer} avatar={avatar} marketingConsent={marketingConsent} params={params} />
        ) : (
          <div className="grid gap-5 sm:gap-6">
            {params.avatar === "saved" && <p className="profile-success text-sm font-semibold" role="status">Аватар сохранён.</p>}
            <div className="profile-overview-grid">
              <div className="grid min-w-0 content-start gap-5 sm:gap-6">
                <section className="profile-loyalty-card">
                  <div className="flex items-center justify-between gap-4">
                    <p className="font-heading text-base font-black tracking-tight">ACORE <span className="font-semibold">Bonus</span></p>
                    <WalletCards size={24} strokeWidth={1.7} aria-hidden="true" />
                  </div>
                  <div className="profile-loyalty-card-body">
                    <GuestBalance amount={loyaltyJoined ? account?.points_balance ?? 0 : 0} />
                    {loyaltyJoined && (!card || card.status === "active") && <Link href="/profile/loyalty" className="profile-card-qr" aria-label="Открыть QR-код карты гостя">
                      <Image src={`/api/loyalty/card/qr?v=${card?.tokenVersion ?? 1}`} loading="eager" width={104} height={104} unoptimized alt="QR-код карты гостя" />
                    </Link>}
                  </div>
                  <div className="profile-loyalty-card-footer">
                    <p className="max-w-[21ch] text-sm leading-5 font-semibold">{cardHint}</p>
                    <Link href="/profile/loyalty" className="profile-loyalty-button"><QrCode size={17} aria-hidden="true" />{loyaltyJoined ? "Открыть карту" : "Присоединиться"}<ChevronRight size={16} aria-hidden="true" /></Link>
                  </div>
                </section>
                <dl className="profile-surface profile-border profile-card profile-stats-grid">
                  <div><dt className="profile-muted text-xs font-semibold">Оплаченных заказов</dt><dd className="mt-1.5 font-heading text-2xl font-black tabular-nums">{formatNumber(paidOrderCount)}</dd></div>
                  <div><dt className="profile-muted text-xs font-semibold">Всего начислено</dt><dd className="mt-1.5 font-heading text-2xl font-black tabular-nums">{formatNumber(account?.total_earned ?? 0, 2)}</dd></div>
                </dl>
              </div>
              <div className="profile-orders-preview min-w-0">
                {ordersError ? <section className="profile-surface profile-border profile-card p-5 sm:p-6"><h2 className="text-xl font-black">Заказы</h2><p className="profile-muted mt-3 text-sm" role="alert">Не удалось загрузить заказы. <Link href="/profile/orders" className="profile-text-link">Открыть историю <ChevronRight size={16} /></Link></p></section> : <CustomerOrdersLive initialOrders={orders} preview key={orders[0]?.id ?? "empty"} />}
              </div>
            </div>
            <GuestFavourites />
            <LoyaltyHistory transactions={transactions} error={transactionsError} preview />
          </div>
        )}
      </section>
    </main>
  );
}

async function ProfileSettings({ customer, avatar, marketingConsent, params }: {
  customer: NonNullable<Awaited<ReturnType<typeof getCustomerProfileData>>["customer"]>;
  avatar: Awaited<ReturnType<typeof getCustomerProfileData>>["avatar"];
  marketingConsent: boolean;
  params: Awaited<NonNullable<ProfilePageProps["searchParams"]>>;
}) {
  const identities = await getUserIdentities(customer.id);
  const demo = process.env.ACORE_DEMO === "1";
  const configuredProviders = demo ? { telegram: false, max: false } : getConfiguredSocialProviders();
  const providerLabels = { telegram: "Telegram", max: "MAX" } as const;
  const today = getMoscowDateKey();
  return (
    <section className="profile-settings-grid">
      {demo && <p className="profile-border profile-demo-notice rounded-xl border p-4 text-sm leading-5">Это общий демопрофиль. Для знакомства с настройками используйте вымышленные данные.</p>}
      <div className="grid content-start gap-5 sm:gap-6">
        <section className="profile-surface profile-border profile-card p-5 sm:p-6">
          <h2 className="text-xl font-black">Личные данные</h2>
          <div className="mt-5 flex items-center gap-4">
            <AvatarPreview avatar={avatar} name={customer.name} size="md" />
            <div className="min-w-0"><p className="break-words font-bold">{customer.name}</p><Link href="/profile/avatar" className="profile-text-link mt-0.5">Изменить аватар <ChevronRight size={16} /></Link></div>
          </div>
          <form action={updateCustomerDetailsAction} className="mt-6 grid gap-4">
            <label className="profile-field-label">Имя<input className="profile-field" name="name" autoComplete="given-name" required minLength={2} maxLength={80} defaultValue={customer.name} /></label>
            <div className="profile-field-label">Телефон<p className="profile-field flex items-center gap-2" aria-label="Ваш номер телефона"><UserRound size={17} aria-hidden="true" />{customer.phone || "Не указан"}</p></div>
            <label className="profile-field-label">Дата рождения <span className="profile-muted font-medium">(необязательно)</span><input type="date" name="birthday" className="profile-field" autoComplete="bday" max={today} defaultValue={customer.birthday ?? ""} /></label>
            {params.profile_saved && <p className="profile-success text-sm font-semibold" role="status">Личные данные сохранены.</p>}
            {params.profile_error && <p className="profile-danger text-sm font-semibold" role="alert">{params.profile_error === "invalid" ? "Проверьте имя и дату рождения." : "Не удалось сохранить данные. Попробуйте ещё раз."}</p>}
            <button type="submit" className="public-button-primary justify-self-start px-5">Сохранить данные</button>
          </form>
        </section>
      </div>
      <div className="grid content-start gap-5 sm:gap-6">
        <section className="profile-surface profile-border profile-card p-5 sm:p-6">
          <div>
            <h2 className="text-xl font-black">Способы входа</h2>
            <p className="profile-muted mt-2 text-sm leading-6">Подключайте удобные способы входа и уведомлений о заказах.</p>
          </div>
          {params.identity === "linked" ? <p className="profile-success mt-4 text-sm font-semibold">Способ входа подключён.</p> : null}
          {params.identity === "unlinked" ? <p className="profile-success mt-4 text-sm font-semibold">Способ входа отключён.</p> : null}
          {params.identity_error ? <p className="profile-danger mt-4 text-sm font-semibold">Нельзя отключить последний доступный способ входа.</p> : null}
          <div className="mt-5 grid gap-3">
            {(["telegram", "max"] as const).map((provider) => {
              const identity = identities.find((item) => item.provider === provider);
              const isConfigured = configuredProviders[provider];
              return (
                <article key={provider} className="profile-border flex flex-col gap-4 border-t py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-3">
                    <span aria-hidden="true" className={`flex size-10 shrink-0 items-center justify-center rounded-lg text-white ${provider === "telegram" ? "bg-[#229ED9]" : "bg-[#7651C9]"}`}>
                      <SocialProviderIcon provider={provider} className="size-6" />
                    </span>
                    <div className="min-w-0">
                      <p className="font-black">{providerLabels[provider]}</p>
                      <p className="profile-muted mt-1 text-xs font-semibold">
                        {identity
                          ? provider === "telegram" && !isConfigured
                            ? "Вход подключён; Telegram Login не настроен"
                            : provider === "telegram" && identity.telegramBotUserIdPresent === false
                              ? "Вход подключён; подтвердите Telegram для уведомлений"
                              : "Подключено"
                          : demo ? "Недоступно в демопрофиле" : isConfigured ? "Не подключено" : "Будет доступно после настройки"}
                      </p>
                    </div>
                  </div>
                  {identity ? (
                    <div className="flex shrink-0 flex-wrap items-center gap-3">
                      <span className="profile-success-badge rounded-full px-3 py-2 text-xs font-bold">
                        {provider === "telegram" && (!isConfigured || identity.telegramBotUserIdPresent === false)
                          ? "Вход подключён"
                          : "Подключено"}
                      </span>
                      {provider === "telegram" && isConfigured ? (
                        <TelegramLoginButton
                          intent="link"
                          linkLabel={identity.telegramBotUserIdPresent === false ? "Подтвердить Telegram" : "Перепроверить Telegram"}
                          returnTo="/profile?identity=linked"
                          variant="compact"
                        />
                      ) : null}
                      {identities.some((item) => item.provider !== provider && (item.provider === "telegram" || item.provider === "max") && configuredProviders[item.provider]) ? (
                        <form action={unlinkSocialIdentityAction}>
                          <input type="hidden" name="provider" value={provider} />
                          <button type="submit" className="profile-unlink min-h-10 rounded-full border px-4 text-xs font-bold transition">Отключить</button>
                        </form>
                      ) : null}
                    </div>
                  ) : provider === "telegram" && isConfigured ? (
                    <div data-profile-provider="telegram" className="shrink-0">
                      <TelegramLoginButton intent="link" returnTo="/profile?tab=settings" variant="compact" />
                    </div>
                  ) : provider === "max" && isConfigured ? (
                    <div data-profile-provider="max" className="shrink-0">
                      <MaxLoginButton intent="link" returnTo="/profile?tab=settings" variant="compact" />
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        </section>

        <section className="profile-surface profile-border profile-card p-5 sm:p-6">
          <h2 className="text-xl font-black">Сообщения {BRAND_NAME}</h2>
          <p className="profile-muted mt-2 text-sm leading-6">
            Управляйте рассылкой акций и специальных предложений.
          </p>
          {params.consent_saved === "1" && <p className="profile-success mt-4 text-sm font-semibold" role="status">Настройки рассылки сохранены.</p>}
          {params.error && <p className="profile-danger mt-4 text-sm font-semibold" role="alert">Не удалось сохранить настройки рассылки. Попробуйте ещё раз.</p>}
          <form action={updateMarketingConsentAction} className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <label className="profile-muted flex items-start gap-3 text-sm font-semibold">
              <input
                type="checkbox"
                name="marketing_consent"
                defaultChecked={marketingConsent}
                className="mt-1 h-5 w-5 shrink-0 accent-karimoff-orange"
              />
              Хочу получать акции и предложения {BRAND_NAME}
            </label>
            <button
              type="submit"
              className="public-button-primary px-5"
            >
              Сохранить выбор
            </button>
          </form>
        </section>
        <form action={logoutCustomerAction} className="profile-border flex items-center justify-between gap-4 border-t py-5">
          <p className="profile-muted text-sm">Завершить сеанс на этом устройстве</p>
          <button type="submit" className="profile-unlink inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border px-4 text-sm font-bold"><LogOut size={17} aria-hidden="true" />Выйти</button>
        </form>
      </div>
    </section>
  );
}
