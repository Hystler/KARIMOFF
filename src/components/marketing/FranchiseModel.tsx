"use client";

import { ArrowRight, RotateCcw } from "lucide-react";
import { useState } from "react";
import { formatNumber, formatRub } from "@/lib/format";
import {
  calculateFranchiseModel,
  formatFranchiseLeadComment,
  franchiseFormats,
  franchiseInputLimits,
  normalizeFranchiseInput,
  type FranchiseFormat,
  type FranchiseModelDraft,
  type FranchiseModelField
} from "@/lib/franchise-model";
import styles from "./FranchiseModel.module.css";

const formatOrder: FranchiseFormat[] = ["island", "corner", "bistro"];
const compactNumber = new Intl.NumberFormat("ru-RU", {
  notation: "compact",
  maximumFractionDigits: 1
});

type ModelField = {
  field: FranchiseModelField;
  label: string;
  unit?: string;
  spokenUnit?: string;
};

const salesFields: ModelField[] = [
  { field: "averageCheck", label: "Средний чек", unit: "₽", spokenUnit: "рублей" },
  { field: "dailyChecks", label: "Чеков в день" },
  { field: "workingDays", label: "Рабочих дней в месяц" }
];

const expenseFields: ModelField[] = [
  { field: "variableCostPercent", label: "Переменные расходы", unit: "%", spokenUnit: "от выручки, процентов" },
  { field: "rent", label: "Аренда", unit: "₽", spokenUnit: "рублей" },
  { field: "payroll", label: "Фонд оплаты труда", unit: "₽", spokenUnit: "рублей" },
  { field: "otherExpenses", label: "Прочие расходы", unit: "₽", spokenUnit: "рублей" }
];

function ModelNumberField({
  config,
  value,
  onChange
}: {
  config: ModelField;
  value: number | "";
  onChange: (value: number | "") => void;
}) {
  return (
    <label className={styles.field}>
      <span>{config.label}</span>
      <span className={styles.fieldControl}>
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={franchiseInputLimits[config.field]}
          step={1}
          value={value}
          placeholder="0"
          aria-label={config.spokenUnit ? `${config.label}, ${config.spokenUnit}` : config.label}
          onChange={(event) => {
            const input = event.currentTarget;
            onChange(input.value === "" ? "" : normalizeFranchiseInput(config.field, input.valueAsNumber));
          }}
          onBlur={() => {
            if (value === "") onChange(0);
          }}
        />
        {config.unit && <span className={styles.fieldUnit} aria-hidden="true">{config.unit}</span>}
      </span>
    </label>
  );
}

