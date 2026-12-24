import "server-only";

import { readFile } from "node:fs/promises";
import { classifyQuestion, type AssistantPlan } from "./assistant-router";
import { containsCredential, type AssistantAnswer } from "./advisor";

async function apiKey() {
  const key = process.env.OPENAI_API_KEY?.trim();
  if (key) return key;
  const file = process.env.ACORE_OPENAI_KEY_FILE;
  if (!file) return "";
  // The launcher sets an absolute path outside the project. No client-provided paths.
  return (await readFile(file, "utf8").catch(() => "")).trim();
}

export async function assistantConfigured() {
  return Boolean(await apiKey());
}

const usage = new Map<string, { until: number; count: number; pending: boolean }>();
function reserve(actor: string) {
  const now = Date.now();
  for (const [id, item] of usage) if (item.until <= now && !item.pending) usage.delete(id);
  const bucket = usage.get(actor) ?? { until: now + 60_000, count: 0, pending: false };
  if (bucket.pending || bucket.count >= 10) return null;
  bucket.pending = true;
  bucket.count++;
  usage.set(actor, bucket);
  return bucket;
}

type Routing<T> =
  | { route: "openai"; plan: T }
  | { route: Exclude<AssistantAnswer["route"], "openai" | undefined> };

export async function routeQuestion(question: string, actor: string): Promise<Routing<AssistantPlan>> {
  return withAssistantModel(question, actor, classifyQuestion);
}

export async function withAssistantModel<T>(
  question: string,
  actor: string,
  request: (key: string, masked: string) => Promise<T>
): Promise<Routing<T>> {
  if (
    containsCredential(question) ||
    /@|https?:|www\.|sk-|токен|парол|ключ|секрет|паспорт|телефон|фамили|адрес|номер карты|[a-z0-9_-]{18}/i.test(
      question
    ) ||
    /(?:\d[\s().-]*){10}/.test(question)
  )
    return { route: "private" };
  const key = await apiKey();
  if (!key) return { route: "offline" };
  const bucket = reserve(actor);
  if (!bucket) return { route: "busy" };
  try {
    const masked = question.replace(/[«"][^»"]+[»"]/g, "«название»").replace(/\d+(?:[.,]\d+)?/g, "<число>");
    return { route: "openai", plan: await request(key, masked) };
  } catch {
    // Provider errors, refusals and malformed output never become part of an answer or log.
    return { route: "offline" };
  } finally {
    bucket.pending = false;
  }
}
