import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { assistantModel, classifyQuestion } from "../src/lib/analytics/assistant-router.ts";

async function connect() {
  let key = "";
  for await (const chunk of process.stdin) key += chunk;
  key = key.trim();
  if (!/^sk-[A-Za-z0-9_-]{16,500}$/.test(key)) {
    console.error("Проверьте формат ключа OpenAI. Сохранение отменено.");
    process.exitCode = 1;
    return;
  }
  try {
    const plan = await classifyQuestion(key, "Какая выручка была вчера?");
    if (plan.intent !== "yesterday") throw new Error("unexpected_intent");
  } catch (error) {
    const reason = {
      openai_http_401: "OpenAI отклонил ключ. Проверьте его и повторите попытку.",
      openai_http_403: "Нет доступа к API. Проверьте права ключа.",
      openai_http_404: "Проверьте доступ проекта к модели " + assistantModel + ".",
      openai_http_429: "Проверьте баланс и лимиты проекта OpenAI."
    }[error.message];
    console.error(
      reason || "Не удалось подтвердить ответ OpenAI. Проверьте подключение и повторите попытку."
    );
    process.exitCode = 1;
    return;
  }
  const directory = join(homedir(), "Library", "Application Support", "ACORE", "assistant");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = join(directory, randomUUID());
  try {
    await writeFile(temporary, key, { flag: "wx", mode: 0o600 });
    await rename(temporary, join(directory, "openai.key"));
  } finally {
    await rm(temporary, { force: true });
  }
}

connect().catch(() => {
  console.error("Не удалось сохранить ключ. Проверьте доступ к папке ACORE.");
  process.exitCode = 1;
});
