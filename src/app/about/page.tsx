import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PageHero } from "@/components/PageHero";
import styles from "@/components/marketing/Bistro.module.css";
import { BRAND_NAME } from "@/lib/brand";
import { getSiteSettings } from "@/lib/settings";

export const metadata = {
  title: `О бистро ${BRAND_NAME}`,
  description: "Городское бистро для завтраков, обедов и ужинов. Заходите по пути или собирайтесь за большим столом.",
  alternates: { canonical: "/about" }
};

const stories = [
  {
    title: "Утро у окна",
    image: "breakfast",
    alt: "Румяные сырники с ягодами, сметаной и чашкой кофе",
    body: "Иногда на завтрак есть целый час. Тогда можно устроиться у окна, заказать сырники с ягодами и читать, пока остывает кофе. А если до первой встречи десять минут, соберём завтрак с собой.",
    link: "/menu",
    action: "Выбрать завтрак"
  },
  {
    title: "У каждого свой обед",
    image: "pass",
    alt: "Повар добавляет свежий базилик к двум разным порциям пасты",
    body: "Один любит побольше сыра, другой просит убрать лук. Откройте блюдо в меню и выберите, что оставить или добавить. Вес порции, калорийность и цена изменятся сразу.",
    link: "/menu",
    action: "Собрать свой заказ"
  },
  {
    title: "Вечером встречаемся здесь",
    image: "evening",
    alt: "Вид с улицы на друзей за ужином у освещённого окна бистро",
    body: "Кто-то берёт пасту, кто-то заказывает роллы в центр стола, а на десерт просят две ложки. Нам нравится, что ради такого ужина можно просто позвонить друзьям по дороге домой.",
    link: "/profile",
    action: "Открыть личный кабинет"
  }
];

export default async function AboutPage() {
  const settings = await getSiteSettings();
  return (
    <main>
      <PageHero
        title={`Городское бистро ${BRAND_NAME}`}
        subtitle="Утром здесь пахнет кофе, в обед звенят тарелки, а к вечеру сдвигают столы для друзей. Заходите, когда проголодаетесь."
        ctaHref="/menu"
        ctaLabel="Посмотреть меню"
        imageUrl={settings.about_hero_image_url}
        fallbackImageUrl="/assets/bistro/about.webp"
        objectPosition="71% center"
      />
      {stories.map(({ title, alt, body, image, link, action }) => (
        <section className={`container-page ${styles.section} ${styles.story}`} key={image}>
          <Image src={`/assets/bistro/${image}.webp`} alt={alt} width={621} height={621}
            sizes="(min-width: 701px) 45vw, 94vw" />
          <div>
            <h2 className={styles.title}>{title}</h2>
            <p>{body}</p>
            <Link href={image === "breakfast" && process.env.ACORE_DEMO === "1" ? "/menu?category=breakfast" : link}
              className={styles.action}>
              {action} <ArrowRight size={17} aria-hidden />
            </Link>
          </div>
        </section>
      ))}
    </main>
  );
}
