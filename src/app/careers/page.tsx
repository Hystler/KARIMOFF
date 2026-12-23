import Image from "next/image";
import { BRAND_NAME } from "@/lib/brand";
import { LeadForm } from "@/components/LeadForm";
import { PageHero } from "@/components/PageHero";
import { EnquiryLink } from "@/components/marketing/EnquiryLink";
import styles from "@/components/marketing/Bistro.module.css";
import { getSiteSettings } from "@/lib/settings";
import { formatVacancySalary, getActiveVacancies, type Vacancy } from "@/lib/vacancies";

export const metadata = {
  title: `Работа в ${BRAND_NAME}`,
  description: "Познакомьтесь с командой бистро и выберите вакансию. Расскажите, чем хотите заниматься и когда вам удобно работать.",
  alternates: { canonical: "/careers" }
};

function jobImage(vacancy: Vacancy) {
  if (/барист|кофе|бармен/i.test(vacancy.title)) return "barista";
  if (/официант|хостес|кассир/i.test(vacancy.title)) return "service";
  if (/менеджер|администратор|управляющ/i.test(vacancy.title)) return "manager";
  if (/повар|пекарь|кондитер|су-шеф/i.test(vacancy.title)) return "cook";
  return "lunch";
}

export default async function CareersPage() {
  const [{ vacancies }, settings] = await Promise.all([getActiveVacancies(), getSiteSettings()]);
  return (
    <main>
      <PageHero
        title={`Работа в ${BRAND_NAME}`}
        subtitle="Любите готовить, варить кофе или встречать гостей? Выбирайте, где хотите начать. Расскажем, как устроена смена, и познакомим с командой."
        ctaHref={vacancies.length ? "#vacancies" : "#lead"}
        ctaLabel={vacancies.length ? "Смотреть вакансии" : "Рассказать о себе"}
        imageUrl={settings.careers_hero_image_url}
        fallbackImageUrl="/assets/bistro/careers.webp"
        objectPosition="70% 25%"
      />
      <section id="vacancies" className={`container-page ${styles.section}`}>
        <h2 className={styles.title}>{vacancies.length ? "Кого мы ищем" : "Давайте знакомиться"}</h2>
        {vacancies.length ? (
          <div className={styles.jobs}>
            {vacancies.map((vacancy) => {
              const terms = [...new Set([
                vacancy.department, vacancy.location, vacancy.schedule || vacancy.employment_type,
                formatVacancySalary(vacancy)
              ].filter(Boolean))].join(" · ");
              return (
                <article key={vacancy.id} className={styles.job}>
                  <Image src={`/assets/bistro/${jobImage(vacancy)}.webp`} alt="" width={762} height={506}
                    sizes="(min-width: 701px) 46vw, 94vw" />
                  <h3>{vacancy.title}</h3>
                  {terms && <p className={styles.terms}>{terms}</p>}
                  {vacancy.description && <p>{vacancy.description}</p>}
                  {(vacancy.requirements || vacancy.responsibilities || vacancy.benefits) && (
                    <details>
                      <summary>Подробнее о работе</summary>
                      {vacancy.responsibilities && <p><b>Задачи</b><br />{vacancy.responsibilities}</p>}
                      {vacancy.requirements && <p><b>Что важно</b><br />{vacancy.requirements}</p>}
                      {vacancy.benefits && <p><b>Что предлагаем</b><br />{vacancy.benefits}</p>}
                    </details>
                  )}
                  <EnquiryLink interest="career" subject={vacancy.title}>Откликнуться</EnquiryLink>
                </article>
              );
            })}
          </div>
        ) : (
          <p className="mt-4 max-w-xl leading-7 text-karimoff-muted">
            Сейчас открытых вакансий нет. Если вам интересна работа на кухне, за кофейной стойкой или в зале, оставьте свои контакты.
          </p>
        )}
      </section>
      <LeadForm defaultInterest="career" />
    </main>
  );
}
