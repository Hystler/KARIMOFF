"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { writeAuditLog } from "@/lib/audit";
import { clearCustomerSession, getCurrentCustomer } from "@/lib/customer-auth";
import { getShortUserAgent, isChecked, recordLegalConsents } from "@/lib/legal-consents";
import { getPostgresSql } from "@/lib/postgres/server";
import { createDatabaseServerClient } from "@/lib/database/server";
import { customerBirthday } from "@/lib/customer-birthday";
import { getMoscowDateKey } from "@/lib/order-time";
import { assertTrustedRequestOrigin } from "@/lib/security/csrf";
import { isSocialProvider } from "@/lib/auth/social/types";
import { canUnlinkPublicSocialMethod } from "@/lib/auth/social/linking-rules";
import { getConfiguredSocialProviders } from "@/lib/auth/social/config";

export async function updateCustomerDetailsAction(formData: FormData) {
  await assertTrustedRequestOrigin();
  const customer = await getCurrentCustomer();
  if (!customer) redirect("/login?redirectTo=/profile");

  const nameValue = formData.get("name");
  const birthdayValue = formData.get("birthday");
  const name = typeof nameValue === "string" ? nameValue.trim() : "";
  const birthday = typeof birthdayValue === "string" ? birthdayValue.trim() : "";
  const today = getMoscowDateKey();
  const validBirthday = !birthday || (customerBirthday(birthday) !== null && birthday <= today);
  if (name.length < 2 || name.length > 80 || !validBirthday || typeof birthdayValue !== "string") {
    redirect("/profile?tab=settings&profile_error=invalid");
  }

  const database = createDatabaseServerClient();
  if (!database) redirect("/profile?tab=settings&profile_error=unavailable");
  const { data, error } = await database.from("customers")
    .update({ name, birthday: birthday || null, updated_at: new Date().toISOString() })
    .eq("id", customer.id).select("id").maybeSingle();
  if (error || !data) redirect("/profile?tab=settings&profile_error=unavailable");

  await writeAuditLog({
    action: "customer.profile_updated", actorId: customer.id, actorType: "customer",
    entityId: customer.id, entityType: "customer", sourcePath: "/profile",
    metadata: { nameChanged: name !== customer.name, birthdayChanged: (birthday || null) !== customer.birthday }
  });
  revalidatePath("/profile");
  redirect("/profile?tab=settings&profile_saved=1");
}

export async function updateMarketingConsentAction(formData: FormData) {
  await assertTrustedRequestOrigin();
  const customer = await getCurrentCustomer();

  if (!customer) {
    redirect("/login?redirectTo=/profile");
  }

  const granted = isChecked(formData.get("marketing_consent"));
  const userAgent = await getShortUserAgent();
  const result = await recordLegalConsents({
    subjectId: customer.id,
    subjectType: "customer",
    sourcePath: "/profile",
    userAgent,
    consents: [{ type: "marketing", granted }]
  });

  if (!result.ok) {
    redirect(`/profile?error=${encodeURIComponent(result.message)}`);
  }

  await writeAuditLog({
    action: granted ? "consent.marketing_granted" : "consent.marketing_revoked",
    actorId: customer.id,
    actorType: "customer",
    entityId: customer.id,
    entityType: "legal_consent",
    metadata: { granted },
    sourcePath: "/profile",
    userAgent
  });
  revalidatePath("/profile");
  redirect("/profile?consent_saved=1");
}

export async function logoutCustomerAction() {
  await assertTrustedRequestOrigin();
  await clearCustomerSession();
  redirect("/");
}

export async function unlinkSocialIdentityAction(formData: FormData) {
  await assertTrustedRequestOrigin();
  const customer = await getCurrentCustomer();
  if (!customer) redirect("/login?redirectTo=/profile");
  if (process.env.ACORE_DEMO === "1") redirect("/profile?tab=settings");
  const provider = String(formData.get("provider") || "");
  if (!isSocialProvider(provider)) redirect("/profile?identity_error=invalid");

  const sql = getPostgresSql();
  const enabled = getConfiguredSocialProviders();
  const removed = await sql.begin(async (transaction) => {
    await transaction`select id from public.customers where id = ${customer.id}::uuid for update`;
    const identities = await transaction<{ provider: string }[]>`
      select provider
      from public.user_identities
      where user_id = ${customer.id}::uuid
        and provider in ('phone', 'telegram', 'max')
      for update
    `;
    if (!canUnlinkPublicSocialMethod(identities.map((identity) => identity.provider), provider, enabled)) {
      throw new Error("Нельзя удалить последний способ входа.");
    }
    const deleted = await transaction`
      delete from public.user_identities
      where user_id = ${customer.id}::uuid and provider = ${provider}
      returning id
    `;
    return deleted.length > 0;
  }).catch(() => false);

  if (!removed) redirect("/profile?identity_error=last_method");
  await writeAuditLog({
    action: "customer.identity_unlinked",
    actorId: customer.id,
    actorType: "customer",
    entityId: customer.id,
    entityType: "customer",
    metadata: { provider },
    sourcePath: "/profile"
  });
  revalidatePath("/profile");
  redirect("/profile?identity=unlinked");
}
