import Link from "next/link";
import { DemoGuestAccess } from "@/components/auth/DemoGuestAccess";
import { demoGuestDestination, localDemoOrigin } from "@/lib/demo-guest";
import { AuthForm } from "@/components/auth/AuthForm";
import { Logo } from "@/components/Logo";
import { getConfiguredSocialProviders, logMaxAuthDiagnostics } from "@/lib/auth/social/config";
import { isStagingUiMode } from "@/lib/staging-ui-mode";

export const dynamic = "force-dynamic";

type LoginPageProps = {
  searchParams?: Promise<{
    next?: string;
    redirectTo?: string;
    returnTo?: string;
    socialError?: string;
  }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = searchParams ? await searchParams : {};
  const stagingUiMode = isStagingUiMode();
  if (!stagingUiMode) logMaxAuthDiagnostics("login");
  const socialErrors: Record<string, string> = {
    unavailable: "Этот способ входа пока не настроен.",
    rate_limit: "Слишком много попыток. Попробуйте позже.",
    cancelled: "Вы отменили вход через Telegram.",
    validation_failed: "Не удалось подтвердить вход через Telegram. Попробуйте ещё раз.",
    session_expired: "Сессия входа истекла. Попробуйте ещё раз.",
    start_failed: "Не удалось завершить вход. Попробуйте позже."
  };
  const returnTo = params.redirectTo ?? params.returnTo;

  if (localDemoOrigin(process.env)) {
    return <DemoGuestAccess returnTo={demoGuestDestination(returnTo ?? (params.next === "checkout" ? "/checkout" : null))} />;
  }

  return (
    <main className="min-h-screen bg-karimoff-cream px-5 pb-10 pt-24 text-karimoff-black sm:pt-28">
      <div className="mx-auto flex min-h-[calc(100vh-8rem)] w-full max-w-md flex-col justify-center">
        <div className="mb-5 flex items-center justify-between gap-4">
          <Logo />
          <Link href="/" className="text-sm font-semibold text-karimoff-muted transition hover:text-karimoff-orange-contrast">На главную</Link>
        </div>
        {stagingUiMode ? (
          <section className="rounded-lg border border-karimoff-line bg-white p-6 shadow-card">
            <p className="text-lg font-black">Вход не нужен</p>
            <p className="mt-2 text-sm leading-6 text-karimoff-muted">
              Для тестового оформления используется временный демо-профиль. Учётная запись и сессия не создаются.
            </p>
            <Link href="/menu" className="public-button-primary mt-5 w-full">Перейти в меню</Link>
          </section>
        ) : (
          <AuthForm
            mode="login"
            next={params.next}
            redirectTo={returnTo}
            socialProviders={getConfiguredSocialProviders()}
            socialError={params.socialError ? socialErrors[params.socialError] ?? "Не удалось выполнить вход." : null}
          />
        )}
      </div>
    </main>
  );
}
