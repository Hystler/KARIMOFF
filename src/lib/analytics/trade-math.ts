import type { ChannelLedger } from "./trade";
import { calculateManagementResult, type ManagementExpenseInputs } from "../management-result";
import { foodCostCoveragePercent } from "./metrics";
import { demandMultiplier, type DemandAssumptions } from "./demand-history";

export function summarizeTrade(channels: ChannelLedger[]) {
  const sum = (field: Exclude<keyof ChannelLedger, "channel">) => channels.reduce((v, c) => v + c[field], 0);
  const channel = (name: ChannelLedger["channel"]) => channels.find((c) => c.channel === name);
  return {
    sales: sum("sales"),
    revenue: sum("revenue"),
    refunds: sum("refunds"),
    returned: sum("returned"),
    discounts: sum("discounts"),
    discountKnown: sum("discountKnown"),
    discounted: sum("discounted"),
    itemRevenue: sum("itemRevenue"),
    covered: sum("covered"),
    cost: sum("cost"),
    missing: sum("missing"),
    gross: sum("covered") - sum("cost"),
    coverage: foodCostCoveragePercent(sum("costed"), sum("turnover")),
    estimated: sum("estimated"),
    turnover: sum("turnover"),
    costed: sum("costed"),
    deliveries: sum("deliveries"),
    deliveryFees: sum("deliveryFees"),
    pos: channel("pos_evotor")?.covered ?? 0,
    web: channel("web")?.covered ?? 0,
    feePos: channel("pos_evotor")?.deliveryFees ?? 0,
    feeWeb: channel("web")?.deliveryFees ?? 0,
    feeAggregator: channel("aggregator")?.deliveryFees ?? 0,
    aggregator: channel("aggregator")?.covered ?? 0
  };
}

export type Totals = ReturnType<typeof summarizeTrade>;
export type Costs = ManagementExpenseInputs & {
  courier: number;
  packaging: number;
  aggregatorPercent: number;
};
export function reportCosts(base: ManagementExpenseInputs | null): Costs {
  return {
    rent: 0,
    payroll: 0,
    utilities: 0,
    marketing: 0,
    other: 0,
    capex: 0,
    acquiringPosPercent: 0,
    acquiringWebPercent: 0,
    taxPercent: 0,
    royaltyPercent: 0,
    miscPercent: 0,
    ...base,
    courier: 0,
    packaging: 0,
    aggregatorPercent: 0
  };
}

// Service income is separately reconciled. Avoid counting paid delivery twice in covered item sales.
export function incomeStatement(t: Totals, c: Costs) {
  const result = calculateManagementResult(
    {
      coveredRevenue: t.covered + t.deliveryFees,
      grossProfit: t.gross + t.deliveryFees,
      posCoveredRevenue: t.pos + t.feePos,
      webCoveredRevenue: t.web + t.feeWeb
    },
    c
  );
  const commissions = ((t.aggregator + t.feeAggregator) * c.aggregatorPercent) / 100;
  const courier = t.deliveries * c.courier;
  const packaging = t.deliveries * c.packaging;
  const contribution = t.gross + t.deliveryFees - result.commissions - commissions - courier - packaging;
  const operating = contribution - result.fixedOpex;
  return {
    ...result,
    commissions: result.commissions + commissions,
    aggregatorFee: commissions,
    packaging,
    courier,
    contribution,
    operating,
    net: operating - c.capex,
    breakEven:
      contribution > 0 && t.covered > 0
        ? ((t.covered + t.deliveryFees) * result.fixedOpex) / contribution
        : null
  };
}

export type BusinessChange = DemandAssumptions & {
  traffic: number;
  price: number;
  promotion: number;
  raw: number;
  salary: number;
  second: boolean;
  ramp: number;
  secondFixed: number;
  opening: number;
  additionalOpex?: number;
  additionalCapex?: number;
};
export const baseChange: BusinessChange = {
  traffic: 0,
  price: 0,
  promotion: 0,
  raw: 0,
  seasonality: 0,
  trend: 0,
  salary: 0,
  second: false,
  ramp: 60,
  secondFixed: 0,
  opening: 0,
  additionalOpex: 0,
  additionalCapex: 0
};
export function simulateBusiness(t: Totals, c: Costs, p: BusinessChange, days: number) {
  const baseline = incomeStatement(t, c);
  const monthly = Math.max(1, days) / 30.4375;
  const seasonalFactor = demandMultiplier(p);
  const volume = (1 + p.traffic / 100 + (p.second ? p.ramp / 100 : 0)) * seasonalFactor;
  const price = (1 + p.price / 100) * (1 - p.promotion / 100);
  const salesFactor = volume * price;
  const known = t.covered * salesFactor + t.deliveryFees * volume;
  const cost = t.cost * volume * (1 + p.raw / 100);
  const chargesOnFees =
    (t.deliveryFees * (c.taxPercent + c.royaltyPercent + c.miscPercent) +
      t.feePos * c.acquiringPosPercent +
      t.feeWeb * c.acquiringWebPercent +
      t.feeAggregator * c.aggregatorPercent) /
    100;
  const margins =
    (t.covered - baseline.commissions + chargesOnFees) * price +
    t.deliveryFees -
    chargesOnFees -
    t.cost * (1 + p.raw / 100) -
    baseline.courier -
    baseline.packaging;
  const additionalFixed = (p.salary + (p.second ? p.secondFixed : 0)) * monthly + (p.additionalOpex ?? 0);
  const capex = c.capex + (p.additionalCapex ?? 0) + (p.second ? p.opening : 0);
  const operating = margins * volume - baseline.fixedOpex - additionalFixed;
  const perOrder = t.sales > 0 ? margins / t.sales : 0;
  return {
    baseline,
    known,
    cost,
    gross: known - cost,
    contribution: margins * volume,
    fixedOpex: baseline.fixedOpex + additionalFixed,
    capex,
    demandFactor: volume,
    operating,
    orders: Math.round(t.sales * volume),
    change: operating - baseline.operating,
    requiredOrders: perOrder > 0 ? Math.ceil((baseline.fixedOpex + additionalFixed) / perOrder) : null,
    toMaintain:
      perOrder > 0
        ? Math.max(0, Math.ceil((baseline.contribution + additionalFixed) / perOrder - 1e-8))
        : null,
    cash: operating - capex,
    staffOrders: perOrder > 0 ? Math.ceil((p.salary * monthly) / perOrder) : null,
    perOrder,
    secondContribution: p.second ? (margins * p.ramp * seasonalFactor) / 100 - p.secondFixed * monthly : null
  };
}
