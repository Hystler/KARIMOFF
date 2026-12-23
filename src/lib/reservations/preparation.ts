import { planningQuantity } from "../analytics/planning-math";
import type { Line, Reservation } from "./model";
import { dayBounds } from "./model";

export type Material = {
  productId: string; ingredientId: string; name: string; amount: number; recipeUnit: string; unit: string;
  waste: number; available: number | null; pack: number | null; active: boolean;
  batchQuantity: number | null; batchUnit: string | null; batchMinutes: number | null;
};
export type Need = {
  name: string; quantity: number; unit: string; available: number | null; shortage: number | null;
  packs: number | null; batches: number | null; minutes: number | null;
};

export function dailyPreorders(bookings: Reservation[], day: string, zone: string) {
  const [from, to] = dayBounds(day, zone);
  const visits = bookings.filter(b => (b.status === "confirmed" || b.status === "seated") &&
    b.start >= from && b.start < to && b.preorder.length > 0);
  const counts = new Map<string, Pick<Line, "id" | "name" | "quantity">>();
  for (const b of visits) {
    for (const { id, name, quantity } of b.preorder) {
      counts.set(id, { id, name, quantity: quantity + (counts.get(id)?.quantity ?? 0) });
    }
  }
  return { visits, dishes: Array.from(counts.values()).sort((a, b) => b.quantity - a.quantity) };
}

export function calculateNeeds(dishes: Pick<Line, "id" | "name" | "quantity">[], recipes: Material[]) {
  const missing = new Set<string>();
  const totals = new Map<string, { material: Material; total: number }>();
  for (const dish of dishes) {
    const lines = recipes.filter(r => r.productId === dish.id && r.amount !== 0);
    if (!lines.length) missing.add(dish.name);
    for (const r of lines) {
      const amount = planningQuantity(r.amount, r.recipeUnit, r.unit);
      if (!r.active || !amount || r.waste < 0 || r.waste >= 100) {
        missing.add(dish.name);
        continue;
      }
      const total = (totals.get(r.ingredientId)?.total ?? 0) + dish.quantity * amount / (1 - r.waste / 100);
      totals.set(r.ingredientId, { material: r, total });
    }
  }
  const needs: Need[] = [];
  for (const { material: r, total } of totals.values()) {
    const quantity = r.unit === "pcs" ? Math.ceil(total - 1e-9) : total;
    const shortage = r.available === null ? null : Math.max(0, quantity - Math.max(0, r.available));
    const batch = r.batchQuantity && r.batchUnit && planningQuantity(r.batchQuantity, r.batchUnit, r.unit);
    const batches = batch && shortage ? Math.ceil(shortage / batch - 1e-9) : null;
    needs.push({
      name: r.name, unit: r.unit, quantity, available: r.available, shortage,
      packs: shortage && r.pack && r.pack > 0 && !batch ? Math.ceil(shortage / r.pack - 1e-9) : null,
      batches, minutes: batches && r.batchMinutes ? batches * r.batchMinutes : null
    });
  }
  return {
    needs: needs.sort((a, b) => Number(!!b.shortage) - Number(!!a.shortage) || a.name.localeCompare(b.name, "ru")),
    missing: Array.from(missing)
  };
}
