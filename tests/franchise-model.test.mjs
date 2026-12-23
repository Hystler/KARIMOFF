import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const {
  franchiseFormats,
  calculateFranchiseModel,
  formatFranchiseLeadComment,
  normalizeFranchiseInput
} = loadTypeScript("src/lib/franchise-model.ts");

const breakEvenInputs = {
  averageCheck: 100,
  dailyChecks: 10,
  workingDays: 10,
  variableCostPercent: 50,
  rent: 2000,
  payroll: 2000,
  otherExpenses: 1000
};

test("the three illustrative formats account for variable costs and all fixed expenses", () => {
  const expected = {
    island: [997500, 359100, 440000, 799100, 198400, 687500, 66],
    corner: [1552500, 558900, 655000, 1213900, 338600, 1023438, 76],
    bistro: [2520000, 907200, 1070000, 1977200, 542800, 1671875, 93]
  };

  for (const [format, example] of Object.entries(franchiseFormats)) {
    const model = calculateFranchiseModel(example.inputs);
    assert.deepEqual([
      model.revenue,
      model.variableCosts,
      model.fixedCosts,
      model.totalExpenses,
      model.operatingResult,
      model.breakEvenRevenue,
      model.breakEvenChecksPerDay
    ], expected[format]);
  }
});

test("the threshold covers costs and lower sales can produce a loss", () => {
  const zero = calculateFranchiseModel(breakEvenInputs);
  assert.equal(zero.operatingResult, 0);
  assert.equal(zero.breakEvenRevenue, 10000);
  assert.equal(zero.breakEvenChecksPerDay, 10);

  const loss = calculateFranchiseModel({ ...breakEvenInputs, dailyChecks: 9 });
  assert.equal(loss.revenue, 9000);
  assert.equal(loss.operatingResult, -500);
  assert.equal(loss.breakEvenChecksPerDay, 10);
});

test("zero sales leave all fixed expenses and impossible daily targets stay null", () => {
  for (const change of [{ dailyChecks: 0 }, { averageCheck: 0 }, { workingDays: 0 }]) {
    const model = calculateFranchiseModel({ ...breakEvenInputs, ...change });
    assert.equal(model.revenue, 0);
    assert.equal(model.totalExpenses, 5000);
    assert.equal(model.operatingResult, -5000);
    assert.equal(model.breakEvenRevenue, 10000);
    assert.equal(model.breakEvenChecksPerDay, change.dailyChecks === 0 ? 10 : null);
  }
});

test("a 100% variable expense ratio is unviable with fixed costs, and a costless zero-sales example breaks even", () => {
  const noContribution = calculateFranchiseModel({ ...breakEvenInputs, variableCostPercent: 100 });
  assert.equal(noContribution.operatingResult, -5000);
  assert.equal(noContribution.breakEvenRevenue, null);
  assert.equal(noContribution.breakEvenChecksPerDay, null);

  const noCosts = calculateFranchiseModel({
    ...breakEvenInputs,
    dailyChecks: 0,
    variableCostPercent: 100,
    rent: 0,
    payroll: 0,
    otherExpenses: 0
  });
  assert.equal(noCosts.operatingResult, 0);
  assert.equal(noCosts.breakEvenRevenue, 0);
  assert.equal(noCosts.breakEvenChecksPerDay, 0);
});

test("cleared and out-of-range numeric inputs cannot produce negative costs or invalid calculations", () => {
  const model = calculateFranchiseModel({
    ...breakEvenInputs,
    averageCheck: "",
    workingDays: 34,
    variableCostPercent: 105,
    rent: -5000,
    payroll: Infinity,
    otherExpenses: NaN
  });
  assert.equal(model.inputs.averageCheck, 0);
  assert.equal(model.inputs.workingDays, 31);
  assert.equal(model.inputs.variableCostPercent, 100);
  assert.equal(model.totalExpenses, 0);
  assert.equal(model.operatingResult, 0);
  assert.equal(normalizeFranchiseInput("dailyChecks", 12.3), 12);
});

test("the lead comment includes the selected format, all active inputs and the illustrative result", () => {
  const model = calculateFranchiseModel({
    averageCheck: 615,
    dailyChecks: 130,
    workingDays: 28,
    variableCostPercent: 40,
    rent: 261000,
    payroll: 515000,
    otherExpenses: 109000
  });
  const comment = formatFranchiseLeadComment("bistro", model).replace(/\s/g, " ");

  for (const value of [
    "«Бистро»", "615 ₽", "Чеков в день — 130", "28", "40%",
    "261 000 ₽", "515 000 ₽", "109 000 ₽",
    "Выручка — 2 238 600 ₽", "Расходы — 1 780 440 ₽", "Операционный результат до налогов", "Точка безубыточности"
  ]) {
    assert.ok(comment.includes(value), value);
  }
  assert.ok(comment.length < 1000);
});
