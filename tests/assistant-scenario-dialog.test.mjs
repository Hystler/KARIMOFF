import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const now = new Date("2026-12-24T09:00:00Z");
const scope = { role: "owner", locationIds: null, cacheKey: "owner:test" };
const ingredient = "8203aef1-21a9-445d-a15f-e0193035dd0b";
const ingredients = [{ id: ingredient, name: "Фарш говяжий" }];
const lossQuestion = "Если говяжий фарш подорожает на 10%, то какие позиции будут продаваться в минус?";

function dialog(plans = null, directory = ingredients, lookups = []) {
  const calls = [];
  const scenarios = [];
  const { answerDialog } = loadTypeScript("src/lib/analytics/assistant-dialog.ts", {
    "server-only": {},
    zod: { z },
    "@/lib/format": loadTypeScript("src/lib/format.ts"),
    "@/lib/reservations/model": {},
    "@/lib/postgres/server": { getPostgresSql: () => () => directory },
    "./assistant-ingredient": {
      ingredientScenario: async (_, id, percent, mode) => {
        scenarios.push([id, percent, mode]);
        return { title: "Сценарий", body: "", rows: [{ label: "Блюдо", value: "Данные расчёта" }] };
      }
    },
    "./assistant-probability": {
      revenueProbability: async (_, day, threshold) => ({ title: String(threshold ?? "week"), body: day })
    },
    "./forecast": {},
    "./planning": {},
    "./trade": {},
    "./menu-report": {
      loadMenu: async ({ range }) => {
        const long = range.fromDateKey === "2026-09-24";
        return {
          rows: ["Суп", "Паста"].map((name, id) => {
            const profit = long === Boolean(id) ? 600 : 200;
            return {
              key: String(id),
              name,
              profit,
              revenue: 1000,
              sold: 10,
              saleRevenue: 1000,
              unitProfit: profit / 10,
              pairs: []
            };
          })
        };
      }
    },
    "./assistant-operations": { operations: {} },
    "./assistant-breakdowns": { breakdowns: {} },
    "./assistant-openai": {
      withAssistantModel: async (_, __, request) => {
        assert.ok(plans, "В локальном режиме не должно быть обращений к модели");
        return { route: "openai", plan: await request("test") };
      }
    },
    "./assistant-router": {
      assistantModel: "test",
      requestStructured: async (_key, _guide, payload) => {
        const steps = plans[calls.length];
        calls.push(JSON.parse(payload));
        return { steps, lookups };
      }
    }
  });
  const ask = (question, context = null) =>
    answerDialog(scope, { question, context, useAI: Boolean(plans) }, now);
  return { ask, scenarios, calls };
}

test("смена периода пересчитывает рейтинг, а просьба «по нему» оставляет конкретное блюдо", async () => {
  const { ask } = dialog();
  const first = await ask("На какой позиции мы зарабатываем больше всего маржи?");
  assert.match(first.answer.title, /Суп/);
  const later = await ask("ок, а за 3 месяца последних?", first.context);
  assert.match(later.answer.title, /Паста/);
  assert.match(later.answer.links[0].href, /from=2026-09-24&to=2026-12-23/);
  const rate = await ask("А в процентах?", later.context);
  assert.match(rate.answer.title, /Паста.*60%/);
  const earlier = await ask("Сравни с прошлым периодом", rate.context);
  assert.match(earlier.answer.links[1].href, /from=2026-06-24&to=2026-09-23/);
  const fixed = await ask("А по нему за 3 последних месяца?", first.context);
  assert.match(fixed.answer.title, /Суп.*200/);
  const direct = await ask("Какое блюдо приносит больше всего прибыли за последние три месяца?");
  assert.equal(direct.answer.title, later.answer.title);
  assert.equal((await ask("А за 14 месяцев?", first.context)).answer.title, "Нужно уточнение");
});

test("направление закупочной цены и убыточность блюда независимы, новый процент заменяет предыдущий", async () => {
  const { ask, scenarios } = dialog();
  let context = null;
  for (const question of [
    lossQuestion,
    "Ок, а на 20%?",
    "А если подешевеет на 2,5 процента?",
    "А на 7%?",
    "А если +35%?",
    "Как изменится себестоимость?",
    "Какие позиции уйдут в минус?"
  ]) {
    const reply = await ask(question, context);
    assert.equal(reply.answer.title, "Сценарий", question);
    context = reply.context;
  }
  assert.deepEqual(
    scenarios,
    [10, 20, -2.5, -7, 35, 35, 35].map((percent, i) => [ingredient, percent, i === 5 ? undefined : "loss"])
  );
  for (const question of ["А если подорожает на -7%?", "А если на 501%?", "А если на -91%?"]) {
    assert.match((await ask(question, context)).answer.title, /уточнение/);
  }
  assert.equal(scenarios.length, 7);
});

