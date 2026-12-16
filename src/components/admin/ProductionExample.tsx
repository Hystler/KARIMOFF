"use client";

import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { formatNumber, formatRub } from "@/lib/format";
import styles from "./ProductionWorkspace.module.css";

const example = [
  { name: "Говяжий фарш", grams: 100, perKg: 600 },
  { name: "Лук красный", grams: 10, perKg: 130 },
  { name: "Специи", grams: 1, perKg: 1400 }
];

export function ProductionExample() {
  const [pieces, setPieces] = useState(10);
  const cost = example.reduce((sum, item) => sum + item.grams * item.perKg / 1000, 0);
  return (
    <div className={styles.example}>
      <div className={styles.row}>
        <span className={styles.tag}>Пример расчёта</span>
        <span className={styles.muted}>Цены условные</span>
      </div>
      <h3>Говяжьи котлеты по 80 г</h3>
      <div className={styles.stepper}>
        <span>Штук в партии</span>
        <button type="button" className={styles.iconButton} aria-label="Уменьшить число котлет" disabled={pieces === 1} onClick={() => setPieces(pieces - 1)}><Minus size={16}/></button>
        <strong>{pieces}</strong>
        <button type="button" className={styles.iconButton} aria-label="Увеличить число котлет" disabled={pieces === 99} onClick={() => setPieces(pieces + 1)}><Plus size={16}/></button>
      </div>
      <div className={styles.sampleCosts} aria-live="polite">
        {example.map(({ name, grams, perKg }) => <div key={name}>
          <span>{name}<small className={styles.subline}>{formatRub(perKg)} / кг</small></span>
          <span>{formatNumber(grams * pieces)} г</span>
          <strong>{formatRub(grams * pieces * perKg / 1000, 2)}</strong>
        </div>)}
        <div><b>Вся партия</b><b>{formatNumber(80 * pieces)} г</b><b>{formatRub(cost * pieces, 2)}</b></div>
      </div>
      <div className={styles.sampleResult}>
        <span>Одна котлета<small className={styles.subline}>{formatRub(cost * pieces, 2)} ÷ {pieces} шт.</small></span>
        <strong>{formatRub(cost, 2)}</strong>
      </div>
    </div>
  );
}
