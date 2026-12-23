import { redirect } from "next/navigation";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import { getAdminCustomers } from "@/lib/admin-customers";
import { readCustomerQuery, type CustomerSearchParams } from "@/lib/admin-customer-filters";
import { CustomerCenter } from "./CustomerCenter";

export const dynamic = "force-dynamic";

export default async function AdminCustomersPage({ searchParams }: { searchParams: Promise<CustomerSearchParams> }) {
  if (!await isAdminAuthenticated()) redirect("/admin/login");
  const query = readCustomerQuery(await searchParams);
  const data = await getAdminCustomers();
  return <CustomerCenter path="/admin/customers" query={query} {...data} />;
}
