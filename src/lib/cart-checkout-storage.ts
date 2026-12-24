const CART_STORAGE_KEY = "karimoff_cart";
const CHECKOUT_ATTEMPT_STORAGE_KEY = "karimoff_checkout_attempt_v1";

export async function withCartStorageLock<T>(mutate: () => T): Promise<T> {
  // Every writer reads and writes inside the same origin-wide lock. The fallback still
  // reads current storage immediately before writing on browsers without Web Locks.
  const locks = window.navigator?.locks;
  return locks ? locks.request(CART_STORAGE_KEY, mutate) : mutate();
}

type CheckoutAttempt = {
  cartPayload: string;
  cartSnapshot: string;
  createdAt: number;
  idempotencyKey: string;
  paymentId: string | null;
};

function readAttempt(): CheckoutAttempt | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(CHECKOUT_ATTEMPT_STORAGE_KEY);
    if (!raw) return null;
    const attempt = JSON.parse(raw) as Partial<CheckoutAttempt>;
    if (
      typeof attempt.cartPayload !== "string" ||
      typeof attempt.cartSnapshot !== "string" ||
      typeof attempt.createdAt !== "number" ||
      typeof attempt.idempotencyKey !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(attempt.idempotencyKey) ||
      (attempt.paymentId !== null &&
        (typeof attempt.paymentId !== "string" || !/^[0-9a-f-]{36}$/i.test(attempt.paymentId)))
    ) {
      return null;
    }
    return attempt as CheckoutAttempt;
  } catch {
    return null;
  }
}

function writeAttempt(attempt: CheckoutAttempt) {
  window.sessionStorage.setItem(CHECKOUT_ATTEMPT_STORAGE_KEY, JSON.stringify(attempt));
}

export function getOrCreateCheckoutRequestId(cartPayload: string) {
  const existing = readAttempt();
  if (
    existing &&
    existing.cartPayload === cartPayload
  ) {
    return existing.idempotencyKey;
  }

  const idempotencyKey = crypto.randomUUID();
  writeAttempt({
    cartPayload,
    cartSnapshot: window.localStorage.getItem(CART_STORAGE_KEY) ?? "[]",
    createdAt: Date.now(),
    idempotencyKey,
    paymentId: null
  });
  return idempotencyKey;
}

export function rememberCheckoutPayment(params: {
  cartPayload: string;
  idempotencyKey: string;
  paymentId: string;
}) {
  const existing = readAttempt();
  // Preserve the submitted snapshot even if the cart changed while the provider was responding.
  // Missing storage must not turn an unknown submission into permission to clear today's cart.
  const submitted = existing?.idempotencyKey === params.idempotencyKey ? existing : null;
  writeAttempt({
    cartPayload: submitted?.cartPayload ?? params.cartPayload,
    cartSnapshot: submitted?.cartSnapshot ?? "unavailable-submission-snapshot",
    createdAt: submitted?.createdAt ?? Date.now(),
    idempotencyKey: params.idempotencyKey,
    paymentId: params.paymentId
  });
}

function cartContents(snapshot: string) {
  try {
    const lines: unknown = JSON.parse(snapshot);
    if (!Array.isArray(lines) || !lines.every(line => typeof line?.lineId === "string" && Number.isInteger(line?.quantity))) return null;
    return JSON.stringify(lines.map(line => [line.lineId, line.quantity]));
  } catch {
    return null;
  }
}

export function finishVerifiedCheckoutPayment(paymentId: string) {
  if (typeof window === "undefined") return false;
  const attempt = readAttempt();
  if (!attempt || attempt.paymentId !== paymentId) return false;

  const currentCart = window.localStorage.getItem(CART_STORAGE_KEY) ?? "[]";
  const submittedContents = cartContents(attempt.cartSnapshot);
  // Repricing updates catalog details in the stored cart while leaving the order's selections intact.
  const shouldClear = currentCart === attempt.cartSnapshot
    || (submittedContents !== null && submittedContents === cartContents(currentCart));
  if (shouldClear) window.localStorage.removeItem(CART_STORAGE_KEY);
  window.sessionStorage.removeItem(CHECKOUT_ATTEMPT_STORAGE_KEY);
  window.dispatchEvent(new CustomEvent("karimoff-cart-clear-after-payment", {
    detail: { clear: shouldClear, paymentId }
  }));
  return shouldClear;
}

export function releaseCheckoutPayment(paymentId: string) {
  if (typeof window === "undefined") return;
  const attempt = readAttempt();
  if (attempt?.paymentId === paymentId) {
    window.sessionStorage.removeItem(CHECKOUT_ATTEMPT_STORAGE_KEY);
  }
}

export { CART_STORAGE_KEY };
