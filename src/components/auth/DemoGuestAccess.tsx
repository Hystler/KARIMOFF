"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useActionState } from "react";
import { enterDemoGuest } from "@/app/login/demo-actions";

export function DemoGuestAccess({ returnTo }: { returnTo: string }) {
  const [error, action, pending] = useActionState(enterDemoGuest, null);
  const checkout = returnTo === "/checkout";

  return (
    <main className="container-page flex min-h-[88svh] items-center justify-center pb-12 pt-28 sm:pt-32">
      <section className="grid w-full max-w-[980px] overflow-hidden rounded-panel bg-white shadow-card md:grid-cols-[1fr_1.05fr]">
        <Image src="/assets/bistro/evening.webp" alt="" width={621} height={621} loading="eager" fetchPriority="high"
          sizes="(min-width: 1024px) 480px, (min-width: 768px) 45vw, 94vw"
          className="h-[clamp(150px,40vw,240px)] w-full object-cover object-[center_67%] md:h-full" />
        <div className="flex flex-col justify-center p-6 sm:p-10 lg:p-12">
          <h1 className="text-balance font-heading text-[clamp(1.9rem,3.2vw,2.7rem)] font-bold leading-[1.06]">
            {checkout ? "Продолжить заказ" : "Личный кабинет"}
          </h1>
          <p className="mt-4 text-base leading-7 text-karimoff-muted">
            {checkout ? "Войдите под именем демогостя. Корзина сохранится, и вы сразу вернётесь к оформлению." :
              "Сохраняйте любимые блюда, повторяйте заказы и показывайте бонусную карту на кассе."}
          </p>
          <form action={action} className="mt-6">
            <input type="hidden" name="returnTo" value={returnTo} />
            <button disabled={pending} type="submit" className="public-button-primary w-full">
              {pending ? "Входим…" : "Войти в демопрофиль"}
              {!pending && <ArrowRight size={18} aria-hidden />}
            </button>
            {error && <p role="alert" className="mt-3 text-sm font-semibold text-red-700">{error}</p>}
          </form>
          <p className="mt-4 text-sm leading-6 text-karimoff-muted">
            Это общий тестовый профиль. Используйте вымышленные данные. Оплата отключена.
          </p>
          <Link href="/menu" className="mt-4 inline-flex min-h-11 items-center self-start text-sm font-bold text-karimoff-orange-contrast hover:underline">
            Вернуться в меню
          </Link>
        </div>
      </section>
    </main>
  );
}
