import { useRef, useState, type PointerEvent } from "react";
import { Minus, MoveHorizontal, Plus, Scan } from "lucide-react";
import {
  assignedSeats, clock, fit, occupiedTables, PLAN, seats, sizeOf, statusLabel,
  type Reservation, type Room, type Table
} from "@/lib/reservations/model";
import s from "./Reservation.module.css";

export function toneFor(booking: Reservation | undefined, instant: number) {
  if (!booking) return "free";
  if (booking.finishedAt && instant >= booking.finishedAt) return "cleanup";
  if (booking.seatedAt && instant >= booking.seatedAt) return "seated";
  if (instant >= booking.end) return "cleanup";
  return booking.status === "pending" ? "pending" : "confirmed";
}
export const toneLabels = { free: "Свободно", seated: "За столом", confirmed: "Бронь", pending: "Уточнить", cleanup: "Уборка" };

function TableDrawing({ table, used, editing }: { table: Table; used: number; editing: boolean }) {
  const { w, h } = sizeOf(table);
  const width = table.rotated ? h : w;
  const height = table.rotated ? w : h;
  const round = table.shape === "round";
  const long = table.shape === "long" || table.shape === "booth";
  const booth = table.shape === "booth";
  const top = width - 40;
  const side = height - 40;
  const n = table.capacity;
  const perSide = long ? [Math.ceil(n / 2), 0, Math.floor(n / 2), 0] :
    n === 2 ? [1, 0, 1, 0] : [0, 2, 1, 3].map(i => Math.floor(n / 4) + (n % 4 > i ? 1 : 0));
  const chairs = [];
  for (let i = 0; i < n; i++) {
    let angle = i * 360 / n;
    let offset = 0;
    let distance = side / 2 + 10;
    let length = Math.min(30, 2 * Math.PI * distance / n - 4);
    if (!round) {
      let pos = i;
      let edge = 0;
      while (pos >= perSide[edge]) pos -= perSide[edge++];
      angle = edge * 90;
      const spacing = (edge % 2 ? side : top) / perSide[edge];
      offset = (pos - (perSide[edge] - 1) / 2) * spacing;
      if (edge % 2) distance = top / 2 + 10;
      length = booth ? spacing - 2 : Math.min(spacing - 5, 32);
    }
    chairs.push(
      <g key={i} transform={`rotate(${angle}) translate(${offset} ${-distance})`}>
        <rect className={i < used ? s.filledSeat : s.chair} x={-length / 2} y={-7} width={length} height={14} rx={booth ? 4 : 6} />
      </g>
    );
  }
  const count = used && !editing ? used + " / " + n : seats(n);
  return (
    <svg viewBox={`${-w / 2} ${-h / 2} ${w} ${h}`} aria-hidden="true">
      <g transform={table.rotated ? "rotate(90)" : undefined}>
        {chairs}
        <rect x={-top / 2} y={-side / 2} width={top} height={side} rx={round ? top / 2 : booth ? 10 : 15} className={s.tableTop} />
      </g>
      <text y="0" textAnchor="middle" className={s.tableName} fontSize={table.label.length > 4 ? 14 : table.label.length > 2 ? 19 : 25}
        data-short={table.label.length <= 2}
        textLength={table.label.length > 4 ? Math.min(70, table.label.length * 10) : undefined} lengthAdjust="spacingAndGlyphs">
        {table.label || "?"}
      </text>
      <text y="22" textAnchor="middle" className={s.tableCount} fontSize={16}>{count}</text>
      <text y="28" textAnchor="middle" className={s.compactCount} fontSize={n >= 10 ? 21 : 26}>{editing ? n : used + "/" + n}</text>
    </svg>
  );
}

type FloorProps = {
  room: Room; bookings: Reservation[]; instant: number; now: number; zone: string;
  onTable: (t: Table, booking?: Reservation) => void;
  selected?: number;
  onMove?: (t: Table) => void;
};
type Drag = { id: number; dx: number; dy: number; scale: number; x: number; y: number };

