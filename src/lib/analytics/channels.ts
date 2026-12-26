import type { AnalyticsChannel } from "./types";

export const channelLabels: Record<AnalyticsChannel, string> = {
  pos_evotor: "Касса",
  web: "Сайт",
  mobile: "Приложение",
  aggregator: "Агрегаторы"
};

export const channelColors: Record<AnalyticsChannel, string> = {
  pos_evotor: "var(--analytics-ink, #7042d3)",
  web: "var(--channel-web, #a78adf)",
  mobile: "var(--channel-mobile, #2369D5)",
  aggregator: "var(--channel-aggregator, #187852)"
};

export function getChannelLabel(channel: string) {
  return channelLabels[channel as AnalyticsChannel] ?? "Другой канал";
}
