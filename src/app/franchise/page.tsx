import Image from "next/image";
import Link from "next/link";
import { ArrowDown } from "lucide-react";
import { BRAND_NAME } from "@/lib/brand";
import { LeadForm } from "@/components/LeadForm";
import { PageHero } from "@/components/PageHero";
import { FranchiseModel } from "@/components/marketing/FranchiseModel";
import styles from "@/components/marketing/Bistro.module.css";
import { getSiteSettings } from "@/lib/settings";

export const metadata = {
  title: `Франшиза ${BRAND_NAME} | Городское бистро`,
  description: "Сравните три формата заведения в демомодели. Проработаем смету запуска и расходы для вашей площадки.",
  alternates: { canonical: "/franchise" }
};

export default async function FranchisePage() {
  const settings = await getSiteSettings();
  return (
    <main>
      <PageHero
        title={`Откройте ${BRAND_NAME} в своём городе`}
        subtitle="Небольшой островок, корнер на фуд-корте или бистро с залом. Подберём формат под вашу площадку и рассчитаем, сколько нужно на старт."
        ctaHref="#model"
        ctaLabel="Сравнить форматы"
        imageUrl={settings.franchise_hero_image_url}
        fallbackImageUrl="/assets/bistro/franchise.webp"
        objectPosition="73% center"
      />

      <FranchiseModel />
      <section className={`container-page ${styles.section} ${styles.story}`}>
        <Image src="/assets/bistro/plan.webp" alt="Партнёры обсуждают план помещения за столом в бистро"
          width={621} height={621} sizes="(min-width: 701px) 45vw, 94vw" />
        <div>
          <h2 className={styles.title}>Что посчитаем для вашей точки</h2>
          <p>Начнём с места. Посмотрим на план помещения, условия аренды и поток гостей в разное время дня. Если вы ещё ищете площадку, подскажем, какую площадь и мощность кухни заложить.</p>
          <p>Составим смету на ремонт, оборудование и первую закупку. Покажем, как меняется результат при разной посещаемости и сколько заказов нужно для покрытия расходов.</p>
          <p>После выбора формата подготовим меню и техкарты, поможем собрать команду и проведём первые смены вместе.</p>
          <Link className={styles.action} href="#lead">Получить свой расчёт <ArrowDown size={17} aria-hidden /></Link>
        </div>
      </section>
      <LeadForm defaultInterest="franchise" />
    </main>
  );
}
