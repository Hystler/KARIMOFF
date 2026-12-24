"use client";

import { Check, ChevronDown, Minus, Plus, ShoppingBasket } from "lucide-react";
import { createPortal } from "react-dom";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  getConfiguredCartUnitPrice,
  getDefaultCartCustomization,
  isCartCustomizationValid,
  useCart,
  type CartCustomization
} from "@/components/cart/CartProvider";
import type { Product, ProductCompositionItem, ProductModifierGroup } from "@/lib/product-types";
import { formatServing, getCustomizedServing, getPortionGroup, getReplacementControlledIngredientIds, getServingDetails } from "@/lib/product-serving";
import { PortionNutrition } from "./PortionNutrition";
import { getCustomizedNutrition } from "@/lib/product-nutrition";

function formatPrice(value: number) {
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(value);
}

function selectedCount(group: ProductModifierGroup, selected: Set<string>) {
  return group.options.filter((option) => selected.has(option.id)).length;
}

export function ProductDetailPurchase({ product: source, composition = [], nutritionIngredients = [], compact = false, onAdded }: { product: Product; composition?: ProductCompositionItem[]; nutritionIngredients?: ProductCompositionItem[]; compact?: boolean; onAdded?: () => void }) {
  const { addItem } = useCart();
  const product = useMemo(() => ({
    ...source,
    serving_details: getServingDetails(composition, nutritionIngredients)
  }), [source, composition, nutritionIngredients]);
  const inlinePurchaseRef = useRef<HTMLButtonElement>(null);
  const [inlinePurchaseVisible, setInlinePurchaseVisible] = useState(true);
  const [footerVisible, setFooterVisible] = useState(false);
  const [cookieConsentOffset, setCookieConsentOffset] = useState(0);
  const defaults = useMemo(() => getDefaultCartCustomization(product), [product]);
  const [removed, setRemoved] = useState(new Set(defaults.removed.map((item) => item.ingredient_id)));
  const [extras, setExtras] = useState<Record<string, number>>({});
  const [selectedOptions, setSelectedOptions] = useState(new Set(defaults.modifierOptionIds));
  const [note, setNote] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [purchasePending, setPurchasePending] = useState(false);
  const [purchaseStatus, setPurchaseStatus] = useState<"added" | null>(null);
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const ingredientOptions = product.modifier_options ?? [];
  const portion = getPortionGroup(product);
  const controlledIngredients = getReplacementControlledIngredientIds(product);
  const removable = ingredientOptions.filter((option) => option.is_removable && !controlledIngredients.has(option.ingredient_id));
  const addable = ingredientOptions.filter((option) => option.is_extra_available);
  const groups = (product.modifier_groups ?? []).filter(group => group.id !== portion?.id);
  const customization: CartCustomization = {
    removed: removable
      .filter((option) => removed.has(option.ingredient_id))
      .map((option) => ({ ingredient_id: option.ingredient_id, name: option.name })),
    extras: addable
      .map((option) => ({
        ingredient_id: option.ingredient_id,
        name: option.name,
        quantity: extras[option.ingredient_id] ?? 0,
        unit_price: option.extra_price
      }))
      .filter((extra) => extra.quantity > 0),
    modifierOptionIds: [...selectedOptions],
    note
  };
  const portionChosen = !portion || portion.options.some(option => selectedOptions.has(option.id));
  const valid = isCartCustomizationValid(product, customization) && portionChosen;
  const total = getConfiguredCartUnitPrice(product, customization) * quantity;
  const nutrition = getCustomizedNutrition(product, composition, nutritionIngredients, customization);
  const serving = getCustomizedServing(product, customization);

  useEffect(() => {
    if (compact) return;
    const root = document.documentElement;
    const updateOffset = () => {
      const offset = Number.parseFloat(getComputedStyle(root).getPropertyValue("--cookie-consent-offset")) || 0;
      setCookieConsentOffset(offset);
    };
    updateOffset();

    const mutationObserver = new MutationObserver(updateOffset);
    mutationObserver.observe(root, { attributes: true, attributeFilter: ["style"] });
    window.addEventListener("resize", updateOffset);
    return () => {
      mutationObserver.disconnect();
      window.removeEventListener("resize", updateOffset);
    };
  }, [compact]);

  useEffect(() => {
    if (compact) return;
    const purchaseButton = inlinePurchaseRef.current;
    if (!purchaseButton || !("IntersectionObserver" in window)) return undefined;

    const observer = new IntersectionObserver(([entry]) => {
      setInlinePurchaseVisible(Boolean(entry?.isIntersecting && (entry.intersectionRatio ?? 0) >= 0.99));
    }, { rootMargin: `0px 0px -${Math.ceil(cookieConsentOffset)}px 0px`, threshold: 0.99 });

    observer.observe(purchaseButton);
    return () => observer.disconnect();
  }, [compact, cookieConsentOffset]);

  useEffect(() => {
    if (compact || inlinePurchaseVisible) {
      return undefined;
    }

    const footer = document.querySelector("footer");
    const stickyPurchase = document.querySelector(".product-sticky-purchase");
    if (!footer || !stickyPurchase || !("IntersectionObserver" in window)) return undefined;

    let observer: IntersectionObserver | undefined;
    const observeFooter = () => {
      const coveredHeight = stickyPurchase.getBoundingClientRect().height + cookieConsentOffset;
      observer?.disconnect();
      observer = new IntersectionObserver(([entry]) => {
        setFooterVisible(Boolean(entry?.isIntersecting));
      }, { rootMargin: `0px 0px -${Math.ceil(coveredHeight)}px 0px`, threshold: 0 });
      observer.observe(footer);
    };

    observeFooter();
    const resizeObserver = new ResizeObserver(observeFooter);
    resizeObserver.observe(stickyPurchase);
    window.addEventListener("resize", observeFooter);

    return () => {
      observer?.disconnect();
      resizeObserver.disconnect();
      window.removeEventListener("resize", observeFooter);
    };
  }, [compact, cookieConsentOffset, inlinePurchaseVisible]);

  function toggleGroupOption(group: ProductModifierGroup, optionId: string) {
    setSelectedOptions((current) => {
      const next = new Set(current);
      if (group.selection_type === "single") {
        const canClear = group.min_selections === 0 && next.has(optionId);
        group.options.forEach((option) => next.delete(option.id));
        if (!canClear) next.add(optionId);
        return next;
      }
      if (next.has(optionId)) next.delete(optionId);
      else if (selectedCount(group, next) < group.max_selections) next.add(optionId);
      return next;
    });
    resetPurchaseFeedback();
  }

  function resetPurchaseFeedback() {
    setPurchaseStatus(null);
    setPurchaseError(null);
  }

  async function addToCart() {
    if (!valid || purchasePending) return;
    setPurchasePending(true);
    resetPurchaseFeedback();
    try {
      await addItem(product, customization, quantity);
      setPurchaseStatus("added");
      onAdded?.();
    } catch (error) {
      setPurchaseError(error instanceof Error ? error.message : "Не удалось добавить блюдо.");
    } finally {
      setPurchasePending(false);
    }
  }

  function changeQuantity(delta: number) {
    setQuantity((value) => Math.max(1, Math.min(20, value + delta)));
    resetPurchaseFeedback();
  }

  return (
    <>
    <div className={`product-detail-purchase mt-6 border-t border-karimoff-line pt-6 ${compact ? "product-purchase-compact" : ""}`}>
      {portion ? <fieldset className="mb-6">
        <legend className="text-lg font-bold text-karimoff-black">Размер порции</legend>
        <div className="mt-4 grid grid-cols-2 gap-3">
          {portion.options.map(option => <button type="button" key={option.id} aria-pressed={selectedOptions.has(option.id)}
            onClick={() => toggleGroupOption(portion, option.id)}
            className={`min-h-16 rounded-lg border p-3 text-left text-karimoff-black ${selectedOptions.has(option.id) ? "border-karimoff-orange bg-karimoff-orange/10" : "border-karimoff-line bg-white"}`}>
            <strong className="block text-base">{option.label}</strong>
            <span className="text-sm font-heading font-black text-karimoff-orange-contrast">{formatPrice(product.price + option.price_delta)} ₽</span>
          </button>)}
        </div>
      </fieldset> : null}
      {compact && (
        <PortionNutrition items={portionChosen ? nutrition.items : []} serving={serving.label} changed={serving.changed} />
      )}
      {!compact && serving.label && (
        <p className="mb-4 text-sm font-semibold text-karimoff-muted" aria-live="polite">Порция {serving.label}</p>
      )}
      {removable.length ? (
        <fieldset>
          <legend className="text-lg font-black text-karimoff-black">Убрать из состава</legend>
          <p className="mt-1 text-sm leading-6 text-karimoff-muted">Удаление ингредиента не уменьшает цену.</p>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {removable.map((option) => {
              const checked = removed.has(option.ingredient_id);
              return (
                <button
                  key={option.ingredient_id}
                  type="button"
                  onClick={() => {
                    setRemoved((current) => {
                      const next = new Set(current);
                      if (next.has(option.ingredient_id)) next.delete(option.ingredient_id);
                      else next.add(option.ingredient_id);
                      return next;
                    });
                    setExtras((current) => ({ ...current, [option.ingredient_id]: 0 }));
                    resetPurchaseFeedback();
                  }}
                  className={`flex min-h-12 items-center justify-between gap-3 rounded-lg border px-4 text-left text-sm font-bold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-karimoff-orange ${checked ? "border-karimoff-orange bg-karimoff-soft text-karimoff-orange-contrast" : "border-karimoff-line bg-white hover:border-karimoff-orange/60"}`}
                  aria-pressed={checked}
                >
                  <span>Без {option.name.toLocaleLowerCase("ru-RU")}</span>
                  {checked ? <Check size={17} aria-hidden /> : null}
                </button>
              );
            })}
          </div>
        </fieldset>
      ) : null}

      {addable.length ? (
        <fieldset className="mt-6">
          <legend className="text-lg font-black text-karimoff-black">Добавить</legend>
          <div className="mt-4 grid gap-3">
            {addable.map((option) => {
              const value = extras[option.ingredient_id] ?? 0;
              return (
                <div key={option.ingredient_id} className="flex min-h-16 items-center justify-between gap-4 rounded-lg border border-karimoff-line bg-white px-4 py-2">
                  <div className="min-w-0">
                    <p className="overflow-wrap-anywhere text-sm font-bold text-karimoff-black">{option.name}</p>
                    <p className="mt-1 text-sm font-heading font-black text-karimoff-orange-contrast">
                      +{formatPrice(option.extra_price)} ₽ <span className="whitespace-nowrap font-sans text-xs font-medium text-karimoff-muted">{formatServing(option.extra_quantity, option.unit)}</span>
                    </p>
                  </div>
                  <div className="grid shrink-0 grid-cols-[44px_36px_44px] items-center rounded-lg border border-karimoff-line">
                    <button
                      type="button"
                      onClick={() => {
                        setExtras((current) => ({ ...current, [option.ingredient_id]: Math.max(0, value - 1) }));
                        resetPurchaseFeedback();
                      }}
                      className="grid h-11 place-items-center"
                      aria-label={`Уменьшить ${option.name}`}
                    >
                      <Minus size={18} />
                    </button>
                    <strong className="text-center tabular-nums">{value}</strong>
                    <button
                      type="button"
                      onClick={() => {
                        setRemoved((current) => {
                          const next = new Set(current);
                          next.delete(option.ingredient_id);
                          return next;
                        });
                        setExtras((current) => ({
                          ...current,
                          [option.ingredient_id]: Math.min(option.max_extra_quantity, value + 1)
                        }));
                        resetPurchaseFeedback();
                      }}
                      className="grid h-11 place-items-center"
                      aria-label={`Добавить ${option.name}`}
                    >
                      <Plus size={18} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </fieldset>
      ) : null}

      {groups.map((group) => {
        const count = selectedCount(group, selectedOptions);
        const invalid = count < group.min_selections || count > group.max_selections;
        const optional = group.min_selections === 0;
        const fieldset = (
          <fieldset key={group.id} className={optional ? "mt-4" : "mt-6"}>
            <legend className={optional ? "sr-only" : "flex flex-wrap items-center gap-2 text-lg font-black text-karimoff-black"}>
              {group.name}
              <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${group.min_selections > 0 ? "bg-karimoff-orange/10 text-karimoff-orange-contrast" : "bg-karimoff-soft text-karimoff-muted"}`}>
                {group.min_selections > 0 ? "Обязательно" : "По желанию"}
              </span>
            </legend>
            <p className={`mt-1 text-sm ${invalid ? "font-bold text-red-700" : "text-karimoff-muted"}`}>
              {group.selection_type === "single" ? "Выберите один вариант" : `Можно выбрать до ${group.max_selections}`}
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {group.options.map((option) => {
                const checked = selectedOptions.has(option.id);
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => toggleGroupOption(group, option.id)}
                    className={`flex min-h-14 items-center justify-between gap-3 rounded-lg border px-4 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-karimoff-orange ${checked ? "border-karimoff-orange bg-karimoff-orange/5" : "border-karimoff-line bg-white hover:border-karimoff-orange/60"}`}
                    aria-pressed={checked}
                  >
                    <span>
                      <span className="block text-sm font-black text-karimoff-black">{option.label}</span>
                      {option.price_delta > 0 ? <span className="mt-1 block text-xs font-heading font-black text-karimoff-orange-contrast">+{formatPrice(option.price_delta)} ₽</span> : null}
                    </span>
                    {checked ? <Check size={17} className="shrink-0 text-karimoff-orange-contrast" aria-hidden /> : null}
                  </button>
                );
              })}
            </div>
          </fieldset>
        );
        return optional ? <details key={group.id} className="group/modifiers mt-6 border-y border-karimoff-line py-4">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-base font-bold text-karimoff-black [&::-webkit-details-marker]:hidden">
            <span>{group.name}<span className="mt-1 block text-xs font-normal text-karimoff-muted">{count ? `Выбрано: ${count}` : "По желанию"}</span></span>
            <ChevronDown size={20} aria-hidden className="shrink-0 transition-transform group-open/modifiers:rotate-180" />
          </summary>
          {fieldset}
        </details> : fieldset;
      })}

      <label className="mt-6 block">
        <span className="text-lg font-black text-karimoff-black">Комментарий к блюду</span>
        <textarea
          value={note}
          onChange={(event) => {
            setNote(event.target.value.slice(0, 300));
            resetPurchaseFeedback();
          }}
          rows={compact ? 2 : 3}
          placeholder="Пожелания для кухни"
          className="public-field mt-4 min-h-[96px] resize-none py-3 leading-6"
        />
      </label>

      <div className={`product-purchase-actions mt-6 flex flex-col gap-4 border-t border-karimoff-line pt-6 sm:flex-row sm:items-center ${compact ? "product-purchase-actions-compact" : ""}`}>
        <div className="grid w-fit grid-cols-[48px_56px_48px] items-center rounded-lg border border-karimoff-line bg-white p-1">
          <button type="button" onClick={() => changeQuantity(-1)} className="grid h-12 place-items-center rounded-md hover:bg-karimoff-soft" aria-label="Уменьшить количество"><Minus size={20} /></button>
          <strong className="text-center text-xl tabular-nums">{quantity}</strong>
          <button type="button" onClick={() => changeQuantity(1)} className="grid h-12 place-items-center rounded-md hover:bg-karimoff-soft" aria-label="Увеличить количество"><Plus size={20} /></button>
        </div>
        <button
          ref={inlinePurchaseRef}
          type="button"
          onClick={addToCart}
          disabled={!valid || purchasePending}
          className="public-button-primary min-h-14 flex-1 gap-3 text-base"
          aria-live="polite"
        >
          <ShoppingBasket size={21} aria-hidden />
          <span>{!portionChosen ? "Выберите порцию" : <>{compact ? "В корзину" : "Добавить в корзину"} · <span className="font-heading">{formatPrice(total)} ₽</span></>}</span>
        </button>
      </div>
      <p role={purchaseError ? "alert" : "status"} className="mt-2 text-sm text-karimoff-muted">
        {purchaseError ?? (purchaseStatus === "added" ? "Блюдо добавлено в корзину." : "")}
      </p>
      {!valid ? <p className="mt-3 text-sm text-karimoff-muted">{!portionChosen ? "Выберите размер порции выше." : "Выберите обязательные варианты блюда."}</p> : null}
      {!compact ? <section className="mt-6 border-t border-karimoff-line pt-6" aria-label="Пищевая ценность выбранного блюда">
        <h2 className="text-xl font-bold text-karimoff-black">КБЖУ на порцию</h2>
        {serving.label || !portionChosen ? (
          <p className="mt-2 text-sm text-karimoff-muted">
            {portionChosen ? serving.label : "Выберите размер порции"}
          </p>
        ) : null}
        {portionChosen && nutrition.complete ? <>
          <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
            {nutrition.items.map(item => <div key={item.key} className="min-w-0">
              <dt className="text-xs text-karimoff-muted">{item.label}</dt>
              <dd className="mt-1 text-base font-bold tabular-nums text-karimoff-black">{new Intl.NumberFormat("ru-RU", { maximumFractionDigits: item.key === "calories" ? 0 : 1 }).format(item.value ?? 0)} {item.unit}</dd>
            </div>)}
          </dl>
          <p className="mt-3 text-xs text-karimoff-muted">Расчёт по составу выбранной порции. Значения ориентировочные.</p>
        </> : <p className="mt-3 text-sm text-karimoff-muted">{portionChosen ? "Данные уточняются." : "Пищевая ценность появится после выбора порции."}</p>}
      </section> : null}
    </div>
    {!compact && !inlinePurchaseVisible && typeof document !== "undefined" ? createPortal(
      <div
        className={`product-sticky-purchase xl:hidden ${inlinePurchaseVisible || footerVisible ? "invisible pointer-events-none" : ""}`}
        role="region"
        aria-label={`Добавить ${product.name} в корзину`}
        aria-hidden={inlinePurchaseVisible || footerVisible}
      >
        <div className="mx-auto flex w-full max-w-customer items-center gap-2 sm:gap-3">
          <div className="grid shrink-0 grid-cols-[44px_36px_44px] items-center rounded-control border border-karimoff-line bg-white">
            <button type="button" onClick={() => changeQuantity(-1)} className="grid h-11 place-items-center rounded-md" aria-label="Уменьшить количество"><Minus size={17} aria-hidden="true" /></button>
            <strong className="text-center text-sm tabular-nums" aria-label={`Количество: ${quantity}`}>{quantity}</strong>
            <button type="button" onClick={() => changeQuantity(1)} className="grid h-11 place-items-center rounded-md" aria-label="Увеличить количество"><Plus size={17} aria-hidden="true" /></button>
          </div>
          <div className="min-w-0 flex-1">
            <p className="mb-1 truncate font-heading text-base font-black leading-tight text-karimoff-orange-contrast" aria-live="polite">{formatPrice(total)} ₽</p>
            <button
              type="button"
              onClick={addToCart}
              disabled={!valid || purchasePending}
              className="public-button-primary min-h-14 w-full px-3 text-base"
              aria-label={`Добавить: ${product.name}, ${formatPrice(total)} ₽`}
              aria-live="polite"
            >
              <ShoppingBasket size={19} aria-hidden="true" />
              <span>Добавить</span>
            </button>
            <p role={purchaseError ? "alert" : "status"} className="mt-1 text-xs text-karimoff-muted">
              {purchaseError ?? (purchaseStatus === "added" ? "Блюдо добавлено в корзину." : "")}
            </p>
          </div>
        </div>
      </div>,
      document.body
    ) : null}
    </>
  );
}
