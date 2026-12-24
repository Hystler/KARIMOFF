import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { loadTypeScript } from "./helpers/load-typescript.mjs";

const { loyaltyAccrualText } = loadTypeScript("src/lib/loyalty-labels.ts");
const schema = loadTypeScript("src/lib/vacancy-schema.ts", { zod: { z } });

test("loyalty wording distinguishes disabled accrual from unavailable settings and localizes fractional rates", () => {
  assert.match(loyaltyAccrualText({ loyalty_enabled: true, loyalty_percent: 7.5 }), /7,5%.*включая доставку/);
  for (const settings of [{ loyalty_enabled: false, loyalty_percent: 10 }, { loyalty_enabled: true, loyalty_percent: 0 }]) {
    assert.match(loyaltyAccrualText(settings), /отключено/);
    assert.doesNotMatch(loyaltyAccrualText(settings), /%/);
  }
  assert.match(loyaltyAccrualText(null), /недоступны/);
});

test("vacancies allow either pay limit alone and reject an inverted range before the database write", async () => {
  const fields = { title: "Повар", slug: "cook-2026", salary_unit: "month", sort_order: 100 };
  for (const [from, to, expected] of [["", "60000", [undefined, 60000]], ["90000", "", [90000, undefined]],
    ["70000", "70000", [70000, 70000]], ["", "", [undefined, undefined]]]) {
    const result = schema.vacancyFormSchema.parse({ ...fields, salary_from: from, salary_to: to });
    assert.deepEqual([result.salary_from, result.salary_to], expected);
  }

  const writes = [];
  const database = {
    from(table) {
      assert.equal(table, "vacancies");
      return {
        insert: async row => { writes.push(row); return { error: { code: "23505" } }; },
        select: () => ({ in: async () => ({ data: [{ slug: "cook-2026-2" }] }) })
      };
    }
  };
  const { createVacancyAction } = loadTypeScript("src/app/admin/vacancies/actions.ts", {
    "next/cache": { revalidatePath: assert.fail },
    "next/navigation": { redirect: assert.fail },
    "@/lib/admin-auth": { isAdminAuthenticated: async () => true },
    "@/lib/database/server": { createDatabaseServerClient: () => database },
    "@/lib/vacancy-schema": schema
  });
  const form = new FormData();
  for (const [key, value] of Object.entries({ ...fields, department: "", employment_type: "", location: "",
    schedule: "", description: "Готовить обеды", requirements: "", responsibilities: "", benefits: "",
    salary_from: "90000", salary_to: "60000" })) form.set(key, String(value));

  const inversion = await createVacancyAction(null, form);
  assert.equal(inversion.field, "salary_to");
  assert.equal(writes.length, 0);
  form.set("salary_to", "99000");
  const duplicate = await createVacancyAction(inversion, form);
  assert.equal(writes.length, 1);
  assert.equal(duplicate.field, "slug");
  assert.equal(duplicate.suggestedSlug, "cook-2026-3");
  assert.equal(writes[0].is_active, false);
  assert.equal(writes[0].description, "Готовить обеды");
});
