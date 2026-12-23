"use client";

import { BRAND_NAME } from "@/lib/brand";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { useActionState, useEffect, useRef, useState } from "react";
import { createLeadAction } from "@/app/actions/leads";
import { PhoneInput } from "@/components/forms/PhoneInput";
import { initialLeadActionState, type LeadFormInput } from "@/lib/lead-schema";

const interests = [
  { value: "b2b", label: "B2B" },
  { value: "career", label: "Работа" },
  { value: "franchise", label: "Франшиза" },
  { value: "other", label: "Другое" }
] as const;

type LeadFormProps = {
  defaultComment?: string;
  defaultInterest?: LeadFormInput["interest"];
};

type LeadPrefillDetail = {
  comment?: string;
  interest?: LeadFormInput["interest"];
};

export function LeadForm({ defaultComment = "", defaultInterest = "b2b" }: LeadFormProps) {
  const [state, formAction, isPending] = useActionState(createLeadAction, initialLeadActionState);
  const formRef = useRef<HTMLFormElement>(null);
  const commentRef = useRef<HTMLTextAreaElement>(null);
  const interestRef = useRef<HTMLSelectElement>(null);
  const [selectedInterest, setSelectedInterest] = useState(defaultInterest);

  useEffect(() => {
    if (state.status === "success") {
      formRef.current?.reset();
    }
  }, [state.status]);

  useEffect(() => {
    function handlePrefill(event: Event) {
      const detail = (event as CustomEvent<LeadPrefillDetail>).detail;

      if (detail?.interest && interestRef.current) {
        interestRef.current.value = detail.interest;
        setSelectedInterest(detail.interest);
      }

      if (typeof detail?.comment === "string" && commentRef.current) {
        commentRef.current.value = detail.comment;
      }
    }

    window.addEventListener("karimoff-lead-prefill", handlePrefill);
    return () => window.removeEventListener("karimoff-lead-prefill", handlePrefill);
  }, []);

  return (
    <section id="lead" className="container-page scroll-mt-28 py-12 sm:py-16">
      <div className="grid grid-cols-1 gap-7 rounded-lg border border-karimoff-line bg-white p-5 shadow-card sm:p-7 lg:grid-cols-[0.72fr_1fr] lg:gap-10 lg:p-9">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-karimoff-orange-contrast">Заявка</p>
          <h2 className="mt-3 text-balance text-3xl font-black leading-[1.12] text-karimoff-black sm:text-4xl">
            Связаться с {BRAND_NAME}
          </h2>
          <p className="mt-4 max-w-md text-base leading-7 text-karimoff-muted">
            Оставьте контакт, и мы вернёмся с ответом по сотрудничеству,
            работе или франшизе.
          </p>
        </div>

        <form
          ref={formRef}
          onReset={() => setSelectedInterest(defaultInterest)}
          action={formAction}
          className="grid min-w-0 grid-cols-1 gap-4 border-t border-karimoff-line pt-6 lg:border-l lg:border-t-0 lg:pl-10 lg:pt-0"
        >
          <label className="grid gap-2">
            <span className="text-sm font-semibold text-karimoff-muted">Имя</span>
            <input
              name="name"
              required
              placeholder="Ваше имя"
              className="public-field"
            />
          </label>
          <label className="grid gap-2">
            <span className="text-sm font-semibold text-karimoff-muted">Телефон</span>
            <PhoneInput
              name="phone"
              required
              className="public-field"
            />
          </label>
          <label className="grid gap-2">
            <span className="text-sm font-semibold text-karimoff-muted">Интерес</span>
            <select
              ref={interestRef}
              name="interest"
              className="public-field"
              defaultValue={defaultInterest}
              onChange={(event) => setSelectedInterest(event.target.value as LeadFormInput["interest"])}
            >
              {interests.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <div className="grid gap-2 border-t border-karimoff-line pt-3 text-xs">
            {selectedInterest === "career" || selectedInterest === "franchise" ? (
            <label className="flex items-start gap-2.5">
              <input
                type="checkbox"
                name="personal_data_consent"
                required
                className="mt-0.5 h-4 w-4 shrink-0 accent-karimoff-orange"
              />
              <span className="leading-5 text-karimoff-muted">
                Согласие на обработку данных для{" "}
                {selectedInterest === "career"
                  ? "рассмотрения отклика на вакансию"
                  : selectedInterest === "franchise"
                    ? "рассмотрения заявки на франшизу"
                    : "рассмотрения обращения"}
                .{" "}
                <Link
                  href={
                    selectedInterest === "career"
                      ? "/legal/careers-consent"
                      : "/legal/franchise-consent"
                  }
                  target="_blank"
                  className="font-bold text-karimoff-orange-contrast"
                >
                  Текст согласия
                </Link>
              </span>
            </label>
            ) : (
              <p className="leading-5 text-karimoff-muted">Используем контакт, чтобы ответить на ваше обращение. <Link href="/legal/privacy" target="_blank" className="font-bold text-karimoff-orange-contrast">Политика обработки ПД</Link></p>
            )}
            <details className="group">
              <summary className="flex min-h-8 cursor-pointer items-center gap-2 font-bold text-karimoff-muted">
                Получать акции {BRAND_NAME}
                <ChevronDown size={15} className="transition-transform group-open:rotate-180" />
              </summary>
              <label className="flex items-start gap-2.5 pb-1 pl-1">
                <input type="checkbox" name="marketing_consent" className="mt-0.5 h-4 w-4 shrink-0 accent-karimoff-orange" />
                <span className="leading-5 text-karimoff-muted">Согласен получать акции и предложения. <Link href="/legal/marketing-consent" target="_blank" className="font-bold text-karimoff-orange-contrast">Условия</Link></span>
              </label>
            </details>
          </div>
          <label className="grid gap-2">
            <span className="text-sm font-semibold text-karimoff-muted">Комментарий</span>
            <textarea
              ref={commentRef}
              name="comment"
              rows={4}
              defaultValue={defaultComment}
              placeholder="Расскажите, что нужно подготовить"
              className="public-field min-h-[96px] resize-none py-3"
            />
          </label>
          <button
            type="submit"
            disabled={isPending}
            className="public-button-primary mt-1 px-7"
          >
            {isPending ? "Отправляем" : "Отправить заявку"}
          </button>
          {state.status !== "idle" ? (
            <p className={state.status === "success" ? "text-sm font-semibold text-karimoff-orange-contrast" : "text-sm font-semibold text-red-600"}>
              {state.message}
            </p>
          ) : null}
        </form>
      </div>
    </section>
  );
}
