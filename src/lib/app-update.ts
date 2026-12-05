import { useSyncExternalStore } from "react";

/**
 * Same idea as My World / Fitapp: a new service worker installs and waits.
 * The open version keeps working until the user taps «Обновить».
 */
export type UpdateState = { kind: "none" } | { kind: "ready" };

let state: UpdateState = { kind: "none" };

try {
  if (sessionStorage.getItem("wishlist-update-preview") === "1") {
    sessionStorage.removeItem("wishlist-update-preview");
    state = { kind: "ready" };
  }
} catch {
  // Private mode can block sessionStorage. The real update prompt does not need it.
}
const listeners = new Set<() => void>();

function setState(next: UpdateState) {
  state = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useUpdate(): UpdateState {
  return useSyncExternalStore(subscribe, () => state);
}

let registration: ServiceWorkerRegistration | null = null;
let reloadArmed = false;
let started = false;

function reloadOnce() {
  if (reloadArmed) return;
  reloadArmed = true;
  window.location.reload();
}

const armed = new WeakSet<ServiceWorker>();

function arm(worker: ServiceWorker | null) {
  if (!worker || armed.has(worker)) return;
  armed.add(worker);
  const ready = () => {
    if (worker.state === "installed" && navigator.serviceWorker.controller) setState({ kind: "ready" });
  };
  ready();
  worker.addEventListener("statechange", ready);
}

function watch(reg: ServiceWorkerRegistration) {
  registration = reg;
  arm(reg.installing);
  arm(reg.waiting);
  reg.addEventListener("updatefound", () => arm(reg.installing));
}

export function startUpdates(): void {
  if (started || !("serviceWorker" in navigator)) return;
  started = true;
  const swUrl = `${import.meta.env.BASE_URL}sw.js`;
  navigator.serviceWorker.addEventListener("controllerchange", reloadOnce);

  const register = () => {
    navigator.serviceWorker
      .register(swUrl, { scope: import.meta.env.BASE_URL || "./", updateViaCache: "none" })
      .then((reg) => {
        watch(reg);
        return reg.update().then(() => {
          arm(reg.installing);
          arm(reg.waiting);
        });
      })
      .catch(() => undefined);
  };

  // Defer registration so first paint is not blocked by SW setup.
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });

  const check = () => {
    const reg = registration;
    if (!reg) return;
    void reg.update().then(() => {
      arm(reg.installing);
      arm(reg.waiting);
    }).catch(() => undefined);
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") check();
  });
  window.setInterval(check, 30 * 60_000);
}

/** The waiting worker takes over and the page reloads. Data in IndexedDB stays. */
export function applyUpdate(): void {
  const waiting = registration?.waiting;
  if (waiting) {
    waiting.postMessage("skip-waiting");
    window.setTimeout(reloadOnce, 4000);
    return;
  }
  reloadOnce();
}

export function dismissUpdate(): void {
  setState({ kind: "none" });
}

/** Settings button: look for a build on the server, then apply it or say we are current. */
export async function checkForUpdate(): Promise<"ready" | "current" | "unsupported"> {
  if (!("serviceWorker" in navigator)) return "unsupported";
  const reg = registration ?? (await navigator.serviceWorker.getRegistration()) ?? null;
  registration = reg;
  if (!reg) return "unsupported";
  await reg.update().catch(() => undefined);
  arm(reg.installing);
  arm(reg.waiting);
  if (reg.waiting && navigator.serviceWorker.controller) {
    setState({ kind: "ready" });
    return "ready";
  }
  return "current";
}
