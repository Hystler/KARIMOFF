"use client";

import { ArrowRight } from "lucide-react";
import styles from "./Bistro.module.css";

type EnquiryLinkProps = {
  interest: "career" | "b2b";
  subject: string;
  children: string;
};

export function EnquiryLink({ interest, subject, children }: EnquiryLinkProps) {
  const comment = interest === "career"
    ? `Хочу откликнуться на вакансию «${subject}».`
    : `Интересует формат «${subject}».`;

  return (
    <a href="#lead" className={styles.action}
      aria-label={`${children} · ${subject}`}
      onClick={() => window.dispatchEvent(
        new CustomEvent("karimoff-lead-prefill", { detail: { interest, comment } })
      )}>
      {children} <ArrowRight size={17} aria-hidden />
    </a>
  );
}
