type HeroProps = {
  imageUrl?: string | null;
  title?: string | null;
  subtitle?: string | null;
};

export function Hero({ imageUrl, title, subtitle }: HeroProps) {
  const defaultTitle = "Первый фастфуд, приготовленный для вас с любовью";
  const defaultSubtitle = "Ресторанный вкус по цене обычного перекуса";
  const oldTitle = "Ресторанный вкус по цене обычного перекуса";
  const oldSubtitle = "Первый фастфуд, приготовленный для вас с любовью.";
  const oldSubtitleNoDot = "Первый фастфуд, приготовленный для вас с любовью";
  const heroTitle = !title || title === oldTitle ? defaultTitle : title;
  const heroSubtitle = !subtitle || subtitle === oldSubtitle || subtitle === oldSubtitleNoDot ? defaultSubtitle : subtitle;

  return (
    <section className="relative mt-[68px] w-full overflow-hidden bg-karimoff-black sm:mt-[74px]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={imageUrl || "/assets/hero/acore-kitchen.webp?v=92aa72c85c34"}
        alt=""
        width={1774}
        height={887}
        loading="eager"
        fetchPriority="high"
        decoding="async"
        className={`absolute inset-0 h-full w-full object-cover object-[58%_center] sm:object-[55%_center] ${imageUrl ? "lg:object-center" : "lg:object-[center_60%]"}`}
      />
      <div className="hero-overlay absolute inset-0 bg-[linear-gradient(90deg,rgba(18,18,20,0.78)_0%,rgba(18,18,20,0.56)_42%,rgba(18,18,20,0.12)_76%),linear-gradient(180deg,rgba(18,18,20,0.16)_0%,rgba(18,18,20,0.25)_100%)]" />
      <div className="absolute inset-x-0 bottom-0 h-1 bg-karimoff-orange" />

      <div className="container-page relative flex min-h-[340px] items-center py-7 sm:min-h-[370px] sm:py-9 lg:min-h-[390px]">
        <div className="min-w-0 max-w-[560px]">
          <h1 className="text-balance font-heading text-[clamp(1.85rem,3.8vw,3.25rem)] font-black leading-[1.04] text-white drop-shadow-[0_2px_18px_rgba(0,0,0,0.28)] sm:leading-[1.02]">
            {heroTitle}
          </h1>
          <p className="mt-4 max-w-md text-base font-bold leading-7 text-white drop-shadow-[0_2px_14px_rgba(0,0,0,0.28)]">
            {heroSubtitle}
          </p>
        </div>
      </div>
    </section>
  );
}
