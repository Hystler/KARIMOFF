"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from "react";
import type { Product, ProductModifierGroup, ProductModifierOption, ProductServingDetails } from "@/lib/product-types";
import { addCartLine, CART_LINE_LIMIT, changeCartLineCustomization, makeCartLineId as makeLineId, toCartProduct } from "@/lib/cart-line-key";
import { readRepeatOrderNotice, saveRepeatOrderNotice } from "@/lib/repeat-order-notice";
import { buildReplacementCartLines } from "@/lib/replacement-cart";
import type { RepeatCartItem, RepeatOrderIssue } from "@/lib/repeat-order";
import { CART_STORAGE_KEY, withCartStorageLock } from "@/lib/cart-checkout-storage";
import { useRouter } from "next/navigation";
import { getConfiguredCartUnitPrice } from "@/lib/cart-pricing";

export { getConfiguredCartUnitPrice };

export type CartRemovedIngredient = {
  ingredient_id: string;
  name: string;
};

export type CartExtra = {
  ingredient_id: string;
  name: string;
  quantity: number;
  unit_price: number;
};

export type CartCustomization = {
  removed: CartRemovedIngredient[];
  extras: CartExtra[];
  modifierOptionIds: string[];
  note: string;
};

export type CartProduct = Pick<Product, "id" | "name" | "slug" | "price" | "image_url" | "weight" | "serving_details"> & {
  category?: Product["category"];
  modifier_options?: ProductModifierOption[];
  modifier_groups?: ProductModifierGroup[];
};

export type CartLine = {
  lineId: string;
  product: CartProduct;
  quantity: number;
  customization: CartCustomization;
};

type CartContextValue = {
  lines: CartLine[];
  isOpen: boolean;
  totalItems: number;
  totalPrice: number;
  addAnimationKey: number;
  addItem: (product: Product, customization?: CartCustomization, quantity?: number) => Promise<void>;
  updateCustomization: (lineId: string, customization: CartCustomization) => Promise<void>;
  increment: (lineId: string) => void;
  decrement: (lineId: string) => void;
  removeItem: (lineId: string) => void;
  clearCart: () => void;
  tryRepeatOrderInEmptyCart: (items: RepeatCartItem[], issues: RepeatOrderIssue[]) => Promise<boolean>;
  replaceCart: (items: RepeatCartItem[], issues?: RepeatOrderIssue[], mode?: "replace" | "add") => Promise<void>;
  applyCatalogUpdates: (snapshot: CartLine[], lines: CartLine[]) => Promise<boolean>;
  repeatOrderIssues: RepeatOrderIssue[];
  openCart: () => void;
  closeCart: () => void;
  checkout: () => void;
};

const CartContext = createContext<CartContextValue | null>(null);

export function getDefaultCartCustomization(product: Product | CartProduct): CartCustomization {
  return {
    removed: [],
    extras: [],
    modifierOptionIds: (product.modifier_groups ?? [])
      .flatMap((group) => group.options.filter((option) => option.is_default).map((option) => option.id))
      .sort(),
    note: ""
  };
}

export function isCartCustomizationValid(product: Product | CartProduct, customization: CartCustomization) {
  const selected = new Set(customization.modifierOptionIds);
  return (product.modifier_groups ?? []).every((group) => {
    const count = group.options.filter((option) => selected.has(option.id)).length;
    return count >= group.min_selections && count <= group.max_selections;
  });
}

function normalizeCustomization(customization: Partial<CartCustomization>): CartCustomization {
  return {
    removed: Array.isArray(customization.removed) ? [...customization.removed] : [],
    extras: Array.isArray(customization.extras)
      ? customization.extras.filter((extra) => Number(extra.quantity) > 0)
      : [],
    modifierOptionIds: Array.isArray(customization.modifierOptionIds)
      ? [...new Set(customization.modifierOptionIds.map(String))].sort()
      : [],
    note: typeof customization.note === "string" ? customization.note.trim().slice(0, 300) : ""
  };
}

export function getCartLineUnitPrice(line: CartLine) {
  return getConfiguredCartUnitPrice(line.product, line.customization);
}

function storedServingDetails(details?: ProductServingDetails) {
  const valid = (lines: ProductServingDetails["composition"] | undefined) => Array.isArray(lines) && lines.every(line =>
    line && typeof line.ingredient_id === "string" && typeof line.name === "string" &&
    Number.isFinite(line.quantity) && line.quantity >= 0 && ["g", "ml", "pcs"].includes(line.unit)
  );
  return valid(details?.composition) && valid(details?.nutritionIngredients) ? details : undefined;
}

