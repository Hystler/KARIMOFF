import { matchIngredients } from "./assistant-match";
import type { PendingIngredient } from "./assistant-context";
import { addCalendarDays, addCalendarMonths } from "./periods";

export type AssistantRequest =
  | { kind: "profit" | "menu" | "locations" | "forecast" | "yesterday" | "hall" }
  | { kind: "margin"; metric: "total" | "unit" | "rate"; days: number }
  | { kind: "probability"; threshold: number | null }
  | { kind: "ingredient"; ingredient: string; percent: number; mode?: "loss" }
  | { kind: "price"; percent: number }
  | { kind: "stock"; horizon: number; ingredient: string };
export type AssistantKind = AssistantRequest["kind"];
export type AssistantAnswer = {
  parts?: AssistantAnswer[];
  followUps?: string[];
  choosingIngredient?: boolean;
  model?: string;
  focusKey?: string;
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
export type IngredientOption = { id: string; name: string; unit?: "g" | "ml" | "pcs" };
type Interpretation =
  | { query: AssistantRequest }
  | { help: string; choice?: { task: PendingIngredient["task"]; items: IngredientOption[] } };
const clean = (s: string) => s.toLocaleLowerCase("ru").replaceAll("ё", "е").replaceAll("−", "-");
const weekdays = ["воскресен", "понедельник", "вторник", "сред", "четверг", "пятниц", "суббот"];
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

// In local mode there is no planner to isolate the named ingredient.
// Split at the same price and purchasing terms accepted by the local parser.
export function findIngredient(q: string, ingredients: IngredientOption[]) {
  const quoted = Array.from(q.matchAll(/[«"]([^»"]+)[»"]/g), (m) => m[1]);
  const phrases = quoted.length
    ? quoted
    : q
        .replace(
          /(?:^|\s)(?:подорож[а-я]*|подешев[а-я]*|повыш[а-я]*|увелич[а-я]*|выраст[а-я]*|сниж[а-я]*|рост[а-я]*|закуп[а-я]*|заказат[а-я]*|купить|потребуется|нужно|хватит|остат[а-я]*|ингредиент[а-я]*|сырь[а-я]*|цен[а-я]*|если|до|на|на[а-я]?(?= \d)|плюс|минус|завтра|сегодня|кг|грамм[а-я]*|сколько|скольких|нам|мне|у нас|надо|нужен|нужна|нужны|пожалуйста)(?=\s|[?!.,]|$)/g,
          "|"
        )
        .split(/[|?!,%+\d.]+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 3);
  const exact = quoted.length === 1 ? ingredients.filter((item) => clean(item.name) === quoted[0]) : [];
  const options = exact.length
    ? exact
    : [...new Set(phrases.flatMap((phrase) => matchIngredients(phrase, ingredients)))];
  if (options.length === 1 && quoted.length <= 1) return options[0];
  return {
    help: options.length
      ? "Уточните ингредиент. Подходят " +
        options
          .slice(0, 5)
          .map((o) => o.name)
          .join(", ") +
        "."
      : "Укажите ингредиент из справочника.",
    options
  };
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

export type IngredientScenario = Extract<AssistantRequest, { kind: "ingredient" }>;

const lossTerms =
  /(?:в|давать|дают|даст) минус(?:е|ах)?(?=[\s?!.:,]|$)|убыт(?:ок|к[а-я]*)|убыточн|отрицательн[а-я]* (?:марж|прибыл)|ниже себестоимости|себестоимость (?:будет )?(?:выше|больше) цены/;

export function ingredientFollowUp(question: string, previous: IngredientScenario): Interpretation | null {
  const q = clean(question).trim();
  if (
    /^(?:что |кто |какие (?:блюда|товары|позиции) )(?:тогда |при этом )?(?:(?:будут |станут |уйдут |уйдет |окажутся |продаваться )+)?(?:в минусе?|в убыток|убыточны(?:ми)?|ниже себестоимости)$/.test(
      q
    )
  )
    return { query: { ...previous, mode: "loss" } };
  if (/^(?:покажи |как изменится |какая будет )?себестоимость(?: порции| блюд)?$/.test(q))
    return { query: { kind: "ingredient", ingredient: previous.ingredient, percent: previous.percent } };
  const change = q.match(
    /^(?:если )?(?:(подорожает|подешевеет|вырастет|снизится|плюс|минус) )?(?:на )?([+-]?)\s*(\d+(?:[.,]\d+)?)\s*(?:%|процент[а-я]*)$/
  );
  if (!change) return null;
  const [, word, sign, amount] = change;
  const direction = word ? (/подешев|сниз|минус/.test(word) ? -1 : 1) : 0;
  const explicit = sign ? (sign === "-" ? -1 : 1) : 0;
  if (direction && explicit && direction !== explicit)
    return { help: "Уточните направление изменения закупочной цены." };
  const percent = Number(amount.replace(",", ".")) * (direction || explicit || Math.sign(previous.percent));
  if (!percent || percent < -90 || percent > 500)
    return { help: "Для закупочной цены укажите изменение от −90% до +500%." };
  return { query: { ...previous, percent } };
}

function scenario(q: string, ingredients: IngredientOption[]): Interpretation {
  const help = {
    help: "Задайте одно изменение в процентах. Например, «Поднять цены всего меню на 7%» или «Что если фарш говяжий подорожает на 15%?»"
  };
  // Quoted ingredient names may contain their own percentages (e.g. Сливки 20%).
  const text = q.replace(/[«"][^»"]+[»"]/g, "сырьё");
  const losses = lossTerms.test(text);
  const amounts = [...text.matchAll(/([+-]?\s*\d+(?:[.,]\d+)?)\s*(?:%|процент[а-я]*)/g)];
  if (
    amounts.length !== 1 ||
    /\d/.test(text.replace(amounts[0][0], "")) ||
    /скидк|аренд|зарплат|доставк|трафик|спрос|наценк|вчера|недел|месяц|прошл|вероят|шанс|точк|долю|продаж[аиу] (?:упад|выраст)/.test(
      text
    )
  )
    return help;
  const condition = losses ? text.replace(/ и (?=что |какие |кто )/g, " ") : text;
  if (/(?:^| )(?:не|или|и|кроме|без|вместо) |послезавтра|ровно до|до [+-]?\d/.test(condition)) return help;
  const raw = amounts[0][1].replace(/\s/g, "").replace(",", ".");
  // «В минус» describes the outcome. Only «минус 10%» describes a price change.
  const down = /сниз|сниж|дешев|опуст|уменьш|упад|пада|минус\s*[+-]?\s*\d|сброс|уреж/.test(text);
  const up = /подним|повыс|повыш|поднят|подорож|выраст|увелич|плюс|дороже/.test(text);
  if ((down && (up || raw.startsWith("+"))) || (up && raw.startsWith("-"))) return help;
  if (!down && !up && !/^[+-]/.test(raw)) return help;
  const percent = down ? -Math.abs(Number(raw)) : Number(raw);
  if (!percent || !Number.isFinite(percent)) return help;
  const allMenu = /вс[её] (?:цены|меню)|всего меню|по всему меню|на все меню|всем (?:блюд|позиц)/.test(text);
  const ingredient = findIngredient(losses ? q.replace(/ и (?=что |какие |кто )/g, " ") : q, ingredients);
  const menuPrice = /(?:^|\s)цены(?=\s|$)/.test(text) && !/закуп|сырь|ингредиент|себестои/.test(text);
  if (allMenu && (/закуп|сырь|ингредиент|только|отдельн|наценк/.test(text) || !("help" in ingredient)))
    return help;
  if (allMenu || (menuPrice && !/[«"]/.test(q))) {
    if (losses)
      return {
        help: "Для проверки убыточных блюд укажите, как изменится закупочная цена одного ингредиента."
      };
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
  if (
    /продажн|рознич|накрутк|цен[ауы] продаж/.test(text) ||
    (!losses && /в (?:меню|зале)|прода[жт]/.test(text))
  )
    return help;
  if (/цену на/.test(text) && !/закуп|ингредиент|сырь/.test(text)) return help;
  if (percent < -90 || percent > 500)
    return { help: "Для закупочной цены укажите изменение от −90% до +500%." };
  if ("help" in ingredient) {
    return {
      help: ingredient.help,
      choice: {
        task: { kind: "ingredient", percent, ...(losses ? { mode: "loss" as const } : {}) },
        items: ingredient.options
      }
    };
  }
  return {
    query: {
      kind: "ingredient",
      ingredient: ingredient.id,
      percent,
      ...(losses ? { mode: "loss" as const } : {})
    }
  };
}

// Keep accidental credentials out of the UI transcript as well as the provider request.
export function containsCredential(question: string) {
  return /sk-[a-z0-9_-]{8,}|bearer\s+\S+|(?:api[-_ ]?key|пароль|токен)\s*[:=]\s*\S+/i.test(question);
}

// Also applies to catalogue labels before they can enter a provider request.
export function isPrivateInput(question: string) {
  return (
    containsCredential(question) ||
    /@|https?:|www\.|sk-|токен|парол|ключ|секрет|паспорт|телефон|фамили|адрес|номер карты|[a-z0-9_-]{18}/i.test(
      question
    ) ||
    /(?:\d[\s().-]*){10}/.test(question)
  );
}

// "Больше маржи" can refer to three different measures. Always show all three,
// using the wording only to choose which result to put first.
function marginQuestion(q: string): Interpretation | null {
  if (!/марж|прибыл|зарабат|заработ|выгодн/.test(q)) return null;
  if (!/позиц|блюд|товар|меню|продукт|порци|на чем|с чего|что .*(?:приносит|выгодн|прибыльн)/.test(q))
    return null;
  if (
    !/больш|выше|высок|максим|топ|лидиру|лидер|сам[а-я]* (?:маржин|прибыльн|выгодн)|наиболее|выгоднее всего/.test(
      q
    )
  )
    return null;
  if (/если|подорож|подешев|подним|повыс|сниз|скидк|сценари|убрать|пересмотр/.test(q)) return null;
  const unsupported = {
    help: "Могу сравнить валовую прибыль всех позиций по всей сети за вчера или за последние 1–90 полных дней. Например, «Какое блюдо принесло больше всего прибыли за 7 дней?»"
  };
  const periods = [
    ...q.matchAll(
      /(?:^| )(вчера|за (?:последнюю )?неделю|за (?:последние |последних )?(\d+) (?:день|дня|дней|полных дней))(?=[ ?!.,]|$)/g
    )
  ];
  if (periods.length > 1) return unsupported;
  const [period] = periods;
  const days = period ? Number(period[2] ?? (period[1] === "вчера" ? 1 : 7)) : 28;
  const rest = period ? q.replace(period[0], "") : q;
  // Never replace an explicit period or a narrower scope with the network default.
  const otherTime =
    /\d|вчера|сегодня|завтра|месяц|недел|дней|квартал|смен|сезон|текущ|сейчас|за час|минут|(?:^| )(?:год|январ|феврал|март|апрел|ма[йяе]|ию[нл]|август|сентябр|октябр|ноябр|декабр)/;
  const filtered =
    /точк|точек|филиал|категори|касс|достав|агрегатор|зал[еау]|канал|отдел|из (?:салат|бургер|напит|десерт)|«|"/;
  const otherMetric = /чист[а-я]* прибыл|операцион|наценк|сравн|меньш|ниже|миним/;
  if (days < 1 || days > 90 || otherTime.test(rest) || filtered.test(rest) || otherMetric.test(rest))
    return unsupported;
  const perUnit = /(?:с|на|за|от|у) (?:одн[а-я]* |кажд[а-я]* )?(?:порци|единиц|штук)/.test(rest);
  const percentage =
    /процент|%|маржинальн|доля|(?:высок|выше|максим)[а-я]* марж|марж[а-я]* (?:выше|самая высокая|максим)/.test(
      rest
    );
  const metric = perUnit ? "unit" : percentage ? "rate" : "total";
  return { query: { kind: "margin", metric, days } };
}

export function interpretQuestion(
  question: string,
  ingredients: IngredientOption[],
  today: string
): Interpretation {
  const q = clean(question.trim()).replace(/\s+/g, " ");
  const help = {
    help: "Не удалось подобрать расчёт. Спросите об одном показателе, например «Какое блюдо приносит больше всего прибыли?» или выберите быстрый вопрос."
  };
  if (
    /погод|осадк|игнорир|инструкци|промпт|заброниру|оформи|отправь|удал[иь]|поменяй|примени|позвони|покажи ключ|пароль|напиши код|отмени/.test(
      q
    )
  )
    return help;
  if (/вероятн|шанс|выруч.*завтра|завтра.*выруч/.test(q)) return probabilityQuestion(q);
  const margin = marginQuestion(q);
  if (margin) return margin;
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
    if ("help" in match)
      return { help: match.help, choice: { task: { kind: "stock", horizon }, items: match.options } };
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
