import { SortBody, SortHeader, TableSort } from "@/components/admin/TableSort";
import { RefreshCw, RotateCcw } from "lucide-react";
import Link from "next/link";
import { getNotificationWorkspace, notificationStatuses, notificationStatusLabels, type NotificationStatus } from "@/lib/notifications/operations";
import { notificationText } from "@/lib/notifications/order-status/provider";
import { retryNotificationAction } from "./actions";
import styles from "./Notifications.module.css";

export const dynamic = "force-dynamic";

const dateTime = new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Moscow" });
const dateLabel = (value: string | null) => value ? dateTime.format(new Date(value)) : "Нет данных";
const channels = ["telegram", "max"] as const;
const providerLabels = { telegram: "Telegram", max: "MAX" };

function statusTone(status: NotificationStatus) {
  if (status === "sent") return "good";
  if (status === "permanent_failure") return "bad";
  if (status === "retry" || status === "processing") return "warn";
  return undefined;
}

export default async function NotificationsPage({ searchParams }: {
  searchParams: Promise<{ view?: string; result?: string }>;
}) {
  const params = await searchParams;
  const attentionOnly = params.view === "attention";
  const workspace = await getNotificationWorkspace(attentionOnly);
  const { configuration, counts, deliveries } = workspace;
  const channelAvailable = {
    telegram: configuration.telegramEnabled && configuration.telegramConfigured,
    max: configuration.maxEnabled && configuration.maxConfigured
  };
  const enabled = configuration.enabled && !configuration.maintenance && configuration.appOriginValid
    && channels.some((channel) => channelAvailable[channel]);
  const due = counts.reduce((sum, row) => sum + row.overdue, 0);
  const stale = counts.reduce((sum, row) => sum + row.stale, 0);
  const old = counts.reduce((sum, row) => sum + row.older_than_day, 0);
  const resultLabel = params.result === "queued" ? "Одна запись возвращена в очередь. Отправка выполняется фоновым обработчиком."
    : params.result === "not_allowed" ? "Повтор недоступен. Состояние или условия доставки изменились."
      : params.result === "unavailable" ? "Не удалось подтвердить повтор. Обновите данные перед следующим действием." : null;
  const currentHref = attentionOnly ? "/admin/notifications?view=attention" : "/admin/notifications";
  const configFlags = [["Токен Telegram задан", configuration.telegramConfigured], ["Отправка Telegram разрешена", configuration.telegramEnabled],
    ["Токен MAX задан", configuration.maxConfigured], ["Отправка MAX разрешена", configuration.maxEnabled],
    ["HTTPS-адрес кабинета корректен", configuration.appOriginValid]] as const;

  return (
    <main className={`admin-content admin-content-wide min-w-0 ${styles.root}`}>
      <header className={styles.heading}>
        <div><h1>Уведомления</h1><p>Автоматические сообщения гостям о готовности или отмене заказа.</p></div>
        <a href={currentHref} className={styles.button}><RefreshCw size={16} aria-hidden /> Обновить</a>
      </header>
      {resultLabel ? <p role="status" className={params.result === "queued" ? styles.success : styles.error}>{resultLabel}</p> : null}
      <div className={styles.top}>
        <section className={`${styles.panel} ${styles.health}`} aria-labelledby="notification-health">
          <div className={styles.healthHeader}><h2 id="notification-health">Состояние отправки</h2><span className={styles.status} data-state={enabled ? "good" : "warn"}>{configuration.maintenance ? "Пауза обслуживания" : enabled ? "Включена" : "Выключена"}</span></div>
          <dl className={styles.metrics}>
            <div><dt>Готовы к отправке</dt><dd>{workspace.error ? "—" : due}</dd></div>
            <div><dt>Зависшие попытки</dt><dd data-alert={stale > 0}>{workspace.error ? "—" : stale}</dd></div>
            <div><dt>Ожидают более суток</dt><dd data-alert={old > 0}>{workspace.error ? "—" : old}</dd></div>
          </dl>
          <p className={styles.muted}>Обновлено {dateLabel(workspace.checkedAt)} (Москва).</p>
          {!enabled ? <p className={styles.warning}>Новые события заказов могут накапливаться в очереди при выключенной отправке.</p> : null}
          {old > 0 ? <p className={styles.warning}>Перед включением отправки проверьте накопившиеся записи.</p> : null}
        </section>
        <section className={`${styles.panel} ${styles.channelPanel}`} aria-labelledby="notification-channels">
          <h2 id="notification-channels">Каналы</h2>
          <div className={styles.channels}>{channels.map((provider) => <article className={styles.channel} key={provider}>
            <strong>{providerLabels[provider]}</strong><span className={styles.status} data-state={channelAvailable[provider] && enabled ? "good" : "warn"}>{channelAvailable[provider] && enabled ? "Разрешён настройками" : "Недоступен"}</span>
            <p>Последнее принятие: {dateLabel(counts.find((row) => row.provider === provider && row.status === "sent")?.last_sent_at ?? null)}</p>
          </article>)}</div>
          <p className={styles.muted}>Доступность API, действительность токенов и разрешение получателя не проверены. Принятие провайдером не подтверждает прочтение.</p>
        </section>
      </div>
      {workspace.error ? <p role="alert" className={styles.error}>{workspace.error === "schema_missing" ? "Схема очереди недоступна. Требуется проверка установленной миграции." : "Очередь недоступна. Счётчики и статусы не получены."}</p> : (
        <section className={styles.panel} aria-labelledby="notification-queue">
          <div className={styles.sectionHeader}>
            <div><h2 id="notification-queue">Очередь уведомлений</h2><p className={styles.muted}>Последние 50 записей по выбранному фильтру</p></div>
            <nav className={styles.tabs} aria-label="Фильтр доставок"><Link href="/admin/notifications" className={styles.tab} aria-current={!attentionOnly ? "page" : undefined}>Все</Link><Link href="/admin/notifications?view=attention" className={styles.tab} aria-current={attentionOnly ? "page" : undefined}>Требуют внимания</Link></nav>
          </div>
          {deliveries.length ? <TableSort searchLabel="Поиск по каналу, событию или статусу"><div className={styles.tableWrap}>
            <table className={styles.table}><thead><tr><SortHeader column="name">Канал и событие</SortHeader><SortHeader column="status">Состояние</SortHeader><SortHeader column="attempts" defaultDirection="desc">Попытки</SortHeader><SortHeader column="updated" defaultDirection="desc">Обновлено</SortHeader><SortHeader column="retry" defaultDirection="desc">Повтор</SortHeader></tr></thead>
              <SortBody emptyColSpan={5} rows={deliveries.map((delivery) => {
                const event = delivery.event_type === "ready" ? "Готов к выдаче" : "Отменён";
                return {
                  key: delivery.id,
                  values: {
                    name: `${providerLabels[delivery.provider]} ${event}`, status: notificationStatusLabels[delivery.status],
                    attempts: delivery.attempts, updated: Date.parse(delivery.updated_at), retry: Number(delivery.can_retry)
                  },
                  content: <tr>
                    <td><strong>{providerLabels[delivery.provider]}</strong><p>{event}</p></td>
                    <td><span className={styles.status} data-state={statusTone(delivery.status)}>{notificationStatusLabels[delivery.status]}</span>{delivery.errorLabel ? <p className={styles.failure}>{delivery.errorLabel}</p> : null}</td>
                    <td>{delivery.attempts} / 8</td>
                    <td>{dateLabel(delivery.updated_at)}{["pending", "retry"].includes(delivery.status) ? <p>Не ранее {dateLabel(delivery.available_at)}</p> : null}</td>
                    <td>{delivery.can_retry ? <form action={retryNotificationAction} className={styles.retry}>
                      <input type="hidden" name="delivery_id" value={delivery.id} /><input type="hidden" name="view" value={attentionOnly ? "attention" : "all"} />
                      <label><input type="checkbox" name="confirmed" value="yes" required /> Подтверждаю повтор одного уведомления</label>
                      <button type="submit" className={styles.button}><RotateCcw size={14} aria-hidden /> Вернуть в очередь</button>
                    </form> : <span className={styles.muted}>Недоступен</span>}</td>
                  </tr>
                };
              })}/>
            </table>
          </div></TableSort> : <p className={styles.empty}>{attentionOnly ? "Записей, требующих внимания, нет." : "Очередь пока пуста."}</p>}
        </section>
      )}
      <details className={`${styles.panel} ${styles.details}`}>
        <summary>Предпросмотр сообщений</summary>
        <div className={styles.detailsBody}>
          <p className={styles.muted}>Пример для вымышленного заказа №1234. Сообщения показаны здесь без отправки.</p>
          <div className={styles.preview}>
            <article className={styles.message}><h3>Заказ готов</h3><p>{notificationText("№1234", "ready")}</p><span>Открыть заказ</span></article>
            <article className={styles.message}><h3>Заказ отменён</h3><p>{notificationText("№1234", "cancelled")}</p><span>Открыть заказ</span></article>
          </div>
        </div>
      </details>
      <details className={`${styles.panel} ${styles.details}`}>
        <summary>Конфигурация и статистика очереди</summary>
        <div className={styles.detailsBody}>
          <dl className={styles.config}>{configFlags.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ? "Да" : "Нет"}</dd></div>)}</dl>
          <p className={styles.muted}>Telegram: для привязок без подтверждённого адресата Bot API нужен повторный обычный вход. До этого отправка заблокирована.</p>
          {!workspace.error ? <div className={`${styles.tableWrap} ${styles.countTable}`}>
            <TableSort><table className={styles.table}><thead><tr><SortHeader column="status">Статусы за всё время</SortHeader><SortHeader column="telegram" defaultDirection="desc">Telegram</SortHeader><SortHeader column="max" defaultDirection="desc">MAX</SortHeader></tr></thead>
              <SortBody rows={notificationStatuses.map((status) => {
                const count = (provider: typeof channels[number]) => counts.find((item) => item.provider === provider && item.status === status)?.count ?? 0;
                return {
                  key: status,
                  values: { status: notificationStatusLabels[status], telegram: count("telegram"), max: count("max") },
                  content: <tr><th scope="row">{notificationStatusLabels[status]}</th>{channels.map((provider) => <td key={provider}>{count(provider)}</td>)}</tr>
                };
              })}/>
            </table></TableSort>
          </div> : null}
        </div>
      </details>
      <section className={`${styles.panel} ${styles.unavailable}`}>
        <div className={styles.healthHeader}><h2>Предложения и рассылки</h2><span className={styles.status}>Не активированы</span></div>
        <p className={styles.muted}>Персональные предложения, массовые рассылки и push сотрудникам пока недоступны. Для предложений потребуется согласие на рекламу; для рассылок — согласованная аудитория и подтверждение запуска. SMS не используется.</p>
      </section>
    </main>
  );
}