test("поддерживает вопрос об убытке до и после условия, отклоняет неоднозначные сценарии", async () => {
  const { ask, scenarios } = dialog();
  for (const question of [
    "Что уйдёт в минус, если фарш говяжий подорожает на 10%?",
    "Какие блюда станут убыточными, если цена говяжьего фарша вырастет на 10 процентов?",
    "Если «Фарш говяжий» подорожает на 10%, какие позиции окажутся ниже себестоимости?",
    "Фарш говяжий +10%. Какие блюда будут в убыток?",
    "Что если говяжий фарш подорожает на 10%? Какие блюда уйдут в минус?"
  ]) {
    await ask(question);
    assert.deepEqual(scenarios.at(-1), [ingredient, 10, "loss"], question);
  }
  assert.equal(scenarios.length, 6);
  const missing = await ask("Если свиной фарш подорожает на 10%, что уйдет в минус?");
  assert.equal(missing.answer.title, "Нужно уточнение по ингредиенту");
  assert.deepEqual(missing.answer.followUps, []);
  assert.equal(JSON.parse(missing.context).pending.task.percent, 10);
  for (const question of [
    "Если говяжий фарш подорожает на -10%, что уйдёт в минус?",
    "Что если фарш подорожает на 10%, а мука на 5%?",
    "Что если фарш не подорожает на 10%?"
  ])
    assert.equal((await ask(question)).answer.title, "Нужно уточнение", question);
  assert.equal(scenarios.length, 6);
});

test("запятая перед «что» не превращает оценку вероятности в исторический отчёт", async () => {
  const { ask } = dialog();
  for (const [question, threshold] of [
    ["Каков шанс, что завтра выручка будет выше 90 000 ₽?", "90000"],
    ["Какова вероятность, что завтра выручка превысит 90,5 тысяч рублей?", "90500"],
    ["Каков шанс, что завтра выручка будет выше, чем неделю назад?", "week"]
  ]) {
    const { answer } = await ask(question);
    assert.equal(answer.kind, "probability", question);
    assert.equal(answer.title, threshold);
  }
});

test("Terra выбирает отчёт или сценарий, ACORE связывает только данные из вопроса и контекста", async () => {
  const loss = { scenario: "loss", entity: "говяжий фарш", parameter: "VALUE_A", direction: "up" };
  const { ask, calls, scenarios } = dialog([
    [loss],
    [{ ...loss, entity: "previous", direction: "same" }],
    [{ ...loss, scenario: "ingredient", parameter: "previous", entity: "previous", direction: "same" }],
    [{ scenario: "probability", parameter: "VALUE_A" }],
    [{ ...loss, entity: "NAME_A" }],
    [loss],
    [loss],
    [loss],
    [loss]
  ]);
  const start = await ask(lossQuestion);
  const next = await ask("А на 20%?", start.context);
  await ask("А что с себестоимостью?", next.context);
  assert.equal(
    (await ask("Какой шанс, что завтра выручка превысит 90,5 тысяч рублей?")).answer.title,
    "90500"
  );
  await ask("Что будет с «Фарш говяжий» при росте цены на 15%?");
  for (const bad of [
    "Если говяжий фарш подорожает на 200 рублей?",
    "Если говяжий фарш подорожает на -5%?",
    "Если говяжий фарш подорожает на 501%?",
    "Если молоко подорожает на 5%?"
  ]) {
    assert.match((await ask(bad)).answer.title, /уточнение/);
  }
  assert.deepEqual(scenarios, [
    [ingredient, 10, "loss"],
    [ingredient, 20, "loss"],
    [ingredient, 20, undefined],
    [ingredient, 15, "loss"]
  ]);
  assert.deepEqual(calls[1].previous, ["scenario:loss:up"]);
  assert.doesNotMatch(JSON.stringify(calls), /\d|Фарш говяжий/);
});

