"use client";

import { Check, ChevronDown, UsersRound } from "lucide-react";
import { useId, useState } from "react";
import type { CurrentStaff } from "@/lib/admin-auth";
import { demoRoles, type DemoRole } from "@/lib/demo-roles";
import { switchDemoRole } from "@/lib/demo-roles-action";
import styles from "./DemoRoleSwitcher.module.css";

type Props = { role: NonNullable<CurrentStaff["demoRole"]>; locationId?: string };

export function DemoRoleSwitcher({ role, locationId }: Props) {
  const panel = useId();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function choose(next: DemoRole) {
    setPending(true);
    setFailed(false);
    try {
      const params = new URLSearchParams(window.location.search);
      const point = locationId || params.get("point") || params.get("location")?.replace(/^order:location:/, "");
      const destination = await switchDemoRole(next, point || undefined);
      if (destination) {
        window.location.assign(destination);
        return;
      }
    } catch {
      // Keep the menu open so the user can retry after a network failure.
    }
    setFailed(true);
    setPending(false);
  }

  return (
    <>
      <button className={styles.trigger} type="button" popoverTarget={panel}
        aria-label={`Сменить роль в демо. Сейчас — ${demoRoles[role].label}`}>
        <UsersRound size={16} aria-hidden />
        <span>{demoRoles[role].label}</span>
        <ChevronDown size={15} aria-hidden />
      </button>
      <div id={panel} popover="auto" className={styles.panel} aria-label="Роли в демо" role="group">
        <strong>Выберите роль в демо</strong>
        {(Object.keys(demoRoles) as DemoRole[]).map(key => (
          <button key={key} type="button" className={styles.option} aria-pressed={key === role}
            disabled={pending} onClick={() => choose(key)}>
            <span>{demoRoles[key].label}</span>
            <small>{demoRoles[key].description}</small>
            {key === role && <Check size={18} aria-hidden />}
          </button>
        ))}
        {failed && <p role="alert">Не удалось сменить роль. Обновите страницу и попробуйте ещё раз.</p>}
      </div>
    </>
  );
}
