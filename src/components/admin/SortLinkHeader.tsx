import Link from "next/link";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import type { SortDirection } from "@/lib/table-sort";
import styles from "./TableSort.module.css";

export function SortLinkHeader({ label, href, direction, nextDirection, className }: {
  className?: string;
  label: string;
  href: string;
  direction: SortDirection | null;
  nextDirection: SortDirection;
}) {
  const Icon = direction === "asc" ? ArrowUp : direction === "desc" ? ArrowDown : ArrowUpDown;
  const action = nextDirection === "asc" ? "Сортировать по возрастанию" : "Сортировать по убыванию";
  return <th className={className} scope="col" aria-sort={direction === "asc" ? "ascending" : direction === "desc" ? "descending" : undefined}>
    <Link href={href} scroll={false} prefetch={false} className={styles.header} data-active={direction ? true : undefined} title={action}>
      <span>{label}</span><Icon className={styles.arrow} size={14} aria-hidden="true" />
      <span className={styles.visuallyHidden}>, {action.toLocaleLowerCase("ru-RU")}</span>
    </Link>
  </th>;
}
