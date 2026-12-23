import { formatNumber } from "@/lib/format";

export function GuestBalance({ amount, card = false }: { amount: number; card?: boolean }) {
  const balance = formatNumber(amount, 2);
  const forms = { one: "балл", few: "балла", many: "баллов", other: "балла" };
  const form = new Intl.PluralRules("ru-RU").select(amount) as keyof typeof forms;

  return (
    <div className="profile-balance-container">
      <p className={card ? "profile-inverse-muted text-sm font-bold" : "profile-loyalty-label text-sm font-bold"}>
        {card ? "Баланс" : "Ваш баланс"}
      </p>
      <p className="profile-loyalty-balance font-heading font-black tabular-nums"
        style={{ fontSize: `min(${card ? 3 : 3.75}rem, ${(140 / balance.length).toFixed(2)}cqi)` }}>
        {balance}
      </p>
      <p className={card ? "profile-accent mt-2 text-sm font-bold" : "profile-loyalty-label mt-1 text-sm font-bold"}>
        {forms[form]}
      </p>
    </div>
  );
}
