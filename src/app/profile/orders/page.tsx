import { BRAND_NAME } from "@/lib/brand";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { CustomerOrdersLive } from "@/components/profile/CustomerOrdersLive";
import { ProfileNavigation } from "@/components/profile/ProfileNavigation";
import { getCurrentCustomer } from "@/lib/customer-auth";
import { getCustomerOrdersForCustomer } from "@/lib/customer-orders";
import "../profile-theme.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: `Мои заказы | ${BRAND_NAME}`,
  robots: { index: false, follow: false }
};
const PAGE_SIZE = 20;

export default async function CustomerOrdersPage({ searchParams }: { searchParams?: Promise<{ page?: string }> }) {
  const customer = await getCurrentCustomer();
  if (!customer) redirect(`/login?redirectTo=${encodeURIComponent("/profile/orders")}`);
  const requestedPage = Number((await searchParams)?.page ?? 1);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 && requestedPage <= 100_000 ? requestedPage : 1;
  const result = await getCustomerOrdersForCustomer(customer.id, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE);
  const orders = result.orders.slice(0, PAGE_SIZE);
  const hasMore = result.orders.length > PAGE_SIZE;
  if (!result.error && page > 1 && orders.length === 0) redirect("/profile/orders");

  return (
    <main className="profile-theme pt-24 sm:pt-28">
      <section className="container-page profile-page pb-16">
        <header className="profile-welcome">
          <h1 className="text-3xl font-black leading-tight sm:text-4xl">Мои заказы</h1>
          <p className="profile-muted mt-2 text-sm">Следите за текущим заказом и возвращайтесь к любимым блюдам.</p>
        </header>
        <ProfileNavigation current="orders" />
        {result.error ? (
          <div className="profile-error profile-card border p-5 text-sm font-semibold" role="alert">Не удалось загрузить заказы. Попробуйте обновить страницу.</div>
        ) : (
          <>
            <CustomerOrdersLive key={`${page}-${orders[0]?.id ?? "empty"}`} initialOrders={orders} live={page === 1} />
            {(hasMore || page > 1) && <nav className="mt-5 flex flex-wrap items-center justify-between gap-3" aria-label="Страницы заказов">
              {page > 1 ? <Link href={`/profile/orders?page=${page - 1}`} className="public-button-secondary public-button-compact"><ChevronLeft size={17} />Предыдущая</Link> : <span />}
              <span className="profile-muted text-sm font-semibold">Страница {page}</span>
              {hasMore ? <Link href={`/profile/orders?page=${page + 1}`} className="public-button-secondary public-button-compact">Следующая<ChevronRight size={17} /></Link> : <span />}
            </nav>}
          </>
        )}
      </section>
    </main>
  );
}
