import { addCalendarDays, addCalendarMonths } from "./periods";

export type AssistantRequest =
  | { kind: "profit" | "menu" | "locations" | "forecast" | "yesterday" | "hall" }
  | { kind: "price"; percent: number }
  | { kind: "stock"; horizon: number; ingredient: string };
export type AssistantAnswer = {
  title: string;
  body: string;
  rows?: { label: string; value: string }[];
  note?: string;
  links?: { label: string; href: string }[];
};
export type IngredientOption = { id: string; name: string };
type Interpretation = { query: AssistantRequest } | { help: string };
const clean = (s: string) => s.toLocaleLowerCase("ru").replaceAll("ё", "е").replaceAll("−", "-");
const weekdays = ["воскресен", "понедельник", "вторник", "сред", "четверг", "пятниц", "суббот"];
const stems = (value: string) =>
  clean(value)
    .match(/[а-яa-z0-9]+/g)
    ?.map((s) => (s.length > 3 ? s.slice(0, Math.max(3, s.length - 2)) : s)) ?? [];

export function purchaseHorizon(q: string, today: string) {
  const day = weekdays.findIndex((key) =>
    new RegExp("(?:^|\\s)" + key + "[а-я]{0,3}(?=\\s|$|[?!,.])", "u").test(clean(q))
  );
  if (day >= 0) return 1 + ((day - new Date(today + "T12:00:00Z").getUTCDay() + 7) % 7);
  if (/завтра/.test(q)) return 2;
  if (/сегодня/.test(q)) return 1;
  if (/недел/.test(q)) return 7;
  return null;
}

export function comparisonMonths(today: string) {
  const first = today.slice(0, 8) + "01";
  const current = today === first ? addCalendarMonths(first, -1) : first;
  const previous = addCalendarMonths(current, -1);
  const count = Math.min(+addCalendarDays(today, -1).slice(-2), +addCalendarDays(current, -1).slice(-2));
  return { current, previous, count };
}

// The browser only sends the chosen calculation and its numeric parameters.
// Free-form text, including accidental personal details, stays on this device.
export function interpretQuestion(
  question: string,
  ingredients: IngredientOption[],
  today: string
): Interpretation {
  const q = clean(question.trim());
  if (/вчера/.test(q) && /продаж|выруч|чек|заказов|итог/.test(q) && !/средн|прибыл|скид|возврат/.test(q))
    return { query: { kind: "yesterday" } };
  const stockRequest =
    /(?:заказать|закаж|заказыва|закуп|купить|сырья|ингредиент|потребуется|остатк|нужно|хватит)/.test(q);
  if (stockRequest && !/брон|гост|заказов|прибыл|выруч|%|процент/.test(q)) {
    const horizon = purchaseHorizon(q, today);
    if (!horizon || /через|послезавтра|следующ|[0-9]+\s*(?:дн|день|дня|недел)/.test(q))
      return {
        help: "Укажите день недели, например «до пятницы». Можно также спросить про сегодня, завтра или неделю."
      };
    const exact = ingredients.filter(({ name }) => q.includes("«" + clean(name) + "»"));
    if (exact.length === 1) return { query: { kind: "stock", ingredient: exact[0].id, horizon } };
    const tokens = q.match(/[а-яa-z0-9]+/g) ?? [];
    const hits = ingredients
      .map((item) => {
        const words = stems(item.name);
        const score = words.filter((w) => w.length >= 3 && tokens.some((t) => t.startsWith(w))).length;
        return { item, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);
    const best = hits[0]?.score;
    if (!best)
      return {
        help: "Не нашёл ингредиент в справочнике. Укажите его название, например «Сколько заказать говяжьего фарша до пятницы?»."
      };
    if (hits[1]?.score === best)
      return {
        help:
          "Уточните ингредиент. Подходят " +
          hits
            .filter((h) => h.score === best)
            .slice(0, 5)
            .map((h) => h.item.name)
            .join(", ") +
          "."
      };
    return { query: { kind: "stock", ingredient: hits[0].item.id, horizon } };
  }
  if (/цен|подним|повыш|сниж|поднять|опуст/.test(q) && /%|процент|цен/.test(q)) {
    const amounts = Array.from(q.matchAll(/([+-]?\d+(?:[.,]\d+)?)\s*(?:%|процент)/g));
    const specific =
      /цен[ауеы]?\s+(?:у|для|на)\s+(?![+\-\d]|вс[еюё]|весь)/.test(q) ||
      /скидк|закуп|сырь|фарш|аренд|зарплат|отдельн|только|наценк|себестои|стоимост[ьи] продукт|бург|напитк|доставк|трафик|спрос/.test(
        q
      );
    if (amounts.length !== 1 || specific || !/цен|все меню/.test(q))
      return {
        help: "Могу смоделировать одно изменение цен всего меню. Укажите его в процентах, например «поднять цены на 7%»."
      };
    const percent = Number(amounts[0][1].replace(",", "."));
    const signed = /сниз|сниж|дешев|опуст|уменьш/.test(q) ? -Math.abs(percent) : percent;
    if (!Number.isInteger(signed) || signed < -30 || signed > 60)
      return { help: "Для сценария укажите целое изменение цен от −30% до +60%." };
    return { query: { kind: "price", percent: signed } };
  }
  if (/точк|точек|филиал|заведени/.test(q) && /эффектив|сравни|лучше|выгодн|больше|прибыльн/.test(q))
    return { query: { kind: "locations" } };
  if (/убрать|вывести|убер|пересмотр|невыгод|слаб|редко|убыточ/.test(q) && /меню|блюд|позиц/.test(q))
    return { query: { kind: "menu" } };
  if (/прогноз|до конца месяца|цел[ьи]|план.*месяц/.test(q) && !/недел|квартал|год|завтра/.test(q))
    return { query: { kind: "forecast" } };
  if (
    /(?:гост|брон|придут|зал|посад)/.test(q) &&
    /сегодня/.test(q) &&
    !/было|пришл|прошл|средн|выруч|отмен/.test(q)
  )
    return { query: { kind: "hall" } };
  if (
    /прибыл|заработ|доход/.test(q) &&
    /месяц|почему|меньше|больше|изменил/.test(q) &&
    !/вчера|недел|год/.test(q)
  )
    return { query: { kind: "profit" } };
  return {
    help: "Пока умею сравнивать прибыль и точки, разбирать меню, считать закупку и изменение цен. Ещё могу показать выручку за вчера, брони на сегодня и прогноз месяца. Выберите пример ниже."
  };
}
