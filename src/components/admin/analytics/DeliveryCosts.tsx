"use client";

import { useState } from "react";
import { formatNumber, formatRub } from "@/lib/format";
import type { Totals } from "@/lib/analytics/trade-math";
import { Numeric } from "./Numeric";
import { Amount } from "./ReportUI";
import s from "./Reports.module.css";

export function DeliveryCosts({
  data
}: {
  data: Pick<Totals, "deliveries" | "deliveryFees" | "aggregator" | "feeAggregator">;
}) {
  const [courier, setCourier] = useState(0);
  const [packaging, setPackaging] = useState(0);
  const [percent, setPercent] = useState(0);
  const volume = data.aggregator + data.feeAggregator;
  const delivery = (courier + packaging) * data.deliveries;
  return (
    <section className={s.panel}>
      <h2>Во сколько обходится доставка</h2>
      <p className={s.soft}>
        Заказов с доставкой — {formatNumber(data.deliveries)}. Введите свои тарифы для оценки. Значения
        действуют на этом экране.
      </p>
      <div className={s.fields}>
        <Numeric label="Курьер за заказ, ₽" value={courier} change={setCourier} />
        <Numeric label="Упаковка за заказ, ₽" value={packaging} change={setPackaging} />
      </div>
      <dl className={s.ledger} aria-live="polite">
        <Amount name="Гости заплатили за доставку" value={data.deliveryFees} />
        <Amount name="Курьеры и упаковка" value={-delivery} />
        {delivery > 0 && (
          <Amount total name="Разница за доставку" value={data.deliveryFees - delivery} signal />
        )}
      </dl>
      {volume > 0 && (
        <>
          <Numeric label="Комиссия агрегаторов, %" value={percent} change={setPercent} max={100} />
          <p className={s.soft} aria-live="polite">
            Отдельно по агрегаторам с известной себестоимостью на {formatRub(volume, 2)} комиссия составит{" "}
            <strong>{percent ? formatRub((volume * percent) / 100, 2) : "—"}</strong>.
          </p>
        </>
      )}
    </section>
  );
}
