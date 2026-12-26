"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  LoaderCircle,
  Plus,
  ChartNoAxesCombined,
  SlidersHorizontal,
  MessageCircle
} from "lucide-react";
import { askAssistantDialog } from "@/app/admin/assistant/actions";
import {
  containsCredential,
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
  openai: "План расчёта · OpenAI",
  busy: "Лимит запросов к OpenAI. Вопрос обработан локально.",
  private: "Возможны личные данные. Вопрос обработан локально.",
  offline: "OpenAI недоступен. Вопрос обработан локально."
};

type Turn = { id: number; question: string; answer?: AssistantAnswer };

function modelLabel(id: string) {
  return id
    .replace(/^gpt-/, "GPT‑")
    .replaceAll("-", " ")
    .replace(/terra|sol/, (name) => name[0].toUpperCase() + name.slice(1));
}

function Answer({ answer }: { answer: AssistantAnswer }) {
  return (
    <div className={a.answer}>
      {(answer.kind || answer.route || answer.model) && (
        <div className={s.meta}>
          {answer.kind && <strong className={a.status}>{labels[answer.kind]} · ACORE</strong>}
          {answer.route && <span>{routes[answer.route]}</span>}
          {answer.model && <span>{modelLabel(answer.model)}</span>}
        </div>
      )}
      {answer.title && <h3>{answer.title}</h3>}
      {answer.body && <p>{answer.body}</p>}
      {!!answer.rows?.length && (
        <dl className={s.ledger}>
          {answer.rows.map((r, i) => (
            <div key={i}>
              <dt>{r.label}</dt>
              <dd>{r.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {answer.observations && (
        <details className={a.details}>
          <summary>Показать выручку за 12 дней</summary>
          <dl className={s.ledger}>
            {answer.observations.map((row) => (
              <div key={row.day}>
                <dt>
                  {row.day}
                  {row.exceeded ? " · выше порога" : ""}
                </dt>
                <dd className={row.exceeded ? a.status : undefined}>{formatRub(row.revenue, 2)}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
      {answer.note && <p className={s.note}>{answer.note}</p>}
      {!!answer.links?.length && (
        <div className={s.actions}>
          <span className={s.muted}>Источники</span>
          {answer.links.map((link) => (
            <Link
              className={s.link}
              prefetch={false}
              href={link.href}
              key={link.href}
              target="_blank"
              rel="noopener noreferrer"
              title="Открыть отчёт в новой вкладке"
            >
              <span>{link.label}</span>
              <ArrowUpRight size={15} />
            </Link>
          ))}
        </div>
      )}
      {answer.parts?.map((part, index) => (
        <Answer key={index} answer={part} />
      ))}
    </div>
  );
}

export function OwnerAssistant({ data, model }: { data: Briefing; model: string | null }) {
  const configured = Boolean(model);
  const { yesterday, weekAgo, booking, goal, forecast } = data;
  const [value, setValue] = useState("");
  const [history, setHistory] = useState<Turn[]>([]);
  const [context, setContext] = useState<string | null>(null);
  const turn = history.at(-1);
  const [pending, start] = useTransition();
  const input = useRef<HTMLTextAreaElement>(null);
  const example = data.ingredients.at(0);
  const [useAI, setUseAI] = useState(configured);
  const [mode, setMode] = useState<(typeof modes)[number]["id"]>("query");
  const [custom, setCustom] = useState(false);
  const [threshold, setThreshold] = useState("90000");
  const [ingredientId, setIngredientId] = useState(example?.id ?? "");
  const [amount, setAmount] = useState("15");
  const [priceChange, setPriceChange] = useState("7");
  const ingredient = data.ingredients.find((i) => i.id === ingredientId);
  const reply = useRef<HTMLElement>(null);
  const composer = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!turn || !reply.current) return;
    const { top } = reply.current.getBoundingClientRect();
    const bottom = composer.current?.getBoundingClientRect().bottom ?? window.innerHeight;
    if (top < 76 || bottom > window.innerHeight) reply.current.scrollIntoView({ block: "start" });
    if (
      turn.answer &&
      (document.activeElement === document.body || document.activeElement === input.current)
    ) {
      input.current?.focus({ preventScroll: true });
    }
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
  const suggestion = turn?.answer?.suggestion && suggestions[turn.answer.suggestion];
  const followUps = new Set(turn?.answer?.followUps);
  if (suggestion) followUps.add(suggestion);
  if (turn) followUps.delete(turn.question);

  function ask(raw: string, calculation?: AssistantRequest, withAI = false) {
    const question = raw.trim();
    if (pending || !question) return;
    const id = (turn?.id ?? 0) + 1;
    const previous = history.slice(-11);
    setValue("");
    if (containsCredential(question)) {
      setHistory([
        ...previous,
        {
          id,
          question: "Вопрос не отправлен",
          answer: {
            title: "Похоже, в сообщении есть ключ или пароль",
            body: "Удалите секретные данные и введите вопрос заново."
          }
        }
      ]);
      return;
    }
    const request = calculation ? { calculation, context } : { question, useAI: withAI, context };
    setHistory([...previous, { id, question }]);
    start(async () => {
      try {
        const result = await askAssistantDialog(request, data.today);
        setHistory([...previous, { id, question, answer: result.answer }]);
        setContext(result.context ?? context);
      } catch {
        setHistory([
          ...previous,
          {
            id,
            question,
            answer: {
              title: "Не получилось загрузить ответ",
              body: "Проверьте подключение и повторите вопрос."
            }
          }
        ]);
        if (!calculation) setValue(question);
      }
    });
  }

  function quick(question: string, withAI = false) {
    setMode("query");
    ask(question, undefined, withAI);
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
          <div className={s.line}>
            <h2>Что хотите проверить?</h2>
            {history.length > 0 && (
              <button
                type="button"
                className={a.reset}
                disabled={pending}
                onClick={() => {
                  setHistory([]);
                  setContext(null);
                  setValue("");
                  setMode("query");
                  input.current?.focus();
                }}
              >
                <Plus size={16} /> Новый диалог
              </button>
            )}
          </div>
          <div className={a.modes} role="group" aria-label="Режим помощника">
            {modes.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                aria-pressed={mode === id}
                disabled={pending}
                onClick={() => setMode(id)}
              >
                <Icon size={16} />
                {label}
              </button>
            ))}
          </div>
          {mode === "query" ? null : mode === "probability" ? (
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
                    onChange={(e) => setCustom(e.target.value === "amount")}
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
                      onChange={(e) => setThreshold(e.target.value)}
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
                  <select value={ingredientId} onChange={(e) => setIngredientId(e.target.value)}>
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
                    onChange={(e) => (ingredient ? setAmount : setPriceChange)(e.target.value)}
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
          {!!history.length && (
            <div aria-live="polite" aria-busy={pending} className={a.history}>
              {history.map((item) => (
                <article key={item.id} ref={item === turn ? reply : null} className={a.reply}>
                  <p className={a.question}>{item.question}</p>
                  {item.answer ? (
                    <Answer answer={item.answer} />
                  ) : (
                    <p className={s.meta}>
                      <LoaderCircle size={15} className="motion-safe:animate-spin" />
                      Считаю по вашим данным…
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
          {(mode === "query" || turn) && (
            <div className={a.composer}>
              {followUps.size > 0 && (
                <div
                  className={s.actions}
                  role="group"
                  aria-label={turn?.answer?.choosingIngredient ? "Выбор ингредиента" : "Уточнения"}
                >
                  {Array.from(followUps).map((question) => (
                    <button
                      key={question}
                      type="button"
                      disabled={pending}
                      className={s.pill}
                      onClick={() => quick(question, useAI && !turn?.answer?.choosingIngredient)}
                    >
                      {question}
                      <ArrowRight size={15} />
                    </button>
                  ))}
                </div>
              )}
              <form
                ref={composer}
                className={a.form}
                onSubmit={(e) => {
                  e.preventDefault();
                  quick(value, useAI);
                }}
              >
                <textarea
                  ref={input}
                  aria-label="Вопрос помощнику"
                  maxLength={900}
                  rows={2}
                  enterKeyHint="send"
                  placeholder={
                    turn
                      ? "Уточните ответ или задайте новый вопрос"
                      : useAI
                        ? "Какую долю выручки за месяц съедают аренда и ФОТ вместе?"
                        : "У какого блюда самая большая маржа? А в процентах?"
                  }
                  value={value}
                  autoComplete="off"
                  readOnly={pending}
                  onChange={(e) => setValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      e.currentTarget.form?.requestSubmit();
                    }
                  }}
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
              <div className={s.line}>
                <span className={a.keys}>Enter — отправить · Shift + Enter — новая строка</span>
                {model ? (
                  <label className={a.toggle}>
                    <input
                      type="checkbox"
                      checked={useAI}
                      disabled={pending}
                      onChange={(e) => setUseAI(e.target.checked)}
                    />
                    OpenAI · {modelLabel(model)}
                  </label>
                ) : (
                  <span className={a.status}>Расчёты ACORE</span>
                )}
              </div>
              <p className={s.muted}>
                {useAI && configured
                  ? "OpenAI получает вопрос со скрытыми числами и названиями в кавычках, а также названия и единицы измерения активных ингредиентов. Цены и остатки остаются в ACORE. Не вводите личные данные."
                  : "Локальный режим поддерживает быстрые вопросы и расчёты. Для поиска по смыслу включите OpenAI или укажите название из справочника."}
              </p>
              {!configured && (
                <details className={a.details}>
                  <summary>Как подключить OpenAI</summary>
                  <p>
                    На этом Mac откройте «Подключить OpenAI.command» в папке проекта, введите ключ в терминале
                    и обновите страницу. Не вставляйте ключ в вопрос.
                  </p>
                </details>
              )}
            </div>
          )}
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
