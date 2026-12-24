export type DatasetSpec = {
  label: string;
  path: string;
  period?: "current";
  measures: Record<
    string,
    {
      label: string;
      unit: "rub" | "percent" | "count" | "minutes" | "number" | "kg" | "liter" | "pcs";
      formula: string;
    }
  >;
};

export type DatasetRows = {
  rows: {
    key: string;
    name: string;
    values: Record<string, number | null>;
    estimated?: boolean;
  }[];
  note?: string;
  notes?: Record<string, string>;
};
