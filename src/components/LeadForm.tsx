"use client";

import { BRAND_NAME } from "@/lib/brand";
import Image from "next/image";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { useActionState, useEffect, useReducer, useRef, useState } from "react";
import { createLeadAction } from "@/app/actions/leads";
import { PhoneInput } from "@/components/forms/PhoneInput";
import { initialLeadActionState, type LeadFormInput } from "@/lib/lead-schema";

const interests = [
  { value: "b2b", label: "Для бизнеса" },
  { value: "career", label: "Работа" },
  { value: "franchise", label: "Франшиза" },
  { value: "other", label: "Другое" }
] as const;

const leadCopy = {
  career: {
    heading: "Расскажите о себе",
    text: "Напишите, какая работа вам интересна и в какие дни вы свободны. Если уже работали в общепите, расскажите об этом в нескольких словах.",
    placeholder: "Должность, опыт и удобный график",
    submit: "Отправить отклик",
    photo: "pass"
  },
  franchise: {
    heading: "Расчёт для вашей точки",
    text: "Укажите город, примерный бюджет и площадь помещения, если вы его уже нашли. Вместе подберём формат и проверим экономику на ваших цифрах.",
    placeholder: "Город, площадь и бюджет на открытие",
    submit: "Запросить расчёт",
    photo: "evening"
  },
  b2b: {
    heading: "Обсудим ваш заказ",
    text: "Укажите дату, место, число гостей и бюджет. Если нужны особое меню или выездная команда, расскажите об этом в комментарии.",
    placeholder: "Когда, где и сколько будет гостей",
    submit: "Запросить предложение",
    photo: "lunch"
  },
  other: {
    heading: `Связаться с ${BRAND_NAME}`,
    text: "Оставьте контакт и напишите, чем мы можем помочь.",
    placeholder: "Ваш вопрос или предложение",
    submit: "Отправить сообщение",
    photo: "evening"
  }
};

type LeadFormProps = {
  defaultComment?: string;
  defaultInterest?: LeadFormInput["interest"];
};

type LeadPrefillDetail = {
  comment?: string;
  interest?: LeadFormInput["interest"];
};

export function LeadForm({ defaultComment = "", defaultInterest = "other" }: LeadFormProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const commentRef = useRef<HTMLTextAreaElement>(null);
  const interestRef = useRef<HTMLSelectElement>(null);
  const [selectedInterest, setSelectedInterest] = useState(defaultInterest);
  const lastPrefill = useRef(defaultComment);
  const [revision, clearForm] = useReducer((key: number) => key + 1, 0);
  const [state, formAction, isPending] = useActionState(async (previous: typeof initialLeadActionState, data: FormData) => {
    const result = await createLeadAction(previous, data);
    if (result.status === "success") {
      clearForm();
      setSelectedInterest(defaultInterest);
      lastPrefill.current = defaultComment;
    }
    return result;
  }, initialLeadActionState);
  const copy = leadCopy[selectedInterest];

  useEffect(() => {
    function handlePrefill(event: Event) {
      const detail = (event as CustomEvent<LeadPrefillDetail>).detail;

      if (detail?.interest && interestRef.current) {
        interestRef.current.value = detail.interest;
        setSelectedInterest(detail.interest);
      }

      if (typeof detail?.comment === "string" && commentRef.current) {
        const current = commentRef.current.value;
        const previous = lastPrefill.current;
        const note = previous && current.startsWith(previous) ? current.slice(previous.length).trim() : current.trim();
        commentRef.current.value = [detail.comment, note].filter(Boolean).join("\n\n");
        lastPrefill.current = detail.comment;
        formRef.current?.querySelector<HTMLInputElement>('[name="name"]')?.focus({ preventScroll: true });
      }
    }

    window.addEventListener("karimoff-lead-prefill", handlePrefill);
    return () => window.removeEventListener("karimoff-lead-prefill", handlePrefill);
  }, []);

  return (
    <section id="lead" className="container-page scroll-mt-28 py-12 sm:py-16">
      <div className="grid grid-cols-1 gap-7 rounded-panel border border-karimoff-line bg-white p-5 sm:p-8 lg:grid-cols-[0.86fr_1fr] lg:gap-12 lg:p-10">
        <div className="min-w-0">
          <h2 className="text-balance font-heading text-3xl font-bold leading-[1.12] text-karimoff-black sm:text-4xl">
            {copy.heading}
          </h2>
          <p className="mt-4 max-w-md text-base leading-7 text-karimoff-muted">{copy.text}</p>
          <Image src={`/assets/bistro/${copy.photo}.webp`} alt="" width={621} height={621}
            className="mt-7 hidden aspect-[1.6] w-full rounded-panel object-cover lg:block"
            sizes="(min-width: 1024px) 440px, 1px" />
        </div>

        <form
          ref={formRef}
          key={revision}
          onReset={event => event.preventDefault()}
          action={formAction}
          className="grid min-w-0 grid-cols-1 gap-4 border-t border-karimoff-line pt-6 lg:border-l lg:border-t-0 lg:pl-10 lg:pt-0"
        >
          <label className="grid gap-2">
            <span className="text-sm font-semibold text-karimoff-muted">Имя</span>
            <input
              name="name"
              autoComplete="name"
              maxLength={80}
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
            <span className="text-sm font-semibold text-karimoff-muted">Тема обращения</span>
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
              rows={selectedInterest === "franchise" ? 7 : 4}
              maxLength={1000}
              defaultValue={defaultComment}
              placeholder={copy.placeholder}
              className="public-field min-h-[110px] resize-y py-3"
            />
          </label>
          <button
            type="submit"
            disabled={isPending}
            className="public-button-primary mt-1 px-7"
          >
            {isPending ? "Отправляем…" : copy.submit}
          </button>
          {state.status !== "idle" ? (
            <p role="status" className={state.status === "success" ? "text-sm font-semibold text-karimoff-orange-contrast" : "text-sm font-semibold text-red-600"}>
              {state.message}
            </p>
          ) : null}
        </form>
      </div>
    </section>
  );
}
