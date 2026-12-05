import { isWishKind } from "@/lib/kinds";
import type { Currency } from "@/lib/money";
import type { Checklist, ChecklistItem, Priority, SavingOperation, Wish, WishKind } from "@/types/wishlist";

export interface SharedSaving {
  id: string;
  date: number;
  amount: number;
  comment?: string;
}

/** One wish, without local collection, map position, or device photo ids. */
export interface SharedWish {
  title: string;
  kind: WishKind;
  price: number | null;
  currency: Currency;
  note: string;
  url: string;
  image: string | null;
  priceAuto: boolean;
  archived: boolean;
  completed: boolean;
  priority: Priority;
  savingsEnabled: boolean;
  targetAmount: number | null;
  savedAmount: number;
  deadline: string | null;
  savingsHistory: SharedSaving[];
  countries: string[];
  cities: string[];
  startDate: string | null;
  endDate: string | null;
  location: string;
  eventDate: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface SharedChecklistItem {
  id: string;
  text: string;
  note: string;
  done: boolean;
  order: number;
  createdAt: number;
  updatedAt: number;
}

/** One checklist and only its own items. */
export interface SharedChecklist {
  title: string;
  coverImage: string | null;
  createdAt: number;
  updatedAt: number;
  items: SharedChecklistItem[];
}

export type SharedPayload = SharedWish | SharedChecklist;

export function remoteImageUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith("idb:") || trimmed.startsWith("data:") || trimmed.startsWith("blob:")) return null;
  try {
    const url = new URL(trimmed);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function wishSharePayload(wish: Wish, image: string | null): SharedWish {
  const title = wish.title.trim().slice(0, 180);
  if (!title) throw new Error("У желания нет названия");
  const currency: Currency = wish.currency === "USD" || wish.currency === "EUR" ? wish.currency : "RUB";
  return {
    title,
    kind: isWishKind(wish.kind) ? wish.kind : "purchase",
    price: moneyOrNull(wish.price),
    currency,
    note: wish.note.trim().slice(0, 500),
    url: remoteImageUrl(wish.url) ?? "",
    image: remoteImageUrl(image),
    priceAuto: wish.priceAuto === true && wish.price != null,
    archived: wish.archived === true,
    completed: wish.completed === true,
    priority: priorityOf(wish.priority),
    savingsEnabled: wish.savingsEnabled === true,
    targetAmount: moneyOrNull(wish.targetAmount),
    savedAmount: Math.max(0, moneyOrNull(wish.savedAmount) ?? 0),
    deadline: dateOrNull(wish.deadline),
    savingsHistory: (Array.isArray(wish.savingsHistory) ? wish.savingsHistory : []).slice(0, 100).flatMap(savingOf),
    countries: words(wish.countries),
    cities: words(wish.cities),
    startDate: dateOrNull(wish.startDate),
    endDate: dateOrNull(wish.endDate),
    location: (wish.location || "").trim().slice(0, 200),
    eventDate: dateOrNull(wish.eventDate),
    createdAt: stamp(wish.createdAt),
    updatedAt: stamp(wish.updatedAt),
  };
}

export function checklistSharePayload(list: Checklist, allItems: ChecklistItem[], cover: string | null): SharedChecklist {
  const title = list.title.trim().slice(0, 80);
  if (!title) throw new Error("У списка нет названия");
  const items = allItems
    .filter((item) => item.checklistId === list.id)
    .slice()
    .sort((a, b) => a.order - b.order)
    .slice(0, 400)
    .map((item, index) => ({
      id: safeId(item.id),
      text: item.text.trim().slice(0, 240) || "Пункт",
      note: (item.note || "").trim().slice(0, 500),
      done: item.done === true,
      order: index,
      createdAt: stamp(item.createdAt),
      updatedAt: stamp(item.updatedAt),
    }));
  return {
    title,
    coverImage: remoteImageUrl(cover),
    createdAt: stamp(list.createdAt),
    updatedAt: stamp(list.updatedAt),
    items,
  };
}

export function isSharedWish(value: SharedPayload): value is SharedWish {
  return !("items" in value);
}

export function isSharedChecklist(value: SharedPayload): value is SharedChecklist {
  return "items" in value;
}

export function applySharedWish(local: Wish, shared: SharedWish): Wish {
  return {
    ...local,
    title: shared.title,
    kind: shared.kind,
    price: shared.price,
    currency: shared.currency,
    note: shared.note,
    url: shared.url,
    image: shared.image,
    priceAuto: shared.priceAuto,
    archived: shared.archived,
    completed: shared.completed,
    priority: shared.priority,
    savingsEnabled: shared.savingsEnabled,
    targetAmount: shared.targetAmount,
    savedAmount: shared.savedAmount,
    deadline: shared.deadline,
    savingsHistory: shared.savingsHistory.map((op) => ({
      id: op.id,
      date: op.date,
      amount: op.amount,
      comment: op.comment,
    })),
    countries: shared.countries,
    cities: shared.cities,
    startDate: shared.startDate,
    endDate: shared.endDate,
    location: shared.location,
    eventDate: shared.eventDate,
    updatedAt: shared.updatedAt,
    id: local.id,
    collectionId: local.collectionId,
    order: local.order,
    mapX: local.mapX ?? null,
    mapY: local.mapY ?? null,
  };
}

export function mergeChecklistItems(all: ChecklistItem[], checklistId: string, shared: SharedChecklistItem[]): ChecklistItem[] {
  const others = all.filter((item) => item.checklistId !== checklistId);
  const next = shared.map((item) => ({ ...item, checklistId }));
  return [...others, ...next];
}

export function localChangesSinceSync(localUpdatedAt: number, lastSyncedAt: number): boolean {
  return localUpdatedAt > lastSyncedAt;
}

export function attachMediaUrl(payload: SharedPayload, url: string): SharedPayload {
  if (isSharedChecklist(payload)) return { ...payload, coverImage: url };
  return { ...payload, image: url };
}

function priorityOf(value: Priority): Priority {
  if (value === "low" || value === "high" || value === "critical" || value === "medium") return value;
  return "medium";
}

function moneyOrNull(value: number | null): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100) / 100;
}

function dateOrNull(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim().slice(0, 40);
  return trimmed || null;
}

function stamp(value: number): number {
  return Number.isInteger(value) && value >= 0 ? value : Date.now();
}

function words(value: string[]): string[] {
  return (Array.isArray(value) ? value : [])
    .map((item) => item.trim().slice(0, 80))
    .filter((item) => item.length > 0)
    .slice(0, 40);
}

function savingOf(op: SavingOperation): SharedSaving[] {
  if (!op || typeof op.amount !== "number" || !Number.isFinite(op.amount) || op.amount <= 0) return [];
  const next: SharedSaving = {
    id: safeId(op.id),
    date: stamp(op.date),
    amount: Math.round(op.amount * 100) / 100,
  };
  const comment = op.comment?.trim().slice(0, 200);
  if (comment) next.comment = comment;
  return [next];
}

function safeId(value: string): string {
  const trimmed = value.trim();
  return /^[\w-]{1,80}$/.test(trimmed) ? trimmed : crypto.randomUUID();
}
