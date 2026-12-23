import "server-only";

import { getCurrentCustomer } from "@/lib/customer-auth";
import { getCurrentConsentState } from "@/lib/legal-consents";
import { getCustomerAvatar } from "@/lib/avatar";
import { defaultAvatar, type AvatarConfig } from "@/lib/avatar-schema";
import { getLoyaltyAccount, type LoyaltyAccount, type LoyaltyTransaction } from "@/lib/loyalty";
import { formatMissingTableError } from "@/lib/database/errors";
import { createDatabaseServerClient } from "@/lib/database/server";
import { getPostgresSql } from "@/lib/postgres/server";
import { getCustomerOrdersForCustomer, type CustomerOrder } from "@/lib/customer-orders";
import { LEGAL_VERSION } from "@/lib/legal";

function normalizeTransaction(row: Record<string, unknown>): LoyaltyTransaction {
  return {
    id: String(row.id),
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    customer_id: String(row.customer_id),
    order_id: typeof row.order_id === "string" ? row.order_id : null,
    type: row.type === "spend" || row.type === "adjust" ? row.type : "earn",
    points: Number(row.points ?? 0),
    description: typeof row.description === "string" ? row.description : null
  };
}

export async function getCustomerLoyaltyHistory(customerId: string, limit = 50, offset = 0) {
  const database = createDatabaseServerClient();
  if (!database) return { transactions: [] as LoyaltyTransaction[], error: "База данных не подключена." };

  try {
    const sql = getPostgresSql();
    const rows = await sql<Record<string, unknown>[]>`
      select id, created_at, customer_id, order_id, type, points, description
      from public.loyalty_transactions where customer_id = ${customerId}::uuid
      order by created_at desc, id desc
      limit ${Math.max(1, Math.min(100, limit))} offset ${Math.max(0, Math.trunc(offset))}
    `;
    return { transactions: rows.map(normalizeTransaction), error: null };
  } catch (error) {
    return {
      transactions: [] as LoyaltyTransaction[],
      error: formatMissingTableError(error instanceof Error ? error.message : "Не удалось загрузить историю баллов.", "loyalty_transactions")
    };
  }
}

export async function getCustomerProfileData(view: "overview" | "settings" = "overview") {
  const customer = await getCurrentCustomer();
  const empty = {
    account: null as LoyaltyAccount | null,
    avatar: defaultAvatar,
    orders: [] as CustomerOrder[],
    transactions: [] as LoyaltyTransaction[],
    paidOrderCount: null as number | null,
    marketingConsent: false,
    loyaltyJoined: false,
    ordersError: null as string | null,
    transactionsError: null as string | null,
    error: null as string | null
  };

  if (!customer) return { customer, ...empty };

  const database = createDatabaseServerClient();
  if (!database) {
    const error = "База данных не подключена.";
    return { customer, ...empty, ordersError: error, transactionsError: error, error };
  }

  if (view === "settings") {
    const [avatarResult, marketing] = await Promise.all([
      getCustomerAvatar(customer.id),
      getCurrentConsentState(customer.id, "marketing")
    ]);
    return {
      ...empty,
      customer,
      avatar: avatarResult.avatar as AvatarConfig,
      marketingConsent: marketing?.granted === true && marketing.document_version === LEGAL_VERSION
    };
  }

  const [account, loyaltyConsent, avatarResult, customerOrders, history, paidOrders] = await Promise.all([
    getLoyaltyAccount(customer.id),
    getCurrentConsentState(customer.id, "loyalty_rules"),
    getCustomerAvatar(customer.id),
    getCustomerOrdersForCustomer(customer.id, 50, 0, "preview"),
    getCustomerLoyaltyHistory(customer.id, 3),
    database.from("orders").select("id", { count: "exact", head: true })
      .eq("customer_id", customer.id).in("payment_status", ["paid", "partially_refunded", "refunded"])
  ]);

  return {
    customer,
    account,
    avatar: avatarResult.avatar as AvatarConfig,
    marketingConsent: false,
    loyaltyJoined: loyaltyConsent?.granted === true && loyaltyConsent.document_version === LEGAL_VERSION,
    orders: customerOrders.orders,
    paidOrderCount: paidOrders.error ? null : paidOrders.count,
    transactions: history.transactions,
    ordersError: customerOrders.error,
    transactionsError: history.error,
    error: customerOrders.error || history.error || null
  };
}
