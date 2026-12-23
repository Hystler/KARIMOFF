import { AvatarPreview } from "./AvatarPreview";
import type { AvatarConfig } from "@/lib/avatar-schema";

// Preserve the existing entry point for consumers of the previous studio.
export function Avatar3DStudio({ avatar }: { avatar: AvatarConfig }) {
  return <AvatarPreview avatar={avatar} size="lg" />;
}
