import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, CircleDot, ChevronRight } from "lucide-react";
import { formatNumber } from "@/lib/format";
import type { LoyaltyTransaction } from "@/lib/loyalty";
import { loyaltyTransactionLabels, loyaltyTransactionReason } from "@/lib/loyalty-labels";

function formatDate(date: string) {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Moscow"
  }).format(new Date(date));
}

export function LoyaltyHistory({ transactions, error, preview = false }: {
  transactions: LoyaltyTransaction[];
  error?: string | null;
  preview?: boolean;
}) {
  const displayed = preview ? transactions.slice(0, 3) : transactions;
  return (
    <section className="profile-surface profile-border profile-card p-5 sm:p-6" id="loyalty-history">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-black">История баллов</h2>
        {preview && <Link href="/profile/loyalty#loyalty-history" className="profile-text-link">Все операции <ChevronRight size={16} /></Link>}
      </div>
      {error ? (
        <p className="profile-muted mt-5 text-sm" role="alert">Не удалось загрузить историю. Обновите страницу.</p>
      ) : displayed.length === 0 ? (
        <div className="profile-empty mt-4">
          <CircleDot size={24} className="profile-muted shrink-0" aria-hidden="true" />
          <div><p className="font-bold">Операций пока нет</p><p className="profile-muted mt-1 text-sm">Начисления за покупки появятся здесь.</p></div>
        </div>
      ) : (
        <ul className="profile-transaction-list mt-3">
          {displayed.map((transaction) => {
            const positive = transaction.points > 0;
            const Icon = positive ? ArrowDownLeft : ArrowUpRight;
            return (
              <li key={transaction.id} className="profile-border flex items-center gap-3 py-3.5">
                <span className={`profile-transaction-icon ${positive ? "profile-transaction-incoming" : ""}`}><Icon size={20} aria-hidden="true" /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">{loyaltyTransactionLabels[transaction.type]}</p>
                  <p className="profile-muted mt-0.5 text-xs leading-5">{loyaltyTransactionReason(transaction)} · {formatDate(transaction.created_at)}</p>
                </div>
                <p className={`${positive ? "profile-success" : ""} shrink-0 text-base font-black tabular-nums`}>{positive ? "+" : ""}{formatNumber(transaction.points, 2)}</p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
