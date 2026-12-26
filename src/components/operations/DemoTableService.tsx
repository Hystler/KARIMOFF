"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Armchair,
  Banknote,
  Check,
  ChefHat,
  ChevronRight,
  CreditCard,
  HandPlatter,
  Plus,
  ShoppingBag,
  X
} from "lucide-react";
import { demoFloor, updateDemoBill } from "@/app/pos/demo-actions";
import { checkAmount, type DemoFloor } from "@/lib/order-flow/demo-bill";
import type { DemoCommand } from "@/lib/order-flow/demo-dining";
import { serializePosCart, type PosCartLine } from "@/lib/order-flow/pos-cart";
import type { OrderLocation } from "@/lib/order-flow/types";
import { people, seats } from "@/lib/reservations/model";
import s from "./DemoTableService.module.css";

const rub = (n: number) => n.toLocaleString("ru-RU", { maximumFractionDigits: 2 }) + " ₽";
const progress = {
  new: "В очереди",
  accepted: "Принят",
  cooking: "Готовится",
  ready: "Можно подать",
  handed_out: "Подано",
  handed_to_courier: "У курьера",
  cancelled: "Отменён"
};
type PayCommand = Extract<DemoCommand, { kind: "checkout" }>;
type VisitChoice = DemoFloor["tables"][number];

function Modal({
  title,
  onClose,
  busy,
  children
}: {
  title: string;
  onClose: () => void;
  busy: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      className={s.modal}
      ref={ref}
      aria-labelledby="service-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header>
        <h2 id="service-title">{title}</h2>
        <button type="button" aria-label="Закрыть" disabled={busy} onClick={onClose}>
          <X size={20} />
        </button>
      </header>
      {children}
    </dialog>
  );
}

type ServiceProps = {
  enabled: boolean;
  locationId: string;
  locations: OrderLocation[];
  initialVisit?: string;
  cart: PosCartLine[];
  total: number;
  idempotencyKey: string;
  customerId?: string;
  guestName: string;
  comment: string;
  reset: () => void;
};

