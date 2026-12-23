import { formatNumber, formatRub } from "./format";

export type FranchiseModelInputs = {
  averageCheck: number;
  dailyChecks: number;
  workingDays: number;
  variableCostPercent: number;
  rent: number;
  payroll: number;
  otherExpenses: number;
};

export type FranchiseModelDraft = {
  [Field in keyof FranchiseModelInputs]: number | "";
};

export const franchiseFormats = {
  island: {
    label: "Островок",
    inputs: {
      averageCheck: 350,
      dailyChecks: 95,
      workingDays: 30,
      variableCostPercent: 36,
      rent: 90000,
      payroll: 250000,
      otherExpenses: 100000
    }
  },
  corner: {
    label: "Корнер",
    inputs: {
      averageCheck: 450,
      dailyChecks: 115,
      workingDays: 30,
      variableCostPercent: 36,
      rent: 160000,
      payroll: 350000,
      otherExpenses: 145000
    }
  },
  bistro: {
    label: "Бистро",
    inputs: {
      averageCheck: 600,
      dailyChecks: 140,
      workingDays: 30,
      variableCostPercent: 36,
      rent: 270000,
      payroll: 600000,
      otherExpenses: 200000
    }
  }
} satisfies Record<string, { label: string; inputs: FranchiseModelInputs }>;

export type FranchiseFormat = keyof typeof franchiseFormats;
export type FranchiseModelField = keyof FranchiseModelInputs;

export const franchiseInputLimits: Record<FranchiseModelField, number> = {
  averageCheck: 100000,
  dailyChecks: 10000,
  workingDays: 31,
  variableCostPercent: 100,
  rent: 100000000,
  payroll: 100000000,
  otherExpenses: 100000000
};

export function normalizeFranchiseInput(field: FranchiseModelField, value: number | "") {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) return 0;
  return Math.min(franchiseInputLimits[field], Math.max(0, Math.round(numericValue)));
}

export function calculateFranchiseModel(draft: FranchiseModelDraft) {
  const inputs: FranchiseModelInputs = {
    averageCheck: normalizeFranchiseInput("averageCheck", draft.averageCheck),
    dailyChecks: normalizeFranchiseInput("dailyChecks", draft.dailyChecks),
    workingDays: normalizeFranchiseInput("workingDays", draft.workingDays),
    variableCostPercent: normalizeFranchiseInput("variableCostPercent", draft.variableCostPercent),
    rent: normalizeFranchiseInput("rent", draft.rent),
    payroll: normalizeFranchiseInput("payroll", draft.payroll),
    otherExpenses: normalizeFranchiseInput("otherExpenses", draft.otherExpenses)
  };

  const { averageCheck, dailyChecks, workingDays, variableCostPercent, rent, payroll, otherExpenses } = inputs;
  const revenue = averageCheck * dailyChecks * workingDays;
  const variableCosts = revenue * variableCostPercent / 100;
  const fixedCosts = rent + payroll + otherExpenses;
  const totalExpenses = variableCosts + fixedCosts;
  const operatingResult = revenue - totalExpenses;
  const contributionPercent = 100 - variableCostPercent;

  // Round the minimum required revenue and number of checks up so they cover costs.
  const breakEvenRevenue = fixedCosts === 0
    ? 0
    : contributionPercent > 0
      ? Math.ceil(fixedCosts * 100 / contributionPercent)
      : null;
  const breakEvenChecksPerDay = fixedCosts === 0
    ? 0
    : contributionPercent > 0 && averageCheck > 0 && workingDays > 0
      ? Math.ceil(fixedCosts * 100 / (averageCheck * workingDays * contributionPercent))
      : null;

  return {
    inputs,
    revenue,
    variableCosts,
    fixedCosts,
    totalExpenses,
    operatingResult,
    breakEvenRevenue,
    breakEvenChecksPerDay
  };
}

export type FranchiseModelResult = ReturnType<typeof calculateFranchiseModel>;

export function formatFranchiseLeadComment(format: FranchiseFormat, result: FranchiseModelResult) {
  const { inputs } = result;
  return [
    `Хочу получить индивидуальный расчёт для формата «${franchiseFormats[format].label}».`,
    "",
    "Параметры на месяц",
    `Средний чек — ${formatRub(inputs.averageCheck)}`,
    `Чеков в день — ${formatNumber(inputs.dailyChecks)}`,
    `Рабочих дней — ${inputs.workingDays}`,
    `Переменные расходы — ${inputs.variableCostPercent}% выручки`,
    `Аренда — ${formatRub(inputs.rent)}`,
    `Фонд оплаты труда — ${formatRub(inputs.payroll)}`,
    `Прочие постоянные расходы — ${formatRub(inputs.otherExpenses)}`,
    "",
    "Предварительный расчёт за месяц",
    `Выручка — ${formatRub(result.revenue, 2)}`,
    `Расходы — ${formatRub(result.totalExpenses, 2)}`,
    `Операционный результат до налогов — ${formatRub(result.operatingResult, 2)}`,
    result.breakEvenRevenue === null
      ? "При таких расходах точка не выходит на безубыточность."
      : `Точка безубыточности — ${formatRub(result.breakEvenRevenue)}${result.breakEvenChecksPerDay === null ? "" : ` (минимум чеков в день — ${formatNumber(result.breakEvenChecksPerDay)})`}`
  ].join("\n");
}
