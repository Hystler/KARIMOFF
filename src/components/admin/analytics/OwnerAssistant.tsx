"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  LoaderCircle,
  X,
  ChartNoAxesCombined,
  SlidersHorizontal,
  MessageCircle
} from "lucide-react";
import { askOwnerAssistant } from "@/app/admin/assistant/actions";
import {
  containsCredential,
  interpretQuestion,
  type AssistantAnswer,
  type AssistantKind,
  type AssistantRequest
} from "@/lib/analytics/advisor";
import type { Briefing } from "@/lib/analytics/owner-briefing";
import { people } from "@/lib/reservations/model";
import { formatNumber, formatRub, formatPercent } from "@/lib/format";
import { Stat, delta } from "./ReportUI";
import s from "./Reports.module.css";
import a from "./OwnerAssistant.module.css";

const modes = [
  { id: "query", label: "Вопрос", icon: MessageCircle },
  { id: "probability", label: "Вероятность", icon: ChartNoAxesCombined },
  { id: "scenario", label: "Что если", icon: SlidersHorizontal }
] as const;
const labels: Record<AssistantKind, string> = {
  probability: "Оценка по истории",
  price: "Сценарий",
  ingredient: "Сценарий",
  yesterday: "Продажи",
  profit: "Сравнение",
  stock: "Расчёт закупки",
  forecast: "Прогноз",
  hall: "Брони",
  locations: "Сравнение",
  margin: "Маржа блюд",
  menu: "Анализ меню"
};
const routes = {
  openai: "Разбор вопроса · OpenAI",
  busy: "Лимит запросов к OpenAI. Вопрос обработан локально.",
  private: "Возможны личные данные. Вопрос обработан локально.",
  offline: "OpenAI недоступен. Вопрос обработан локально."
};

