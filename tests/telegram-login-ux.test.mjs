import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import test from "node:test";

const root = process.cwd();
const read = (path) => readFileSync(join(root, path), "utf8");

function importTypescriptScript(modulePath, body) {
  const moduleUrl = pathToFileURL(join(root, modulePath)).href;
  const result = spawnSync(
    process.execPath,
    ["--experimental-strip-types", "--input-type=module", "-e", `const subject = await import(${JSON.stringify(moduleUrl)});\n${body}`],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

test("social redirects preserve safe checkout returns and reject external redirects", () => {
  const output = importTypescriptScript("src/lib/auth/social/redirect.ts", `
    console.log(JSON.stringify([
      subject.sanitizeSocialRedirect("/checkout?step=delivery"),
      subject.sanitizeSocialRedirect("https://evil.example"),
      subject.sanitizeSocialRedirect("//evil.example")
    ]));
  `);
  assert.deepEqual(JSON.parse(output), ["/checkout?step=delivery", "/profile", "/profile"]);
});

test("Telegram is the primary human-readable login option and remains on the ACORE page", () => {
  const social = read("src/components/auth/SocialAuthButtons.tsx");
  const telegram = read("src/components/auth/TelegramLoginButton.tsx");
  const authForm = read("src/components/auth/AuthForm.tsx");
  assert.match(telegram, /Войти через Telegram/);
  assert.match(telegram, /Быстрый вход без ввода пароля/);
  assert.match(telegram, /Вход выполняется через официальный Telegram/);
  assert.match(telegram, /Мы не публикуем ничего от вашего имени/);
  assert.match(telegram, /Подтвердите вход в Telegram/);
  assert.match(telegram, /После подтверждения вернитесь сюда — вход завершится автоматически/);
  assert.match(telegram, /SocialProviderIcon provider="telegram"/);
  assert.match(telegram, /router\.replace\(nextPath/);
  assert.doesNotMatch(telegram, /window\.location\s*=|oauth\.telegram\.org\/auth/);
  assert.ok(social.indexOf("enabled.telegram") < social.indexOf("enabled.max"));
  assert.match(authForm, /<SocialAuthButtons/);
  assert.doesNotMatch(authForm, /passwordAction|name="password"/);
});

test("official Telegram Login Library is configured in Russian with profile, phone and write scopes", () => {
  const telegram = read("src/components/auth/TelegramLoginButton.tsx");
  assert.match(telegram, /https:\/\/oauth\.telegram\.org\/js\/telegram-login\.js\?5/);
  assert.match(telegram, /window\.Telegram\.Login\.auth/);
  assert.match(telegram, /lang: "ru"/);
  assert.match(telegram, /nonce: attempt\.nonce/);
  assert.match(telegram, /scope: \["profile", "phone", "write"\]/);
  assert.doesNotMatch(telegram, /CLIENT_SECRET|clientSecret|TELEGRAM_OIDC_CLIENT_SECRET/);
});

test("missing provider configuration hides social controls without a client error", () => {
  const social = read("src/components/auth/SocialAuthButtons.tsx");
  const config = read("src/lib/auth/social/config.ts");
  assert.match(social, /if \(!hasProviders\) return null/);
  assert.match(config, /getTelegramLoginLibraryConfig/);
  assert.match(config, /telegram: Boolean\(getTelegramLoginLibraryConfig\(\)\)/);
  assert.match(config, /max: Boolean\(getMaxAuthConfig\(\)\)/);
});

test("Telegram cancellation, expiry and identity conflict are human-readable", () => {
  const telegram = read("src/components/auth/TelegramLoginButton.tsx");
  assert.match(telegram, /Вы отменили вход через Telegram/);
  assert.match(telegram, /Время подтверждения истекло/);
  assert.match(telegram, /Этот Telegram уже связан с другим аккаунтом/);
  assert.match(telegram, /Не удалось завершить вход/);
  assert.doesNotMatch(telegram, />\s*(Success|Callback|OAuth|Token|Authorization failed)\s*</);
});

test("missing Telegram phone offers retry and support without a false SMS fallback", () => {
  const complete = read("src/components/auth/SocialCompleteForm.tsx");
  const consumeRoute = read("src/app/api/auth/social/telegram/consume/route.ts");
  assert.match(complete, /не передал подтверждённый номер телефона/);
  assert.match(complete, /По имени или username аккаунты не связываются/);
  assert.match(complete, /Связаться с рестораном/);
  assert.doesNotMatch(complete, /SMS|СМС|смс/);
  assert.match(consumeRoute, /status: resolution\.kind/);
  assert.match(consumeRoute, /readPendingSocialIdentity/);
});

test("Telegram identity admin view keeps account status and dates without social profile extras", () => {
  const telegram = read("src/lib/auth/social/telegram-library.ts");
  const detail = read("src/app/admin/customers/[id]/page.tsx");
  const list = read("src/app/admin/customers/CustomerCenter.tsx");
  assert.match(telegram, /displayName: claims\.name/);
  assert.match(telegram, /telegramBotUserId: normalizeTelegramBotUserId\(claims\.id\)/);
  assert.doesNotMatch(telegram, /givenName:|familyName:|metadata:/);
  assert.doesNotMatch(detail, /Telegram user ID|Имя \/ фамилия|Username|identity\.phone(?!Verified)/);
  assert.match(detail, /Подтверждение телефона/);
  assert.match(detail, /Первый вход \/ привязка/);
  assert.match(detail, /Последний вход/);
  assert.match(detail, /Привязан к профилю/);
  assert.match(list, /IdentityProviderBadge/);
  assert.doesNotMatch(`${detail}\n${list}`, /access_token|refresh_token|client_secret/i);
});

test("profile offers Telegram verification without replacing the existing login identity", () => {
  const identity = read("src/lib/auth/social/identity.ts");
  const profile = read("src/app/profile/page.tsx");
  const telegram = read("src/components/auth/TelegramLoginButton.tsx");
  assert.match(identity, /telegramBotUserIdPresent: Boolean\(row\.telegram_bot_user_id_present\)/);
  assert.match(profile, /Вход подключён; подтвердите Telegram для уведомлений/);
  assert.match(profile, /Вход подключён; Telegram Login не настроен/);
  assert.match(profile, /provider === "telegram" && isConfigured/);
  assert.match(profile, /identity\.telegramBotUserIdPresent === false \? "Подтвердить Telegram" : "Перепроверить Telegram"/);
  assert.match(identity, /providerIdentity\.user_id !== userId/);
  assert.match(identity, /userProviderIdentity\.provider_user_id !== claims\.providerUserId/);
  assert.match(telegram, /linkLabel\?: string/);
});

test("Telegram notifications use only a signed numeric profile id, never substitute OIDC sub", () => {
  const output = importTypescriptScript("src/lib/auth/social/telegram-protocol.ts", `
    console.log(JSON.stringify([987654321, "987654321", undefined, null, "@guest", "001", -1, 0,
      "1234123412341234123", "9e5", Number.MAX_SAFE_INTEGER + 1].map(subject.normalizeTelegramBotUserId)));
  `);
  assert.deepEqual(JSON.parse(output), ["987654321", "987654321", null, null, null, null, null, null, null, null, null]);
  const library = read("src/lib/auth/social/telegram-library.ts");
  assert.match(library, /providerUserId: claims\.sub/);
  assert.match(library, /telegramBotUserId: normalizeTelegramBotUserId\(claims\.id\)/);
  assert.ok(library.indexOf("claims = verifyTelegramIdToken") < library.indexOf("telegramBotUserId:"));
});
