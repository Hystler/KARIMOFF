"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { ArrowRight, ArrowUpRight, LoaderCircle, X } from "lucide-react";
import { askOwnerAssistant } from "@/app/admin/assistant/actions";
import { interpretQuestion, type AssistantAnswer } from "@/lib/analytics/advisor";
import type { Briefing } from "@/lib/analytics/owner-briefing";
import { people } from "@/lib/reservations/model";
import { formatNumber, formatRub } from "@/lib/format";
import { Stat, delta } from "./ReportUI";
import s from "./Reports.module.css";
import a from "./OwnerAssistant.module.css";

export function OwnerAssistant({ data }: { data: Briefing }) {
  const { yesterday, weekAgo, booking, goal, forecast } = data;
  const [value, setValue] = useState("");
  const [turn, setTurn] = useState<{ question: string; answer?: AssistantAnswer } | null>(null);
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const example =
    data.ingredients.find((i) => i.name.toLowerCase().includes("фарш говяж")) ?? data.ingredients.at(0);
  const suggestions = [
    "Почему прибыль изменилась по сравнению с прошлым месяцем?",
    "Какие блюда стоит убрать из меню?",
    "Что будет, если поднять цены на 7%?",
    ...(example
      ? [
          example.name.toLowerCase().includes("фарш говяж")
            ? "Сколько говяжьего фарша заказать до пятницы?"
            : "Сколько заказать «" + example.name + "» до пятницы?"
        ]
      : []),
    "Какая точка эффективнее?",
    "Какой прогноз до конца месяца?",
    "Сколько гостей придёт сегодня?",
    "Какая выручка была вчера?"
  ];
  function ask(raw: string) {
    const question = raw.trim();
    if (pending || !question) return;
    const next = interpretQuestion(question, data.ingredients, data.today);
    if ("help" in next) {
      setTurn({ question, answer: { title: "Давайте уточним вопрос", body: next.help } });
      setValue(question);
      input.current?.focus();
      return;
    }
    setTurn({ question });
    setValue("");
    start(async () => {
      try {
        const answer = await askOwnerAssistant(next.query, data.today);
        setTurn({ question, answer });
      } catch {
        setTurn({
          question,
          answer: {
            title: "Не получилось загрузить ответ",
            body: "Проверьте подключение и повторите вопрос."
          }
        });
        setValue(question);
      }
    });
  }
  return (
    <div className={s.stack}>
      <dl className={s.summary}>
        <Stat
          name="Выручка за вчера"
          value={yesterday.available ? formatRub(yesterday.revenue) : "—"}
          detail={
            yesterday.available && weekAgo.available
              ? delta(yesterday.revenue - weekAgo.revenue) + " к тому же дню неделю назад"
              : "Недостаточно данных для сравнения"
          }
        />
        <Stat
          name="Ещё ждём сегодня"
          value={people(booking.guests)}
          detail={
            "Броней — " +
            formatNumber(booking.bookings) +
            ", с предзаказом — " +
            formatNumber(booking.preorders)
          }
        />
        <Stat
          name="Прогноз прибыли за месяц"
          value={forecast === null ? "—" : formatRub(forecast)}
          detail={goal === null ? "Цель месяца не задана" : "Цель " + formatRub(goal)}
        />
      </dl>
      <div className={a.workspace}>
        <section className={s.panel}>
          <h2>Что хотите проверить?</h2>
          <form
            className={a.form}
            onSubmit={(e) => {
              e.preventDefault();
              ask(value);
            }}
          >
            <input
              type="text"
              ref={input}
              aria-label="Вопрос помощнику"
              maxLength={240}
              placeholder="Например, какая выручка была вчера?"
              value={value}
              autoComplete="off"
              onChange={(e) => setValue(e.target.value)}
            />
            <button
              type="submit"
              disabled={pending || !value.trim()}
              className={s.action}
              aria-label="Задать вопрос"
            >
              Спросить <ArrowRight size={17} />
            </button>
          </form>
          <div aria-live="polite" aria-busy={pending}>
            {turn && (
              <article className={a.reply}>
                <div className={s.line}>
                  <p className={s.muted}>{turn.question}</p>
                  <button
                    type="button"
                    disabled={pending}
                    aria-label="Закрыть ответ"
                    className={s.pill}
                    onClick={() => {
                      setTurn(null);
                      setValue("");
                      input.current?.focus();
                    }}
                  >
                    <X size={16} />
                  </button>
                </div>
                {turn.answer ? (
                  <>
                    <h2>{turn.answer.title}</h2>
                    <p>{turn.answer.body}</p>
                    {!!turn.answer.rows?.length && (
                      <dl className={s.ledger}>
                        {turn.answer.rows.map((r, i) => (
                          <div key={i}>
                            <dt>{r.label}</dt>
                            <dd>{r.value}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    {turn.answer.note && <p className={s.note}>{turn.answer.note}</p>}
                    <div className={s.actions}>
                      {turn.answer.links?.map((l) => (
                        <Link className={s.link} prefetch={false} href={l.href} key={l.href}>
                          {l.label}
                          <ArrowUpRight size={15} />
                        </Link>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className={s.meta}>
                    <LoaderCircle size={15} className="motion-safe:animate-spin" />
                    Считаю по вашим данным…
                  </p>
                )}
              </article>
            )}
          </div>
          <p className={s.muted}>
            Бета работает по формулам ACORE без внешней ИИ-модели. Текст вопроса остаётся в браузере. Помощник
            только читает данные.
          </p>
        </section>
        <section aria-label="Примеры вопросов" className={a.examples}>
          <h2>Быстрые вопросы</h2>
          {suggestions.map((q) => (
            <button
              type="button"
              key={q}
              disabled={pending}
              onClick={() => {
                ask(q);
                if (input.current && input.current.getBoundingClientRect().top < 55)
                  input.current.scrollIntoView({ block: "center" });
              }}
              aria-pressed={turn?.question === q}
            >
              {q}
              <ArrowUpRight size={15} />
            </button>
          ))}
        </section>
      </div>
    </div>
  );
}
