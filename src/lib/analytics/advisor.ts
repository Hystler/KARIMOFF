import { addCalendarDays, addCalendarMonths } from "./periods";

export type AssistantRequest =
  | { kind: "profit" | "menu" | "locations" | "forecast" | "yesterday" | "hall" }
  | { kind: "probability"; threshold: number | null }
  | { kind: "ingredient"; ingredient: string; percent: number }
  | { kind: "price"; percent: number }
  | { kind: "stock"; horizon: number; ingredient: string };
export type AssistantKind = AssistantRequest["kind"];
export type AssistantAnswer = {
  kind?: AssistantKind;
  route?: "openai" | "offline" | "busy" | "private";
  suggestion?: AssistantKind;
  title: string;
  body: string;
  observations?: { day: string; revenue: number; exceeded: boolean }[];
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
    ?.filter((s) => !["без", "для", "или"].includes(s))
    .map((s) => (s.length > 3 ? s.slice(0, Math.max(3, s.length - 2)) : s)) ?? [];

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

function findIngredient(q: string, ingredients: IngredientOption[]): IngredientOption | { help: string } {
  const quoted = Array.from(q.matchAll(/[«"]([^»"]+)[»"]/g), (m) => m[1]);
  const tokens = q.match(/[а-яa-z0-9]+/g) ?? [];
  const hits = ingredients
    .map((item) => {
      if (quoted.length) return { item, score: quoted.includes(clean(item.name)) ? 1 : 0 };
      const words = stems(item.name);
      // A common adjective alone ("говяжий") is not enough to identify a product.
      const matched = words.filter((w) => w.length >= 3 && tokens.some((t) => t.startsWith(w)));
      const noun = matched.some(
        (w) =>
          !/(?:ый|ий|ая|ое|ые|ой)$/.test(
            clean(item.name)
              .split(" ")
              .find((t) => t.startsWith(w)) ?? ""
          )
      );
      return { item, score: noun ? matched.length : 0 };
    })
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!hits.length || quoted.length > 1)
    return { help: "Укажите один ингредиент из справочника. Его точное название можно взять в кавычки «…»." };
  if (hits[1]?.score === hits[0].score || (hits.length > 1 && /(?:^|\s)(?:и|или)(?:\s|$)/.test(q)))
    return {
      help:
        "Уточните ингредиент. Подходят " +
        hits
          .slice(0, 5)
          .map((h) => h.item.name)
          .join(", ") +
        "."
    };
  if (!quoted.length) {
    const modifiers = tokens.filter((t) =>
      /^(говяж|свин|курин|индюш|баран|рыбн|красн|бел[аы]|черн|зелен|теляч|чесноч|сырн)/.test(t)
    );
    if (modifiers.some((word) => !stems(hits[0].item.name).some((w) => word.startsWith(w))))
      return {
        help: "Не нашёл точного совпадения. Выберите ингредиент из списка или укажите его название в кавычках."
      };
  }
  return hits[0].item;
}

function probabilityQuestion(q: string): Interpretation {
  const help = {
    help: "Могу оценить шанс, что завтра чистая выручка всей сети превысит заданную сумму. Например, «Каков шанс, что завтра выручка будет выше 90 000 ₽?»"
  };
  if (
    !/выруч|оборот/.test(q) ||
    !/завтра/.test(q) ||
    !/превыс|выше|больше|перешаг|перевал|>/.test(q) ||
    /сегодня|послезавтра|вчера|через|(?:^| )не |ниже|меньше|равн|>=|прибыл|чек|заказ|%|процент|точк|филиал|достав|касс|если|валов|до скид|до возврат|без возврат|канал|обед|вечер|утром|час|только|за день до|[$€+-]/.test(
      q
    )
  )
    return help;
  if (weekdays.some((w) => q.includes(w))) return help;
  if (!/\d/.test(q) && /неделю назад|прошл[а-я]* недел/.test(q))
    return { query: { kind: "probability", threshold: null } };
  if (/недел|месяц|год|прошл|(?:^| )на \d|по сравнению|прирост/.test(q)) return help;
  const match = q.match(
    /(?:превыс[а-я]*|выше|больше|перешаг[а-я]*|перевал[а-я]*|>)\s*(?:(?:чем|за|порог|сумму|в)\s+)*(\d{1,3}(?:\s\d{3})+|\d+)(?:[,.](\d{1,2}))?\s*(млн|миллион[а-я]*|тыс(?:яч[аиу]?)?\.?|[кk])?\s*(?:₽|руб(?:лей|ля|ль)?\.?|р\.?)?(?:\s+завтра)?[?!.]*$/
  );
  if (!match || /\d/.test(q.slice(0, match.index))) return help;
  const [, whole, fraction, scale] = match;
  const multiplier = !scale ? 1 : scale.startsWith("м") ? 1_000_000 : 1000;
  const threshold =
    Math.round(Number(whole.replace(/\s/g, "") + "." + (fraction ?? "0")) * multiplier * 100) / 100;
  if (!(threshold > 0 && threshold <= 1_000_000_000)) return help;
  return { query: { kind: "probability", threshold } };
}

function scenario(q: string, ingredients: IngredientOption[]): Interpretation {
  const help = {
    help: "Задайте одно изменение в процентах. Например, «Поднять цены всего меню на 7%» или «Что если фарш говяжий подорожает на 15%?»"
  };
  // Quoted ingredient names may contain their own percentages (e.g. Сливки 20%).
  const text = q.replace(/[«"][^»"]+[»"]/g, "сырьё");
  const amounts = [...text.matchAll(/([+-]?\s*\d+(?:[.,]\d+)?)\s*(?:%|процент[а-я]*)/g)];
  if (
    amounts.length !== 1 ||
    /\d/.test(text.replace(amounts[0][0], "")) ||
    /скидк|аренд|зарплат|доставк|трафик|спрос|наценк|вчера|недел|месяц|прошл|вероят|шанс|точк|долю|продаж[аиу] (?:упад|выраст)/.test(
      text
    )
  )
    return help;
  if (/(?:^| )(?:не|или|и|кроме|без|вместо) |послезавтра|ровно до|до [+-]?\d/.test(text)) return help;
  const raw = amounts[0][1].replace(/\s/g, "").replace(",", ".");
  const down = /сниз|сниж|дешев|опуст|уменьш|упад|пада|минус|сброс|уреж/.test(text);
  const up = /подним|повыс|повыш|поднят|подорож|выраст|увелич|плюс|дороже/.test(text);
  if ((down && (up || raw.startsWith("+"))) || (up && raw.startsWith("-"))) return help;
  if (!down && !up && !/^[+-]/.test(raw)) return help;
  const percent = down ? -Math.abs(Number(raw)) : Number(raw);
  if (!percent || !Number.isFinite(percent)) return help;
  const allMenu = /вс[её] (?:цены|меню)|всего меню|по всему меню|на все меню|всем (?:блюд|позиц)/.test(text);
  const ingredient = findIngredient(q, ingredients);
  const menuPrice = /(?:^|\s)цены(?=\s|$)/.test(text) && !/закуп|сырь|ингредиент|себестои/.test(text);
  if (allMenu && (/закуп|сырь|ингредиент|только|отдельн|наценк/.test(text) || !("help" in ingredient)))
    return help;
  if (allMenu || (menuPrice && !/[«"]/.test(q))) {
    if (
      !allMenu &&
      (!/(?:^|\s)цены\s+(?:(?:на|вырастут|упадут|повысятся|снизятся)\s+)*(?:[+\-\d]|плюс|минус)/.test(text) ||
        /для|отдельн|только|блюд|напит|бургер|паст[уы]|ролл|салат/.test(text) ||
        !("help" in ingredient))
    )
      return help;
    if (!Number.isInteger(percent) || percent < -30 || percent > 60)
      return { help: "Для всего меню укажите целое изменение цен от −30% до +60%." };
    return { query: { kind: "price", percent } };
  }
  if (/в (?:меню|зале)|прода[жт]|рознич|накрутк/.test(text)) return help;
  if (/цену на/.test(text) && !/закуп|ингредиент|сырь/.test(text)) return help;
  if ("help" in ingredient) return ingredient;
  if (percent < -90 || percent > 500)
    return { help: "Для закупочной цены укажите изменение от −90% до +500%." };
  return { query: { kind: "ingredient", ingredient: ingredient.id, percent } };
}

// Keep accidental credentials out of the UI transcript as well as the provider request.
export function containsCredential(question: string) {
  return /sk-[a-z0-9_-]{8,}|bearer\s+\S+|(?:api[-_ ]?key|пароль|токен)\s*[:=]\s*\S+/i.test(question);
}

export function interpretQuestion(
  question: string,
  ingredients: IngredientOption[],
  today: string
): Interpretation {
  const q = clean(question.trim()).replace(/\s+/g, " ");
  const help = {
    help: "Выберите быстрый вопрос или задайте условия расчёта. Для прогноза на завтра укажите порог выручки, для сценария — изменение цены в процентах."
  };
  if (
    /погод|осадк|игнорир|инструкци|промпт|заброниру|оформи|отправь|удал[иь]|поменяй|примени|позвони|покажи ключ|пароль|напиши код|отмени/.test(
      q
    )
  )
    return help;
  if (/вероятн|шанс|выруч.*завтра|завтра.*выруч/.test(q)) return probabilityQuestion(q);
  if (/%|процент|подорожа|подешеве/.test(q.replace(/[«"][^»"]+[»"]/g, ""))) return scenario(q, ingredients);
  if (/позавчера|послезавтра|следующ|через|\d/.test(q.replace(/[«"][^»"]+[»"]/g, ""))) return help;
  if (
    /вчера/.test(q) &&
    /продаж|выруч|чек|заказов|итог/.test(q) &&
    !/средн|прибыл|скид|возврат|точк|канал|касс|достав|сегодня|месяц|завтра|почему|час|утро|вечер/.test(q)
  )
    return { query: { kind: "yesterday" } };
  const stockRequest =
    /(?:заказать|закаж|заказыва|закуп|купить|сырья|ингредиент|потребуется|остатк|нужно|хватит)/.test(q);
  if (stockRequest && !/брон|гост|заказов|прибыл|выруч|вчера/.test(q)) {
    const horizon = purchaseHorizon(q, today);
    if (!horizon)
      return {
        help: "Укажите день недели, например «до пятницы». Можно также спросить про сегодня, завтра или неделю."
      };
    const match = findIngredient(q, ingredients);
    if ("help" in match) return match;
    return { query: { kind: "stock", ingredient: match.id, horizon } };
  }
  if (/вчера|завтра|(?:^| )год|квартал|недел/.test(q)) return help;
  if (
    /точк|точек|филиал|заведени/.test(q) &&
    /эффектив|сравни|лучше|выгодн|больше|прибыльн/.test(q) &&
    !/сегодня|месяц|выруч|гост/.test(q)
  )
    return { query: { kind: "locations" } };
  if (
    /убрать|вывести|убер|пересмотр|невыгод|слаб|редко|убыточ/.test(q) &&
    /меню|блюд|позиц/.test(q) &&
    !/сегодня|месяц/.test(q)
  )
    return { query: { kind: "menu" } };
  if (
    /прогноз|до конца месяца|цел[ьи]|план.*месяц/.test(q) &&
    /месяц|выруч|прибыл/.test(q) &&
    !/сегодня|гост|закуп|прошл|брон/.test(q)
  )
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
    !/сегодня|точк|блюд|достав/.test(q)
  )
    return { query: { kind: "profit" } };
  return help;
}