function normalizeStoredLine(line: Partial<CartLine>): CartLine | null {
  if (!line.product?.id || !line.product.name || !line.product.slug) {
    return null;
  }

  const customization = normalizeCustomization(line.customization ?? {});

  return {
    lineId: line.lineId || makeLineId(line.product.id, customization),
    product: {
      id: line.product.id,
      name: line.product.name,
      slug: line.product.slug,
      price: Number(line.product.price ?? 0),
      image_url: line.product.image_url ?? null,
      weight: typeof line.product.weight === "string" || line.product.weight === null ? line.product.weight : undefined,
      category: typeof line.product.category === "string" ? line.product.category : undefined,
      serving_details: storedServingDetails(line.product.serving_details),
      modifier_options: Array.isArray(line.product.modifier_options)
        ? line.product.modifier_options
        : [],
      modifier_groups: Array.isArray(line.product.modifier_groups)
        ? line.product.modifier_groups
        : []
    },
    quantity: Math.max(1, Number(line.quantity ?? 1)),
    customization
  };
}

export function CartProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [lines, setLines] = useState<CartLine[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isHydrated, setIsHydrated] = useState(false);
  const [addAnimationKey, setAddAnimationKey] = useState(0);
  const [repeatOrderIssues, setRepeatOrderIssues] = useState<RepeatOrderIssue[]>([]);
  const currentCart = useRef({ snapshot: "[]", lines: [] as CartLine[], issues: [] as RepeatOrderIssue[] });
  const unsavedBaseSnapshot = useRef<string | null>(null);

  const readCurrentCart = useCallback(() => {
    try {
      const snapshot = window.localStorage.getItem(CART_STORAGE_KEY) ?? "[]";
      if (snapshot === currentCart.current.snapshot) return currentCart.current;
      if (snapshot === unsavedBaseSnapshot.current) return currentCart.current;
      unsavedBaseSnapshot.current = null;
      const parsed = JSON.parse(snapshot) as Array<Partial<CartLine> | null>;
      const lines = Array.isArray(parsed)
        ? parsed.flatMap(line => {
          const normalized = line && normalizeStoredLine(line);
          return normalized ? [normalized] : [];
        })
        : [];
      return { snapshot, lines, issues: readRepeatOrderNotice(snapshot) };
    } catch {
      return currentCart.current;
    }
  }, []);

  const publishCart = useCallback((cart: typeof currentCart.current) => {
    currentCart.current = cart;
    setLines(cart.lines);
    setRepeatOrderIssues(cart.issues);
    setIsHydrated(true);
  }, []);

  const mutateCart = useCallback(<T,>(mutate: (cart: typeof currentCart.current) => { lines: CartLine[]; issues?: RepeatOrderIssue[]; result: T }) =>
    withCartStorageLock(() => {
      const current = readCurrentCart();
      if (current !== currentCart.current) publishCart(current);
      const next = mutate(current);
      const issues = next.issues ?? current.issues;
      if (next.lines === current.lines && issues === current.issues) return next.result;
      const snapshot = JSON.stringify(next.lines);
      try {
        if (snapshot !== current.snapshot || unsavedBaseSnapshot.current !== null) window.localStorage.setItem(CART_STORAGE_KEY, snapshot);
        unsavedBaseSnapshot.current = null;
      } catch {
        // The in-memory cart still works when browser storage is unavailable.
        unsavedBaseSnapshot.current ??= current.snapshot;
      }
      saveRepeatOrderNotice(snapshot, issues);
      publishCart({ snapshot, lines: next.lines, issues });
      return next.result;
    }), [publishCart, readCurrentCart]);

  useEffect(() => {
    function syncCart(event?: StorageEvent) {
      if (event && (event.storageArea !== window.localStorage || (event.key !== CART_STORAGE_KEY && event.key !== null))) return;
      publishCart(readCurrentCart());
    }
    const timeoutId = window.setTimeout(syncCart, 0);
    window.addEventListener("storage", syncCart);
    return () => {
      window.clearTimeout(timeoutId);
      window.removeEventListener("storage", syncCart);
    };
  }, [publishCart, readCurrentCart]);

  useEffect(() => {
    if (!isHydrated) {
      return;
    }

    const searchParams = new URLSearchParams(window.location.search);

    if (searchParams.get("checkout") === "1") {
      const timeoutId = window.setTimeout(() => {
        setIsOpen(true);
        window.dispatchEvent(new Event("karimoff-cart-checkout-request"));
      }, 100);
      searchParams.delete("checkout");
      const nextSearch = searchParams.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
      window.history.replaceState(null, "", nextUrl);
      return () => window.clearTimeout(timeoutId);
    }
  }, [isHydrated]);

  useEffect(() => {
    function clearAfterPayment(event: Event) {
      const detail = (event as CustomEvent<{ clear?: boolean }>).detail;
      if (detail?.clear === false) return;
      publishCart(readCurrentCart());
      saveRepeatOrderNotice("[]", []);
      setIsOpen(false);
    }
    window.addEventListener("karimoff-cart-clear-after-payment", clearAfterPayment);
    return () => window.removeEventListener("karimoff-cart-clear-after-payment", clearAfterPayment);
  }, [publishCart, readCurrentCart]);

  const totalItems = useMemo(() => lines.reduce((sum, line) => sum + line.quantity, 0), [lines]);
  const totalPrice = useMemo(
    () => lines.reduce((sum, line) => sum + line.quantity * getCartLineUnitPrice(line), 0),
    [lines]
  );

  const addItem = useCallback(async (product: Product, customization?: CartCustomization, quantity = 1) => {
    const normalizedCustomization = normalizeCustomization(customization ?? getDefaultCartCustomization(product));
    const lineId = makeLineId(product.id, normalizedCustomization);
    await mutateCart(current => ({
      lines: addCartLine(current.lines, {
        lineId, product: toCartProduct(product), quantity, customization: normalizedCustomization
      }),
      result: undefined
    }));
    setAddAnimationKey(current => current + 1);
  }, [mutateCart]);

  const updateCustomization = useCallback((lineId: string, customization: CartCustomization) =>
    mutateCart(current => ({
      lines: changeCartLineCustomization(current.lines, lineId, normalizeCustomization(customization)),
      result: undefined
    })), [mutateCart]);

  const increment = useCallback((lineId: string) => {
    void mutateCart(current => ({
      lines: current.lines.map(line =>
        line.lineId === lineId && line.quantity < CART_LINE_LIMIT ? { ...line, quantity: line.quantity + 1 } : line),
      result: undefined
    }));
  }, [mutateCart]);

  const decrement = useCallback((lineId: string) => {
    void mutateCart(current => ({
      lines: current.lines
        .map(line => line.lineId === lineId ? { ...line, quantity: line.quantity - 1 } : line)
        .filter(line => line.quantity > 0),
      result: undefined
    }));
  }, [mutateCart]);

  const removeItem = useCallback((lineId: string) => {
    void mutateCart(current => ({
      lines: current.lines.filter(line => line.lineId !== lineId),
      result: undefined
    }));
  }, [mutateCart]);

  const clearCart = useCallback(() => {
    void mutateCart(() => ({ lines: [], issues: [], result: undefined }));
  }, [mutateCart]);

  const tryRepeatOrderInEmptyCart = useCallback((items: RepeatCartItem[], issues: RepeatOrderIssue[]) =>
    mutateCart(current => current.lines.length
      ? { lines: current.lines, result: false }
      : { lines: buildReplacementCartLines(items), issues, result: true }), [mutateCart]);

  const replaceCart = useCallback(async (items: RepeatCartItem[], issues: RepeatOrderIssue[] = [], mode: "replace" | "add" = "replace") => {
    const nextLines = buildReplacementCartLines(items);
    await mutateCart(current => ({
      lines: mode === "add" ? nextLines.reduce(addCartLine, current.lines) : nextLines,
      issues,
      result: undefined
    }));
    setIsOpen(false);
  }, [mutateCart]);

  const applyCatalogUpdates = useCallback((snapshot: CartLine[], nextLines: CartLine[]) =>
    mutateCart(current => {
      if (current.lines !== snapshot && JSON.stringify(current.lines) !== JSON.stringify(snapshot)) {
        return { lines: current.lines, result: false };
      }
      const lines = JSON.stringify(current.lines) === JSON.stringify(nextLines) ? current.lines : nextLines;
      return { lines, result: true };
    }), [mutateCart]);

  const openCart = useCallback(() => setIsOpen(true), []);
  const closeCart = useCallback(() => setIsOpen(false), []);

  const checkout = useCallback(() => {
    if (!lines.length) {
      return;
    }

    if (window.location.pathname !== "/checkout") {
      router.push("/checkout");
      return;
    }

    setIsOpen(true);
    window.dispatchEvent(new Event("karimoff-cart-checkout-request"));
  }, [lines, router]);

  const value = useMemo<CartContextValue>(
    () => ({
      lines,
      isOpen,
      totalItems,
      totalPrice,
      addAnimationKey,
      addItem,
      updateCustomization,
      increment,
      decrement,
      removeItem,
      clearCart,
      replaceCart,
      tryRepeatOrderInEmptyCart,
      applyCatalogUpdates,
      repeatOrderIssues,
      openCart,
      closeCart,
      checkout
    }),
    [addAnimationKey, addItem, applyCatalogUpdates, checkout, clearCart, closeCart, decrement, increment, isOpen, lines, openCart, removeItem, repeatOrderIssues, replaceCart, totalItems, totalPrice, tryRepeatOrderInEmptyCart, updateCustomization]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const context = useContext(CartContext);

  if (!context) {
    throw new Error("useCart must be used inside CartProvider");
  }

  return context;
}