const poultry = [
  { id: "8203aef1-21a9-445d-a15f-e0193035dd0c", name: "Куриное филе" },
  { id: "8203aef1-21a9-445d-a15f-e0193035dd0d", name: "Яйцо куриное С1" },
  { id: "8203aef1-21a9-445d-a15f-e0193035dd0e", name: "Филе лосося" }
];
const userQuestion = "Какие позиции бцдт давать минус при подорожании курицы нак 15%";
const chickenLoss = { scenario: "loss", entity: "курицы", parameter: "VALUE_A", direction: "up" };
test("слово «курицы» выбирает мясо, при этом условие убыточности и процент сохраняются", async () => {
  for (const isOnline of [true, false]) {
    const { ask, calls, scenarios } = dialog(
      isOnline ? [[chickenLoss], [{ ...chickenLoss, entity: "previous", direction: "same" }]] : null,
      poultry
    );
    const first = await ask(userQuestion);
    assert.equal(first.answer.title, "Сценарий");
    await ask("А на 20%?", first.context);
    assert.deepEqual(scenarios, [
      [poultry[0].id, 15, "loss"],
      [poultry[0].id, 20, "loss"]
    ]);
    assert.doesNotMatch(JSON.stringify(calls), /Куриное филе|Яйцо|лосося|15|20/);
  }
});
test("две части курицы дают выбор, подробность можно дописать или выбрать по порядку без запроса к модели", async () => {
  const thigh = { id: "8203aef1-21a9-445d-a15f-e0193035dd0f", name: "Бедро куриное" };
  const directory = [...poultry, thigh];
  const { ask, calls, scenarios } = dialog([[chickenLoss]], directory, [
    { mention: "курицы", terms: ["Куриное филе"] }
  ]);
  const first = await ask(userQuestion);
  assert.deepEqual(first.answer.followUps, ["Куриное филе", "Бедро куриное"]);
  assert.match(first.answer.body, /\+15%/);
  assert.deepEqual(scenarios, []);
  for (const choice of ["Филе", "второе", "Бедро куриное"]) {
    const next = await ask(choice, first.context);
    assert.equal(next.answer.title, "Сценарий");
    assert.equal(JSON.parse(next.context).pending, undefined);
  }
  assert.deepEqual(
    scenarios.map((r) => r[0]),
    [poultry[0].id, thigh.id, thigh.id]
  );
  assert.ok(scenarios.every(([, percent, mode]) => percent === 15 && mode === "loss"));
  directory.pop();
  await ask("2", first.context);
  assert.equal(scenarios.length, 3);
  assert.equal(calls.length, 1);
});
test("только подсказка модели требует подтверждения реальной позиции, неопределённый запрос сохраняет условия", async () => {
  const { ask, scenarios } = dialog([[{ ...chickenLoss, entity: "птицы" }]], poultry, [
    { mention: "птицы", terms: ["Куриное филе", "Неизвестное название"] }
  ]);
  const result = await ask(userQuestion.replace("курицы", "птицы"));
  assert.deepEqual(result.answer.followUps, ["Куриное филе"]);
  assert.deepEqual(scenarios, []);
  await ask("да", result.context);
  assert.deepEqual(scenarios, [[poultry[0].id, 15, "loss"]]);
  const absent = dialog([[{ ...chickenLoss, entity: "дичи" }]], poultry);
  const unknown = await absent.ask(userQuestion.replace("курицы", "дичи"));
  assert.deepEqual(unknown.answer.followUps, []);
  await absent.ask("Куриное филе", unknown.context);
  assert.deepEqual(absent.scenarios, [[poultry[0].id, 15, "loss"]]);
});

test("уточнение работает и при отключённой модели, и при ответе названием с процентом жирности", async () => {
  const directory = ["Масло оливковое", "Масло для фритюра", "Масло сливочное 82,5%"].map((name, i) => ({
    ...poultry[i],
    name
  }));
  const { ask, scenarios } = dialog(null, directory);
  const first = await ask("Какие позиции уйдут в минус при подорожании масла на 15%?");
  assert.deepEqual(
    first.answer.followUps,
    directory.map((i) => i.name)
  );
  for (const name of ["Для фритюра", "Сливочное", "Масло сливочное 82,5%"]) await ask(name, first.context);
  assert.deepEqual(
    scenarios,
    [1, 2, 2].map((i) => [directory[i].id, 15, "loss"])
  );
});