export function FloorPlan({ room, bookings, instant, now, zone, onTable, selected, onMove }: FloorProps) {
  const initialZoom = onMove ? 1 : "fit";
  const [zoom, setZoom] = useState<number | "fit">(initialZoom);
  const fitAll = zoom === "fit";
  const [preview, setPreview] = useState<Table>();
  const drag = useRef<Drag | null>(null);
  const board = useRef<HTMLDivElement>(null);
  const busy = occupiedTables(bookings, instant, instant + 1, now);
  function start(e: PointerEvent<HTMLButtonElement>, t: Table) {
    if (!onMove || e.button !== 0 || !e.isPrimary || !board.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const scale = PLAN.width / board.current.getBoundingClientRect().width;
    drag.current = { id: t.id, dx: e.clientX, dy: e.clientY, scale, x: t.x, y: t.y };
    onTable(t);
  }
  function move(e: PointerEvent<HTMLButtonElement>, t: Table) {
    const d = drag.current;
    if (!d || d.id !== t.id || !e.isPrimary) return;
    const x = Math.round((d.x + (e.clientX - d.dx) * d.scale) / 10) * 10;
    const y = Math.round((d.y + (e.clientY - d.dy) * d.scale) / 10) * 10;
    setPreview(fit({ ...t, x, y }));
  }
  function stop(commit: boolean) {
    if (commit && preview) onMove?.(preview);
    drag.current = null;
    setPreview(undefined);
  }
  return (
    <div className={s.floor} data-edit={!!onMove}>
      <div className={s.panHint}>
        <span>{fitAll ? (onMove ? "Весь зал" : "Занято / всего мест") : <><MoveHorizontal />Листайте схему вбок</>}</span>
        <button type="button" onClick={() => setZoom(fitAll ? 1 : "fit")}>
          {fitAll ? "Крупнее" : "Весь зал"}
        </button>
      </div>
      <div className={s.floorScroll} role="region" aria-label="Схема столов" tabIndex={0}>
        <div className={s.plan} ref={board} style={{ width: fitAll ? "100%" : "max(" + zoom * 100 + "%, " + zoom * 640 + "px)" }}>
          {room.tables.map(item => {
            const t = item.id === preview?.id ? preview : item;
            const { w, h } = sizeOf(t);
            const b = busy.get(t.id);
            const tone = toneFor(b, instant);
            const used = b && tone !== "cleanup" ? assignedSeats(b, t, room.tables) : 0;
            const title = "Стол " + t.label + ", " + seats(t.capacity) + (onMove ? "" :
              b ? ", " + (tone === "cleanup" ? "Уборка" : statusLabel[b.status] + ", " + b.guestName + ", занято " + used) +
                " до " + clock(tone === "cleanup" ? b.occupiedUntil! : b.end, zone) : ", свободно");
            return (
              <button key={item.id} type="button" className={s.table} data-tone={tone} aria-label={title} title={title}
                aria-pressed={onMove ? selected === t.id : undefined}
                style={{ left: (t.x - w / 2) / PLAN.width * 100 + "%", top: (t.y - h / 2) / PLAN.height * 100 + "%",
                  width: w / PLAN.width * 100 + "%", height: h / PLAN.height * 100 + "%" }}
                onClick={() => onTable(item, b)}
                onPointerDown={e => start(e, t)} onPointerMove={e => move(e, t)}
                onPointerUp={() => stop(true)} onPointerCancel={() => stop(false)}
                onKeyDown={e => {
                  if (!onMove || !["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(e.key)) return;
                  e.preventDefault();
                  const step = e.shiftKey ? 30 : 10;
                  const x = t.x + (e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0);
                  const y = t.y + (e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0);
                  onTable(t);
                  onMove(fit({ ...t, x, y }));
                }}>
                <TableDrawing table={t} used={used} editing={!!onMove} />
              </button>
            );
          })}
        </div>
      </div>
      <div className={s.floorBottom}>
        {onMove ? <p>Перетащите стол или двигайте его стрелками.</p> :
          <div className={s.legend}>
            {(Object.keys(toneLabels) as (keyof typeof toneLabels)[]).map(tone =>
              <span key={tone} data-tone={tone}><i />{toneLabels[tone]}</span>)}
          </div>}
        <div className={s.zoom}>
          <button type="button" onClick={() => setZoom(fitAll ? 1 : zoom - .25)} disabled={fitAll || zoom <= 1} aria-label="Уменьшить"><Minus /></button>
          <button type="button" onClick={() => setZoom(initialZoom)} disabled={zoom === initialZoom} aria-label="Исходный масштаб"><Scan /></button>
          <button type="button" onClick={() => setZoom(fitAll ? 1.25 : zoom + .25)} disabled={zoom === 2} aria-label="Увеличить"><Plus /></button>
        </div>
      </div>
    </div>
  );
}