export function FranchiseModel() {
  const [format, setFormat] = useState<FranchiseFormat>("corner");
  const [drafts, setDrafts] = useState<Partial<Record<FranchiseFormat, FranchiseModelDraft>>>({});
  const draft = drafts[format] ?? franchiseFormats[format].inputs;
  const model = calculateFranchiseModel(draft);
  const comparisonScale = Math.max(model.revenue, model.totalExpenses, 1);

  function updateField(field: FranchiseModelField, value: number | "") {
    setDrafts((current) => ({
      ...current,
      [format]: { ...(current[format] ?? franchiseFormats[format].inputs), [field]: value }
    }));
  }

  function prefillLead() {
    window.dispatchEvent(new CustomEvent("karimoff-lead-prefill", {
      detail: {
        interest: "franchise",
        comment: formatFranchiseLeadComment(format, model)
      }
    }));
  }

  return (
    <section id="model" className={`container-page ${styles.section}`}>
      <div className={styles.intro}>
        <h2>Финансовая модель</h2>
        <p>
          Подберём формат под вашу локацию и рассчитаем экономику будущей точки.
          А пока сравните три условных сценария и попробуйте свои цифры.
        </p>
      </div>

      <div className={styles.panel}>
        <div className={styles.parameters}>
          <fieldset className={styles.formatFieldset}>
            <legend>Формат точки</legend>
            <p className={styles.comparisonCaption}>Результат за месяц до налогов</p>
            <div className={styles.formatOptions}>
              {formatOrder.map((option) => {
                const result = option === format
                  ? model
                  : calculateFranchiseModel(drafts[option] ?? franchiseFormats[option].inputs);
                const value = result.operatingResult;
                return (
                  <label className={styles.formatOption} key={option}>
                    <input
                      type="radio"
                      name="franchise-format"
                      value={option}
                      checked={format === option}
                      onChange={() => setFormat(option)}
                    />
                    <span className={styles.formatOptionContent}>
                      <strong>{franchiseFormats[option].label}</strong>
                      <span data-loss={value < 0}>
                        {Math.abs(value) < 1000 ? formatRub(value, 2) : `${compactNumber.format(value)} ₽`}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <fieldset className={styles.fieldset}>
            <legend>Продажи</legend>
            <div className={styles.salesFields}>
              {salesFields.map((config) => (
                <ModelNumberField
                  key={config.field}
                  config={config}
                  value={draft[config.field]}
                  onChange={(value) => updateField(config.field, value)}
                />
              ))}
            </div>
          </fieldset>

          <fieldset className={styles.fieldset}>
            <legend>Расходы в месяц</legend>
            <div className={styles.expenseFields}>
              {expenseFields.map((config) => (
                <ModelNumberField
                  key={config.field}
                  config={config}
                  value={draft[config.field]}
                  onChange={(value) => updateField(config.field, value)}
                />
              ))}
            </div>
            <p className={styles.help}>
              В переменных расходах учитываем сырьё, упаковку и эквайринг.
              Прочие расходы включают коммунальные услуги, уборку и маркетинг.
            </p>
          </fieldset>

          <button
            type="button"
            className={styles.reset}
            onClick={() => setDrafts((current) => ({ ...current, [format]: undefined }))}
            disabled={!drafts[format]}
          >
            <RotateCcw size={16} aria-hidden="true" />
            Вернуть значения примера
          </button>
        </div>

        <div className={styles.results}>
          <div className={styles.resultHeadline}>
            <h3>Результат за месяц</h3>
            <p className={styles.resultNumber} data-loss={model.operatingResult < 0} aria-live="polite">
              {model.operatingResult > 0 && "+"}{formatRub(model.operatingResult, 2)}
            </p>
            <p className={styles.resultNote}>
              {model.operatingResult < 0
                ? "Убыток до налогов при этих параметрах"
                : model.operatingResult === 0
                  ? "Выручка покрывает расходы до налогов"
                  : "Операционный результат до налогов"}
            </p>
          </div>

          <div className={styles.moneyComparison}>
            <div className={styles.moneyMetric}>
              <p><span>Выручка</span><strong>{formatRub(model.revenue, 2)}</strong></p>
              <div className={styles.track} aria-hidden="true">
                <span className={styles.revenueBar} style={{ width: `${model.revenue / comparisonScale * 100}%` }} />
              </div>
            </div>
            <div className={styles.moneyMetric}>
              <p><span>Все расходы</span><strong>{formatRub(model.totalExpenses, 2)}</strong></p>
              <div className={styles.track} aria-hidden="true">
                <span className={styles.expenseBar} style={{ width: `${model.totalExpenses / comparisonScale * 100}%` }} />
              </div>
            </div>
            <dl className={styles.expenses}>
              <div><dt>Переменные</dt><dd>{formatRub(model.variableCosts, 2)}</dd></div>
              <div><dt>Постоянные</dt><dd>{formatRub(model.fixedCosts, 2)}</dd></div>
            </dl>
          </div>

          <div className={styles.breakEven}>
            <h3>Точка безубыточности</h3>
            {model.breakEvenRevenue === null ? (
              <>
                <p className={styles.breakEvenNumber}>Недостижима</p>
                <p>При доле переменных расходов 100% выручки не остаётся средств на покрытие постоянных расходов.</p>
              </>
            ) : (
              <>
                <p className={styles.breakEvenNumber}>{formatRub(model.breakEvenRevenue)} <span>/ мес.</span></p>
                {model.breakEvenChecksPerDay === null ? (
                  <p>Для расчёта чеков в день укажите ненулевой средний чек и рабочие дни.</p>
                ) : (
                  <p>Минимальное число чеков в день — <strong>{formatNumber(model.breakEvenChecksPerDay)}</strong>.</p>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      <div className={styles.footer}>
        <p className={styles.disclaimer}>
          Все цифры условные. Расчёт упрощён до одного месяца, исключает налоги,
          стартовые вложения, выплаты по кредитам и платежи по договору франшизы.
          Итог зависит от реальных условий работы точки.
        </p>
        <a href="#lead" className={`public-button-primary ${styles.cta}`} onClick={prefillLead}>
          Рассчитать под себя
          <ArrowRight size={19} aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}
