import { z } from "zod";

// Existing profiles store six text fields. They remain the persisted contract.
export const avatarAssetTypes = ["base", "eyes", "mouth", "accessory", "clothes", "background"] as const;
export type AvatarAssetType = (typeof avatarAssetTypes)[number];

export type AvatarOption = { image_url?: string | null; label: string; value: string };
export type AvatarOptions = Record<AvatarAssetType, AvatarOption[]>;

export const avatarSchema = z.object({
  base: z.string().trim().min(1).default("initials"),
  eyes: z.string().trim().min(1).default("simple"),
  mouth: z.string().trim().min(1).default("simple"),
  accessory: z.string().trim().min(1).default("none"),
  clothes: z.string().trim().min(1).default("none"),
  background: z.string().trim().min(1).default("lilac")
});

export type AvatarConfig = z.infer<typeof avatarSchema>;

export const avatarOptions: AvatarOptions = {
  base: [
    { value: "initials", label: "Инициалы" },
    { value: "orbit", label: "Орбита" },
    { value: "ripple", label: "Волна" },
    { value: "bloom", label: "Цветение" },
    { value: "prism", label: "Призма" },
    { value: "horizon", label: "Горизонт" }
  ],
  eyes: [{ value: "simple", label: "Стандарт" }],
  mouth: [{ value: "simple", label: "Стандарт" }],
  accessory: [{ value: "none", label: "Без деталей" }],
  clothes: [{ value: "none", label: "Стандарт" }],
  background: [
    { value: "lilac", label: "Лиловый" },
    { value: "lavender", label: "Лавандовый" },
    { value: "plum", label: "Сливовый" },
    { value: "mauve", label: "Сиреневый" },
    { value: "mist", label: "Дымчатый" }
  ]
};

export const defaultAvatar: AvatarConfig = {
  base: "initials",
  eyes: "simple",
  mouth: "simple",
  accessory: "none",
  clothes: "none",
  background: "lilac"
};

export function avatarInitials(name?: string) {
  return (name ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 2)
    .map((word) => Array.from(word)[0]?.toLocaleUpperCase("ru-RU") ?? "").join("") || "•";
}

export function getAvatarAppearance(avatar: AvatarConfig) {
  const backgrounds = avatarOptions.background.map((option) => option.value);
  const motifs = avatarOptions.base.map((option) => option.value);
  if (motifs.includes(avatar.base) && backgrounds.includes(avatar.background)) {
    return { motif: avatar.base, tone: avatar.background };
  }

  // A stable visual identity for saved combinations, including unknown historical values.
  // Loading a profile never changes its stored configuration.
  const hash = Array.from(avatarAssetTypes.map((field) => avatar[field]).join("|")).reduce(
    (value, char) => (Math.imul(31, value) + char.charCodeAt(0)) >>> 0, 0
  );
  return { motif: motifs[1 + hash % (motifs.length - 1)], tone: backgrounds[Math.floor(hash / motifs.length) % backgrounds.length] };
}
