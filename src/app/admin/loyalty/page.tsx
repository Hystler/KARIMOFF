import { redirect } from "next/navigation";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import { getAdminCustomers } from "@/lib/admin-customers";
import { getAdminLoyaltyTransactions } from "@/lib/loyalty";
import { readCustomerQuery, type CustomerSearchParams } from "@/lib/admin-customer-filters";
import { CustomerCenter } from "../customers/CustomerCenter";

export const dynamic = "force-dynamic";

export default async function AdminLoyaltyPage({ searchParams }: { searchParams: Promise<CustomerSearchParams> }) {
  if (!await isAdminAuthenticated()) redirect("/admin/login");
  const query = readCustomerQuery(await searchParams, "points");
  const [data, journal] = await Promise.all([getAdminCustomers(), getAdminLoyaltyTransactions(query.operation)]);
  return <CustomerCenter path="/admin/loyalty" query={query} {...data} transactions={journal.transactions} transactionsError={journal.error} />;
}
