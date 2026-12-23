import { avatarAssetTypes, defaultAvatar, type AvatarConfig } from "@/lib/avatar-schema";

export type AvatarPreset = { id: string; name: string; avatar: AvatarConfig };

function preset(id: string, name: string, base: string, background = "lilac"): AvatarPreset {
  return { id, name, avatar: { ...defaultAvatar, base, background } };
}

export const avatarPresets: AvatarPreset[] = [
  preset("initials", "Инициалы", "initials"),
  preset("orbit", "Орбита", "orbit", "plum"),
  preset("ripple", "Волна", "ripple", "lavender"),
  preset("bloom", "Цветение", "bloom", "mauve"),
  preset("prism", "Призма", "prism", "mist"),
  preset("horizon", "Горизонт", "horizon", "lilac"),
  preset("orbit-light", "Светлая орбита", "orbit", "mist"),
  preset("ripple-dark", "Глубокая волна", "ripple", "plum"),
  preset("bloom-light", "Лаванда", "bloom", "lavender"),
  preset("prism-dark", "Сумерки", "prism", "mauve")
];

export function isSameAvatar(first: AvatarConfig, second: AvatarConfig): boolean {
  return avatarAssetTypes.every((key) => first[key] === second[key]);
}
