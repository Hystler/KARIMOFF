import { avatarInitials, getAvatarAppearance, type AvatarConfig } from "@/lib/avatar-schema";
import styles from "./AvatarPreview.module.css";

type AvatarPreviewProps = {
  avatar: AvatarConfig;
  name?: string;
  size?: "xs" | "sm" | "md" | "lg" | "tile";
};

export function AvatarPreview({ avatar, name, size = "md" }: AvatarPreviewProps) {
  const { motif, tone } = getAvatarAppearance(avatar);

  return (
    <div aria-hidden="true" className={`${styles.avatar} ${styles[size]}`} data-tone={tone} data-motif={motif}>
      {motif === "initials" ? <span className={styles.initials}>{avatarInitials(name)}</span> : (
        <div className={styles.art}><span /><span /><span /></div>
      )}
    </div>
  );
}
