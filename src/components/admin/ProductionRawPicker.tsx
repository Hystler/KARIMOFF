"use client";

import { Plus, Search } from "lucide-react";
import { useId, useState } from "react";
import type { Ingredient } from "@/lib/ingredients";
import { formatRub } from "@/lib/format";
import styles from "./ProductionWorkspace.module.css";

export function rawPrice(ingredient: Ingredient) {
  const { cost_per_unit: price, unit } = ingredient;
  if (!price) return "Без цены";
  if (unit === "pcs") return formatRub(price, 2) + " / шт.";
  return formatRub(price * 1000, 2) + (unit === "g" ? " / кг" : " / л");
}

function normalize(text: string) {
  return text.toLocaleLowerCase("ru").replaceAll("ё", "е").trim();
}

export function ProductionRawPicker({ ingredients, onSelect, onCreate }: {
  ingredients: Ingredient[];
  onSelect: (item: Ingredient) => void;
  onCreate: (name: string) => void;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const terms = normalize(query).split(/\s+/);
  const matches = ingredients.filter((item) => terms.every((term) => normalize(item.name).includes(term)));
  const active = Math.min(index, matches.length - 1);

  function choose(item?: Ingredient) {
    setOpen(false);
    setIndex(0);
    if (item) {
      setQuery("");
      onSelect(item);
    } else {
      onCreate(query.trim());
    }
  }

  function highlight(next: number) {
    if (!matches.length) return;
    const cursor = (next + matches.length) % matches.length;
    setIndex(cursor);
    document.getElementById(id + cursor)?.scrollIntoView({ block: "nearest" });
  }

  return (
    <div className={styles.picker}>
      <div className={styles.searchField}>
        <Search size={17} aria-hidden/>
        <input type="search" role="combobox" autoComplete="off" aria-label="Найти сырьё" aria-expanded={open}
          aria-controls={id} aria-autocomplete="list" aria-activedescendant={open && active >= 0 ? id + active : undefined}
          placeholder="Найти сырьё по названию" value={query}
          onChange={(event) => {setQuery(event.target.value); setIndex(0); setOpen(true);}}
          onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onBlur={() => setOpen(false)}
          onKeyDown={(event) => {
            if (event.key === "Escape") { setOpen(false); return; }
            if (event.key === "Enter") {
              event.preventDefault();
              if (open) choose(matches[active]);
              else setOpen(true);
            }
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setOpen(true);
              highlight(open ? active + (event.key === "ArrowDown" ? 1 : -1) : 0);
            }
          }}/>
        {open && <div role="listbox" id={id} aria-label="Ингредиенты" className={styles.options}>
          {matches.map((item, i) => <div key={item.id} role="option" id={id + i} aria-selected={i === active}
            onMouseDown={(event) => event.preventDefault()} onClick={() => choose(item)}>
            <span>{item.name}</span><small>{rawPrice(item)}</small>
          </div>)}
          {!matches.length && <div role="option" aria-selected={false} onMouseDown={(event) => event.preventDefault()} onClick={() => choose()}>
            {query.trim() ? 'Создать «' + query.trim() + '»' : "Создать новое сырьё"}<Plus size={16}/>
          </div>}
        </div>}
      </div>
      <button type="button" className={styles.button} onClick={() => choose()}><Plus size={16}/>Создать сырьё</button>
    </div>
  );
}