export function OwnerAssistant({ data, model }: { data: Briefing; model: string | null }) {
  const configured = Boolean(model);
  const { yesterday, weekAgo, booking, goal, forecast } = data;
  const [value, setValue] = useState("");
  const [turn, setTurn] = useState<{ question: string; answer?: AssistantAnswer } | null>(null);
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const example =
    data.ingredients.find((i) => i.name.toLowerCase().includes("фарш говяж")) ?? data.ingredients.at(0);
  const [useAI, setUseAI] = useState(configured);
  const [mode, setMode] = useState<(typeof modes)[number]["id"]>("query");
  const [custom, setCustom] = useState(false);
  const [threshold, setThreshold] = useState("90000");
  const [ingredientId, setIngredientId] = useState(example?.id ?? "");
  const [amount, setAmount] = useState("15");
  const [priceChange, setPriceChange] = useState("7");
  const ingredient = data.ingredients.find((i) => i.id === ingredientId);
  const panel = useRef<HTMLElement>(null);
  const reply = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!turn?.answer || !reply.current) return;
    const top = reply.current.getBoundingClientRect().top;
    if (top + 220 > window.innerHeight || top < 0) reply.current.scrollIntoView({ block: "start" });
  }, [turn]);
  const suggestions: Partial<Record<AssistantKind, string>> = {
    margin: "На какой позиции мы зарабатываем больше всего маржи?",
    probability: "Каков шанс, что завтра выручка будет выше, чем неделю назад?",
    ...(example ? { ingredient: "Что если «" + example.name + "» подорожает на 15%?" } : {}),
    price: "Что будет, если поднять цены на 7%?",
    profit: "Почему прибыль изменилась по сравнению с прошлым месяцем?",
    menu: "Какие блюда стоит пересмотреть?",
    ...(example ? { stock: "Сколько заказать «" + example.name + "» до пятницы?" } : {}),
    locations: "Какая точка эффективнее?",
    forecast: "Какой прогноз до конца месяца?",
    hall: "Сколько гостей придёт сегодня?",
    yesterday: "Какая выручка была вчера?"
  };
  const followUp = turn?.answer?.suggestion && suggestions[turn.answer.suggestion];

  function ask(raw: string, calculation?: AssistantRequest, withAI = false) {
    const question = raw.trim();
    if (pending || !question) return;
    if (containsCredential(question)) {
      setValue("");
      setTurn({
        question: "Вопрос не отправлен",
        answer: {
          title: "Похоже, в сообщении есть ключ или пароль",
          body: "Удалите секретные данные и введите вопрос заново."
        }
      });
      return;
    }
    const next = calculation
      ? { query: calculation }
      : withAI
        ? { query: { kind: "question", question } }
        : interpretQuestion(question, data.ingredients, data.today);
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
        if (withAI && !answer.kind) setValue(question);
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
  function quick(question: string) {
    setMode("query");
    ask(question);
    if (panel.current && panel.current.getBoundingClientRect().top < 55)
      panel.current.scrollIntoView({ block: "start" });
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
        <section ref={panel} className={s.panel}>
          <div className={s.line}>
            <h2>Что хотите проверить?</h2>
            {configured && mode === "query" ? (
              <label className={a.toggle}>
                <input
                  type="checkbox"
                  checked={useAI}
                  disabled={pending}
                  onChange={(e) => setUseAI(e.target.checked)}
                />
                OpenAI · {model?.replace("gpt-", "GPT‑").replace("-mini", " mini")}
              </label>
            ) : (
              <span className={a.status}>Расчёты ACORE</span>
            )}
          </div>
          <div className={a.modes} role="group" aria-label="Режим помощника">
            {modes.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                aria-pressed={mode === id}
                disabled={pending}
                onClick={() => {
                  setMode(id);
                  setTurn(null);
                }}
              >
                <Icon size={16} />
                {label}
              </button>
            ))}
          </div>
          {mode === "query" ? (
            <>
              <form
                className={a.form}
                onSubmit={(e) => {
                  e.preventDefault();
                  ask(value, undefined, useAI);
                }}
              >
                <input
                  type="text"
                  ref={input}
                  aria-label="Вопрос помощнику"
                  maxLength={240}
                  placeholder="Например, что если фарш подорожает на 15%?"
                  value={value}
                  autoComplete="off"
                  disabled={pending}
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
              {useAI ? (
                <p className={s.muted}>
                  OpenAI получает текст вопроса со скрытыми числами. Не вводите личные данные. Быстрые вопросы
                  и все расчёты выполняются в ACORE.
                </p>
              ) : (
                <p className={s.muted}>Вопрос распознаётся локально. Помощник только читает данные ACORE.</p>
              )}
              {!configured && (
                <details className={a.details}>
                  <summary>Как подключить OpenAI</summary>
                  <p>
                    На этом Mac откройте «Подключить OpenAI.command» в папке проекта, введите ключ в терминале
                    и обновите страницу. Не вставляйте ключ в вопрос.
                  </p>
                </details>
              )}
            </>
          ) : mode === "probability" ? (
            <form
              className={s.flow}
              onSubmit={(e) => {
                e.preventDefault();
                const target = custom ? Number(threshold) : null;
                ask(
                  "Каков шанс, что завтра чистая выручка превысит " +
                    (target === null ? "выручку того же дня прошлой недели" : formatRub(target, 2)) +
                    "?",
                  { kind: "probability", threshold: target }
                );
              }}
            >
              <fieldset disabled={pending} className={s.fields}>
                <label className={s.field}>
                  <span>С чем сравнить выручку завтра</span>
                  <select
                    value={custom ? "amount" : "previous"}
                    onChange={(e) => {
                      setCustom(e.target.value === "amount");
                      setTurn(null);
                    }}
                  >
                    <option value="previous">Тот же день неделю назад</option>
                    <option value="amount">Свой порог</option>
                  </select>
                </label>
                {custom && (
                  <label className={s.field}>
                    <span>Порог чистой выручки, ₽</span>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      max="1000000000"
                      required
                      inputMode="decimal"
                      value={threshold}
                      onChange={(e) => {
                        setThreshold(e.target.value);
                        setTurn(null);
                      }}
                    />
                  </label>
                )}
              </fieldset>
              <p className={s.muted}>
                Посмотрим, как часто выручка была выше порога в такой же день недели. Для оценки нужны 12
                полных наблюдений.
              </p>
              <button className={s.action} type="submit" disabled={pending}>
                Оценить вероятность <ArrowRight size={16} />
              </button>
            </form>
          ) : (
            <form
              className={s.flow}
              onSubmit={(e) => {
                e.preventDefault();
                const percent = Number(ingredient ? amount : priceChange);
                const price = ingredient ? "Закупочная цена «" + ingredient.name + "»" : "Цены всего меню";
                ask(
                  price + " " + (percent > 0 ? "+" : "") + formatPercent(percent, 2),
                  ingredient
                    ? { kind: "ingredient", ingredient: ingredient.id, percent }
                    : { kind: "price", percent }
                );
              }}
            >
              <fieldset disabled={pending} className={s.fields}>
                <label className={s.field}>
                  <span>Какую цену меняем</span>
                  <select
                    value={ingredientId}
                    onChange={(e) => {
                      setIngredientId(e.target.value);
                      setTurn(null);
                    }}
                  >
                    <option value="">Всё меню · цены продажи</option>
                    <optgroup label="Закупочная цена ингредиента">
                      {data.ingredients.map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.name}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </label>
                <label className={s.field}>
                  <span>Изменение цены, %</span>
                  <input
                    type="number"
                    min={ingredient ? -90 : -30}
                    step={ingredient ? 0.01 : 1}
                    max={ingredient ? 500 : 60}
                    required
                    value={ingredient ? amount : priceChange}
                    onChange={(e) => {
                      (ingredient ? setAmount : setPriceChange)(e.target.value);
                      setTurn(null);
                    }}
                  />
                </label>
              </fieldset>
              <p className={s.muted}>
                {ingredient
                  ? "Пересчитаем себестоимость порции с учётом отходов."
                  : "Пересчитаем результат за 28 дней при прежнем спросе."}{" "}
                Для снижения введите число с минусом. Цены в базе останутся прежними.
              </p>
              <button
                type="submit"
                className={s.action}
                disabled={pending || Number(ingredient ? amount : priceChange) === 0}
              >
                Рассчитать сценарий <ArrowRight size={16} />
              </button>
            </form>
          )}
          <div aria-live="polite" aria-busy={pending}>
            {turn && (
              <article ref={reply} className={a.reply}>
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
                    <div className={s.meta}>
                      {turn.answer.kind && (
                        <strong className={a.status}>{labels[turn.answer.kind]} · ACORE</strong>
                      )}
                      {turn.answer.route && <span>{routes[turn.answer.route]}</span>}
                    </div>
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
                    {turn.answer.observations && (
                      <details className={a.details}>
                        <summary>Показать выручку за 12 дней</summary>
                        <dl className={s.ledger}>
                          {turn.answer.observations.map((row) => (
                            <div key={row.day}>
                              <dt>
                                {row.day}
                                {row.exceeded ? " · выше порога" : ""}
                              </dt>
                              <dd className={row.exceeded ? a.status : undefined}>
                                {formatRub(row.revenue, 2)}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </details>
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
                    {followUp && (
                      <button type="button" className={s.pill} onClick={() => quick(followUp)}>
                        {followUp}
                        <ArrowUpRight size={15} />
                      </button>
                    )}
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
        </section>
        <section aria-label="Примеры вопросов" className={a.examples}>
          <h2>Быстрые вопросы</h2>
          {Object.values(suggestions).map((q) => (
            <button
              type="button"
              key={q}
              disabled={pending}
              onClick={() => quick(q)}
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
