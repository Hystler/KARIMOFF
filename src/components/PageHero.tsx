import Link from "next/link";
import { ArrowDown, ArrowRight } from "lucide-react";
import styles from "./marketing/Bistro.module.css";

type PageHeroProps = {
  ctaHref?: string;
  ctaLabel?: string;
  fallbackImageUrl?: string;
  imageUrl?: string | null;
  objectPosition?: string;
  subtitle: string;
  title: string;
};

export function PageHero({
  ctaHref,
  ctaLabel,
  fallbackImageUrl = "/assets/hero/acore-bistro.webp",
  imageUrl,
  objectPosition = "65% center",
  subtitle,
  title
}: PageHeroProps) {
  const src = imageUrl || fallbackImageUrl;
  const Arrow = ctaHref?.startsWith("#") ? ArrowDown : ArrowRight;

  return (
    <section className={styles.cover}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt=""
        aria-hidden="true"
        width={2060}
        height={763}
        loading="eager"
        fetchPriority="high"
        decoding="async"
        className={styles.coverPhoto}
        style={{ objectPosition: imageUrl ? "center" : objectPosition }}
      />
      <div className={`container-page ${styles.coverBody}`}>
        <h1>{title}</h1>
        <p>{subtitle}</p>
        {ctaHref && ctaLabel ? (
          <Link href={ctaHref} className="public-button-primary">
            {ctaLabel} <Arrow aria-hidden size={18} />
          </Link>
        ) : null}
      </div>
    </section>
  );
}
