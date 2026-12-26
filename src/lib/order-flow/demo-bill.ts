import type { KitchenStatus } from "./types";

export type DemoRound = {
  id: string;
  number: string;
  items: string;
  total: number;
  paid: boolean;
  status: KitchenStatus;
  takenBy: string;
};
export type DemoVisit = {
  tableIds: number[];
  id: string;
  label: string;
  room: string;
  guests: number;
  version: number;
  since: string;
  rounds: DemoRound[];
};
export type DemoFloor = {
  locationId: string;
  visits: DemoVisit[];
  tables: {
    id: number;
    label: string;
    room: string;
    roomId: string;
    capacity: number;
    minutes: number;
    busy: boolean;
  }[];
};

export function checkAmount(visit?: DemoVisit) {
  const unpaid = visit?.rounds.filter((r) => !r.paid && r.status !== "cancelled") ?? [];
  return {
    ids: unpaid.map((r) => r.id),
    due: unpaid.reduce((total, r) => total + Math.round(r.total * 100), 0) / 100
  };
}
