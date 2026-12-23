import Link from "next/link";
import { BRAND_NAME } from "@/lib/brand";
import brandSprite from "../../public/assets/brand/acore.svg";

type BrandWordmarkProps = {
  className?: string;
  decorative?: boolean;
  inverse?: boolean;
  size?: "sm" | "md" | "lg";
};

const widths = {
  sm: "w-[120px]",
  md: "w-[124px] sm:w-[150px]",
  lg: "w-[176px]"
};

export function BrandAtom() {
  return (
    <svg viewBox="0 0 64 64" className="h-8 w-8 shrink-0" role="img" aria-label={BRAND_NAME}>
      <use href={`${brandSprite.src}#atom`} />
    </svg>
  );
}

export function BrandWordmark({ className = "", decorative = false, inverse = false, size = "md" }: BrandWordmarkProps) {
  return (
    <svg
      viewBox="0 0 280 64"
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : BRAND_NAME}
      aria-hidden={decorative || undefined}
      className={`inline-block h-auto flex-none ${widths[size]} ${inverse ? "text-white" : "text-karimoff-black"} ${className}`}
    >
      <use href={`${brandSprite.src}#acore`} />
    </svg>
  );
}

export function Logo() {
  return (
    <Link
      href="/"
      prefetch={false}
      className="inline-flex min-h-11 items-center focus-visible:rounded-sm"
      aria-label={`${BRAND_NAME} — на главную`}
    >
      <BrandWordmark decorative />
    </Link>
  );
}
