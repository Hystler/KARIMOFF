import Link from "next/link";
import { ArrowRight } from "lucide-react";

type HeroProps = {
  imageUrl?: string | null;
  title?: string | null;
  subtitle?: string | null;
};

export function Hero({ imageUrl, title, subtitle }: HeroProps) {
  const wasDefault = (text: string) => /^(Первый фастфуд, приготовленный для вас с любовью|Ресторанный вкус по цене обычного перекуса)\.?$/.test(text.trim());
  const heroTitle = !title || wasDefault(title) ? "Что сегодня на столе?" : title;
  const heroSubtitle = !subtitle || wasDefault(subtitle)
    ? process.env.ACORE_DEMO === "1" ? "Начните день с сырников, загляните на пасту в обед или закажите роллы к ужину." : "Заходите в бистро или закажите еду с собой. В меню можно выбрать добавки и посмотреть состав каждого блюда."
    : subtitle;

  return (
    <section className="relative mt-[68px] w-full overflow-hidden bg-karimoff-black sm:mt-[74px]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={imageUrl || "/assets/hero/acore-bistro.webp"}
        alt=""
        width={2060}
        height={763}
        loading="eager"
        fetchPriority="high"
        decoding="async"
        className="absolute inset-0 h-full w-full object-cover object-[70%_center] sm:object-[58%_center] lg:object-center"
      />
      <div className="hero-overlay absolute inset-0 bg-[linear-gradient(90deg,rgba(18,18,20,0.78)_0%,rgba(18,18,20,0.56)_42%,rgba(18,18,20,0.12)_76%),linear-gradient(180deg,rgba(18,18,20,0.16)_0%,rgba(18,18,20,0.25)_100%)]" />
      <div className="absolute inset-x-0 bottom-0 h-1 bg-[image:var(--acore-orbit)]" />

      <div className="container-page relative flex min-h-[340px] items-center py-7 sm:min-h-[370px] sm:py-9 lg:min-h-[390px]">
        <div className="min-w-0 max-w-[530px]">
          <h1 className="text-balance font-heading text-[clamp(2.25rem,4.6vw,4rem)] font-black leading-[1.04] text-white drop-shadow-[0_2px_18px_rgba(0,0,0,0.28)] sm:leading-[1.02]">
            {heroTitle}
          </h1>
          <p className="mt-4 max-w-[405px] text-base font-medium leading-7 text-white drop-shadow-[0_2px_14px_rgba(0,0,0,0.28)]">
            {heroSubtitle}
          </p>
          <Link href="/menu" className="public-button-primary mt-6">
            Всё меню <ArrowRight aria-hidden size={18} />
          </Link>
        </div>
      </div>
    </section>
  );
}
