import { useMemo, useState } from "react";
import { Archive, Plus, RotateCw, Trash2 } from "lucide-react";
import { addTable, fit, seats, shapeLabel, shapes, type Room, type Shape, type Table } from "@/lib/reservations/model";
import { layoutError } from "@/lib/reservations/validation";
import { Counter, Dialog, type DialogProps } from "./Controls";
import { FloorPlan } from "./FloorPlan";
import s from "./Reservation.module.css";

export function RoomEditor({ initial, zone, busy, error, clearError, close, submit }: DialogProps & { initial: Room; zone: string }) {
  const [room, setRoom] = useState(initial);
  const [selected, select] = useState(initial.tables[0]?.id);
  const [archive, setArchive] = useState(false);
  const [problem, setProblem] = useState("");
  const table = room.tables.find(t => t.id === selected);
  const next = useMemo(() => addTable(room.tables), [room.tables]);
  function patch(change: Partial<Room>) {
    setProblem("");
    if (error) clearError();
    setRoom(r => ({ ...r, ...change }));
  }
  function replace(updated: Table) {
    patch({ tables: room.tables.map(t => t.id === updated.id ? fit(updated) : t) });
  }
  function save() {
    const issue = layoutError(room);
    if (issue) return setProblem(issue);
    submit({ kind: "layout", room }, room.id ? "Схема зала сохранена" : "Зал создан");
  }
  if (archive) return (
    <Dialog title="Убрать зал в архив?" close={() => setArchive(false)} error={error} busy={busy} size="small"
      footer={<>
        <button type="button" className={s.secondary} onClick={() => setArchive(false)} disabled={busy}>Назад</button>
        <button type="button" className={s.danger} disabled={busy} onClick={() => submit({ kind: "archive", id: room.id, version: room.version }, "Зал в архиве")}>В архив</button>
      </>}>
      <p>Зал «{initial.name}» исчезнет из выбора. История визитов останется в базе. Зал с действующими бронями убрать нельзя.</p>
    </Dialog>
  );
  return (
    <Dialog title={room.id ? "Редактор зала" : "Новый зал"} size="wide" busy={busy} close={close} error={problem || error} onSubmit={save}
      footer={<>
        {room.id && <button type="button" className={s.linkDanger} disabled={busy} onClick={() => setArchive(true)}><Archive />В архив</button>}
        <span className={s.spacer} />
        <button type="button" className={s.secondary} disabled={busy} onClick={close}>Отмена</button>
        <button className={s.primary} type="submit" disabled={busy}>{busy ? "Сохраняем…" : "Сохранить зал"}</button>
      </>}>
      <div className={s.roomFields}>
        <label className={s.field}>Название зала<input data-initial-focus required maxLength={48} value={room.name} onChange={e => patch({ name: e.target.value })} /></label>
        <label className={s.field}>Уборка, мин<input type="number" min={0} max={120} required value={room.cleanup} onChange={e => patch({ cleanup: Number(e.target.value) })} /></label>
        <button type="button" className={s.secondary} disabled={!next || room.tables.length >= 48} onClick={() => {
          if (next) { patch({ tables: next.tables }); select(next.added.id); }
        }}><Plus />{next?.compact ? "Уплотнить и добавить" : "Добавить стол"}</button>
      </div>
      <div className={s.editor}>
        <FloorPlan room={room} bookings={[]} instant={0} now={0} zone={zone} selected={selected}
          onTable={t => select(t.id)} onMove={replace} />
        <div className={s.properties}>
          {table ? <>
            <h3>Стол {table.label}</h3>
            <label className={s.field}>Номер или название
              <input required maxLength={8} value={table.label} onChange={e => replace({ ...table, label: e.target.value })} />
            </label>
            <label className={s.field}>Форма
              <select value={table.shape} onChange={e => replace({ ...table, shape: e.target.value as Shape })}>
                {shapes.map(sh => <option key={sh} value={sh}>{shapeLabel[sh]}</option>)}
              </select>
            </label>
            <div className={s.field}>Мест за столом<Counter label="Мест за столом" max={24} value={table.capacity} set={capacity => replace({ ...table, capacity })} /></div>
            <button type="button" className={s.secondary} onClick={() => replace({ ...table, rotated: !table.rotated })}><RotateCw />Повернуть</button>
            <button type="button" className={s.linkDanger} onClick={() => {
              const tables = room.tables.filter(t => t.id !== selected);
              patch({ tables }); select(tables[0]?.id);
            }}><Trash2 />Убрать стол</button>
          </> : <p>Добавьте стол для настройки.</p>}
          <p className={s.muted}>Всего в зале {seats(room.tables.reduce((sum, t) => sum + t.capacity, 0))}.</p>
          {next?.compact && <p className={s.muted}>Новый стол поместится, если выровнять столы рядами.</p>}
          {!next && <p>Сдвиньте столы, чтобы освободить место.</p>}
        </div>
      </div>
    </Dialog>
  );
}
