import Image from "next/image";
import { BRAND_NAME } from "@/lib/brand";
import { LeadForm } from "@/components/LeadForm";
import { PageHero } from "@/components/PageHero";
import { EnquiryLink } from "@/components/marketing/EnquiryLink";
import styles from "@/components/marketing/Bistro.module.css";
import { getSiteSettings } from "@/lib/settings";

export const metadata = {
  title: `Для бизнеса | ${BRAND_NAME}`,
  description: "Обеды для команды, фуршеты и выездные точки на фестивалях. Подберём меню и рассчитаем стоимость на гостя.",
  alternates: { canonical: "/business" }
};

const formats = [
  {
    title: "Корпоративные заказы",
    image: "office",
    alt: "Порционные обеды с курицей, овощами и десертом в коробках с лиловой лентой",
    text: "Соберём обеды для команды в отдельные боксы. Согласуем варианты меню, подпишем каждую порцию и привезём к перерыву.",
    action: "Подобрать обеды"
  },
  {
    title: "Мероприятия",
    image: "event",
    alt: "Фуршет с мини-брускеттами на открытии выставки",
    text: "Устроим кофе-брейк между докладами или фуршет после презентации. Рассчитаем порции на гостя и договоримся о подаче по времени.",
    action: "Обсудить мероприятие"
  },
  {
    title: "Поп-ап точки",
    image: "popup",
    alt: "Сотрудник выездной точки передаёт гостю боул на летнем фестивале",
    text: "Откроем выездное бистро на маркете или фестивале. Подберём блюда, которые удобно есть на ходу, и спланируем работу стойки в часы пик.",
    action: "Пригласить на площадку"
  }
];

export default async function BusinessPage() {
  const settings = await getSiteSettings();

  return (
    <main>
      <PageHero
        title={`${BRAND_NAME} для бизнеса`}
        subtitle="От обеда в офисе до ужина на открытии выставки. Расскажите о встрече, а мы предложим меню и рассчитаем бюджет на гостя."
        ctaHref="#lead"
        ctaLabel="Запросить меню и смету"
        imageUrl={settings.business_hero_image_url}
        fallbackImageUrl="/assets/bistro/business.webp"
        objectPosition="74% center"
      />
      <section aria-label="Форматы сотрудничества" className={`container-page ${styles.section} ${styles.formats}`}>
        {formats.map(({ title, image, alt, text, action }) => (
          <article key={image} className={styles.format}>
            <Image src={`/assets/bistro/${image}.webp`} alt={alt} width={762} height={506}
              sizes="(min-width: 961px) 390px, (min-width: 701px) 38vw, 94vw" />
            <h2>{title}</h2>
            <p>{text}</p>
            <EnquiryLink interest="b2b" subject={title}>{action}</EnquiryLink>
          </article>
        ))}
      </section>
      <LeadForm defaultInterest="b2b" />
    </main>
  );
}