export function useDemoDining({
  enabled,
  locationId,
  locations,
  initialVisit,
  cart,
  total,
  idempotencyKey,
  customerId,
  guestName,
  comment,
  reset
}: ServiceProps) {
  const router = useRouter();
  const [floor, setFloor] = useState<DemoFloor>();
  const [visitId, setVisitId] = useState<string | null>(initialVisit ?? null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<"room" | "pay" | "close" | null>(null);
  const [choice, setChoice] = useState<VisitChoice>();
  const [guests, setGuests] = useState(2);
  const [duration, setDuration] = useState(90);
  const [invoice, setInvoice] = useState<PayCommand>();
  const [terminal, setTerminal] = useState(false);
  const [lost, setLost] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const serial = useRef(0);
  const working = useRef(false);
  const savedKey = "acore:demo:visit:" + locationId;
  const visit = floor?.visits.find((v) => v.id === visitId);
  const { ids, due } = checkAmount(visit);
  const ready = !!floor && !unavailable && !lost && !busy;
  const orderCount = cart.length;
  const payable = due + total;
  const allServed = visit?.rounds.every((r) => ["cancelled", "handed_out"].includes(r.status));

  const reload = useCallback(async () => {
    const seq = ++serial.current;
    try {
      const result = await demoFloor(locationId);
      if (seq !== serial.current) return;
      if (result.ok) {
        setFloor(result.data);
        setUnavailable(false);
      } else {
        setUnavailable(true);
        setError(result.message);
      }
    } catch {
      if (seq === serial.current) setUnavailable(true);
    }
  }, [locationId]);

  useEffect(() => {
    if (!enabled) return;
    const start = window.setTimeout(() => {
      const prev = initialVisit || sessionStorage.getItem(savedKey);
      if (prev) setVisitId(prev);
      void reload();
    }, 0);
    const refresh = () => {
      if (!document.hidden && !working.current) void reload();
    };
    const timer = window.setInterval(refresh, 7500);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(start);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [enabled, initialVisit, reload, savedKey]);

  const invalid = Boolean(visitId && floor && !visit);
  function pick(id: string | null) {
    if (id) sessionStorage.setItem(savedKey, id);
    else sessionStorage.removeItem(savedKey);
    const url = new URL(window.location.href);
    url.searchParams.set("location", locationId);
    if (id) url.searchParams.set("visit", id);
    else url.searchParams.delete("visit");
    window.history.replaceState(null, "", url);
    setVisitId(id);
    setNotice("");
    setError("");
    setModal(null);
  }
  function selectVisit(id: string | null) {
    if (visit && visit.id !== id && orderCount > 0 &&
      !window.confirm("Перенести ещё не отправленные блюда в другой счёт?")) return;
    pick(id);
  }
  function openRoom() {
    setChoice(undefined);
    setError("");
    setNotice("");
    setModal("room");
    void reload();
  }
  async function apply(cmd: DemoCommand) {
    if (working.current) return;
    if (cmd.kind === "seat" && visit && orderCount > 0 &&
      !window.confirm("Перенести ещё не отправленные блюда на новый стол?")) return;
    working.current = true;
    serial.current++;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const result = await updateDemoBill(locationId, cmd);
      if (result.ok) {
        await reload();
        if (cmd.kind === "checkout") reset();
        pick(result.data.visitId);
        setNotice(result.data.message);
        document.getElementById("pos-order")?.scrollTo({ top: 0, behavior: "auto" });
      } else {
        setError(result.message);
        if (cmd.kind === "checkout") setModal(null);
        await reload();
      }
    } catch {
      setLost(true);
      setError("Связь прервалась. Проверьте заказы перед повторной отправкой.");
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  function command(method: PayCommand["method"]): PayCommand {
    return {
      kind: "checkout",
      visitId: visit?.id ?? null,
      version: visit?.version ?? null,
      method,
      idempotencyKey,
      customerId: customerId ?? null,
      name: guestName,
      comment,
      items: serializePosCart(cart),
      dueIds: method === "later" ? [] : ids,
      amountKopecks: Math.round((method === "later" ? total : payable) * 100)
    };
  }
  function pay() {
    setError("");
    setInvoice(command("bank_card"));
    setTerminal(false);
    setModal("pay");
  }
  if (!enabled) return null;
  const close = () => {
    setModal(null);
    setError("");
  };
  const alert = error ? (
    <p role="alert" className={s.error}>
      {error}
    </p>
  ) : null;
  const disabled = !ready || invalid;
  const bar = (
    <section className={s.bar} aria-label="Обслуживание в зале">
      <div className={s.toolbar}>
        {locations.length > 1 && (
          <select
            aria-label="Точка обслуживания"
            value={locationId}
            disabled={busy || !!orderCount}
            onChange={(e) => router.replace("/pos?location=" + e.target.value)}
          >
            {locations.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        )}
        <button type="button" className={s.primary} onClick={openRoom} disabled={busy}>
          <Armchair size={18} />
          Столы
          <Plus size={16} />
        </button>
        <div className={s.tabs}>
          {floor?.visits.map((v) => (
            <button
              key={v.id}
              aria-pressed={v.id === visitId}
              type="button"
              disabled={busy}
              onClick={() => selectVisit(v.id)}
            >
              <strong>
                {v.room} · Стол {v.label}
              </strong>
              <small>
                {people(v.guests)} · {v.rounds.some((r) => r.status === "ready") ? "Можно подать · " : ""}
                {checkAmount(v).due
                  ? rub(checkAmount(v).due)
                  : v.rounds.some((r) => r.paid)
                    ? "Оплачено"
                    : "Новый"}
              </small>
            </button>
          ))}
          <button type="button" aria-pressed={!visitId} disabled={busy} onClick={() => selectVisit(null)}>
            <strong>Без стола</strong>
            <small>Оплата сразу</small>
          </button>
        </div>
      </div>
      <div className={s.help}>
        <span>Демо</span>
        {unavailable ? (
          <button type="button" onClick={() => void reload()}>
            Нет связи с залом. Обновить
          </button>
        ) : !floor ? (
          "Загружаем столы…"
        ) : invalid ? (
          "Визит завершён или недоступен. Выберите стол."
        ) : visit ? (
          "Добавляйте блюда по мере заказа. Рассчитайте гостей, когда они попросят счёт."
        ) : (
          "Для оплаты в конце откройте стол или выберите гостей, которые уже в зале."
        )}
        {(visit || orderCount > 0) && (
          <a href="#pos-order">
            К счёту <ChevronRight size={14} />
          </a>
        )}
      </div>
    </section>
  );

  const history = (
    <div className={s.service}>
      {alert}
      {notice && !orderCount && (
        <p className={s.success} role="status">
          {notice}
        </p>
      )}
      {lost && (
        <button type="button" className={s.secondary} onClick={() => window.location.reload()}>
          Перезагрузить кассу
        </button>
      )}
      {visit ? (
        <section className={s.bill}>
          <div className={s.row}>
            <h2>Стол {visit.label}</h2>
            <strong>{rub(due)}</strong>
          </div>
          <div className={s.row}>
            <small>
              {visit.room} · {people(visit.guests)} с {visit.since}
            </small>
            <small>К оплате</small>
          </div>
          {visit.rounds.map((r) => (
            <div key={r.id} className={s.round}>
              <div className={s.row}>
                <strong>
                  {r.number} · {progress[r.status]}
                </strong>
                <b>{rub(r.total)}</b>
              </div>
              <p>{r.items}</p>
              <small>
                {r.takenBy} ·{" "}
                {r.status === "cancelled" ? "Исключён из счёта" : r.paid ? "Оплачено" : "В счёте"}
              </small>
              {r.status === "ready" && (
                <button
                  type="button"
                  disabled={disabled}
                  className={s.primary}
                  onClick={() => void apply({ kind: "serve", visitId: visit.id, orderId: r.id })}
                >
                  <HandPlatter size={18} />
                  Подать блюда
                </button>
              )}
            </div>
          ))}
          {!allServed && !orderCount && !due && (
            <p className={s.reminder}>Счёт оплачен. Подайте все блюда, чтобы завершить визит.</p>
          )}
          {allServed && !due && !orderCount && (
            <button
              type="button"
              className={s.secondary}
              disabled={disabled}
              onClick={() => setModal("close")}
            >
              <Check size={17} />
              Завершить визит
            </button>
          )}
        </section>
      ) : (
        <button type="button" className={s.choose} onClick={openRoom} disabled={busy}>
          <Armchair size={22} />
          <span>
            <strong>{invalid ? "Выбрать другой стол" : "Открыть стол"}</strong>
            <small>Можно рассчитаться после еды</small>
          </span>
          <ChevronRight size={18} />
        </button>
      )}
    </div>
  );
  const payment = (
    <div className={s.actions}>
      {orderCount > 0 && (
        <div className={s.row}>
          <span>{visit ? "Новые блюда" : "Заказ"}</span>
          <strong>{rub(total)}</strong>
        </div>
      )}
      {visit && orderCount > 0 && (
        <button
          type="button"
          className={s.primary}
          disabled={disabled}
          onClick={() => void apply(command("later"))}
        >
          <ChefHat size={19} />
          На кухню · оплата в конце
        </button>
      )}
      {payable > 0 && (
        <button
          type="button"
          className={visit && orderCount ? s.secondary : s.primary}
          disabled={disabled}
          onClick={pay}
        >
          <CreditCard size={19} />
          {visit && orderCount ? "Оплатить сразу" : "К оплате"} · {rub(payable)}
        </button>
      )}
      {busy && <small role="status">Обновляем счёт…</small>}
      {payable > 0 && <small>Учебная оплата без списания денег и фискального чека.</small>}
    </div>
  );

  const dialog =
    modal === "room" ? (
      <Modal title="Столы в зале" busy={busy} onClose={close}>
        <div className={s.room}>
          {Array.from(new Set(floor?.tables.map((t) => t.roomId))).map((roomId) => {
            const tables = floor!.tables.filter((t) => t.roomId === roomId);
            return (
              <section key={roomId}>
                <h3>{tables[0].room}</h3>
                <div className={s.tables}>
                  {tables.map((t) => {
                    const seated = floor!.visits.find(
                      (v) => v.tableIds.includes(t.id)
                    );
                    return (
                      <button
                        key={t.id}
                        type="button"
                        className={s.table}
                        aria-pressed={choice?.id === t.id}
                        data-seated={!!seated}
                        disabled={busy || (!seated && (t.minutes < 15 || t.busy))}
                        onClick={() => {
                          if (seated) {
                            selectVisit(seated.id);
                            return;
                          }
                          setChoice(t);
                          setError("");
                          setGuests(Math.min(t.capacity, 2));
                          setDuration(Math.min(90, t.minutes));
                        }}
                      >
                        <b>Стол {t.label}</b>
                        <small>
                          {seated ? people(seated.guests) : t.minutes < 15 ? "Занят" : seats(t.capacity)}
                        </small>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
        {!floor ? (
          <p>Загружаем зал…</p>
        ) : !floor.tables.length ? (
          <p>Сначала добавьте столы в разделе «Зал и брони».</p>
        ) : null}
        {choice ? (
          <div className={s.seat}>
            <h3>
              {choice.room} · Стол {choice.label}
            </h3>
            <div className={s.fields}>
              <label>
                Гости
                <select value={guests} onChange={(e) => setGuests(Number(e.target.value))}>
                  {Array.from({ length: choice.capacity }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {people(i + 1)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Время за столом
                <select value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
                  {Array.from(new Set([30, 60, 90, 120, 180, choice.minutes]))
                    .filter((n) => n <= choice.minutes)
                    .map((n) => (
                      <option value={n} key={n}>
                        {n} мин
                      </option>
                    ))}
                </select>
              </label>
            </div>
            {choice.minutes < 180 && (
              <small>До следующей брони доступно {choice.minutes} мин с учётом уборки.</small>
            )}
            <button
              type="button"
              className={s.primary}
              disabled={busy}
              onClick={() =>
                void apply({ kind: "seat", roomId: choice.roomId, tableId: choice.id, guests, duration })
              }
            >
              Открыть стол {choice.label}
            </button>
          </div>
        ) : (
          <p>Выберите свободный стол или откройте текущий счёт. Столы с бронью на это время недоступны.</p>
        )}
        {alert}
      </Modal>
    ) : modal === "pay" && invoice ? (
      <Modal title={terminal ? "Учебный терминал" : "Расчёт гостей"} onClose={close} busy={busy}>
        <div className={s.invoice}>
          {terminal ? <CreditCard size={34} /> : <ShoppingBag size={30} />}
          <span>{visit ? "Стол " + visit.label + " · " + people(visit.guests) : "Без стола"}</span>
          <strong>{rub(invoice.amountKopecks / 100)}</strong>
        </div>
        <p>Демоверсия. Деньги не списываются, фискальный чек не печатается.</p>
        {terminal ? (
          <>
            <button type="button" className={s.primary} disabled={busy} onClick={() => void apply(invoice)}>
              <Check size={18} />
              Подтвердить оплату
            </button>
            <button type="button" className={s.secondary} disabled={busy} onClick={close}>
              Отменить оплату
            </button>
          </>
        ) : (
          <>
            <button type="button" className={s.primary} disabled={busy} onClick={() => setTerminal(true)}>
              <CreditCard size={18} />
              Через терминал
            </button>
            <button
              type="button"
              className={s.secondary}
              disabled={busy}
              onClick={() => void apply({ ...invoice, method: "cash" })}
            >
              <Banknote size={18} />
              Принять наличные
            </button>
          </>
        )}
      </Modal>
    ) : modal === "close" && visit ? (
      <Modal title={"Завершить визит за столом " + visit.label + "?"} busy={busy} onClose={close}>
        <p>Открытых позиций нет. После завершения начнётся уборка стола.</p>
        <button
          type="button"
          disabled={busy}
          className={s.primary}
          onClick={() => void apply({ kind: "finish", visitId: visit.id, version: visit.version })}
        >
          Закрыть стол
        </button>
        {alert}
      </Modal>
    ) : null;
  return { bar, history, payment, dialog, busy, visit };
}
