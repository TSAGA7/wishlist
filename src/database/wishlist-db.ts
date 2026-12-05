import Dexie, { type EntityTable } from "dexie";
import type { Currency } from "@/lib/money";
import { parseChecklistLines } from "@/lib/checklist-import";
import { isWishKind } from "@/lib/kinds";
import { normalizeSettings } from "@/lib/navigation";
import type { ShareEntityType, ShareRecord } from "@/types/share";
import {
  DEFAULT_DOCK_ORDER,
  type AppSettings,
  type Checklist,
  type ChecklistItem,
  type Collection,
  type DockTab,
  type ThemeMode,
  type Wish,
} from "@/types/wishlist";

export type { Checklist, ChecklistItem, Collection, Priority, SavingOperation, Wish, WishKind } from "@/types/wishlist";

interface MetaRow {
  key: string;
  name?: string;
  currency?: Currency;
  theme?: ThemeMode;
  dockOrder?: DockTab[];
  homeScreen?: DockTab;
  dockHidden?: DockTab[];
}

export interface PhotoRow {
  id: string;
  blob: Blob;
  mime: string;
  createdAt: number;
}

type WishlistDB = Dexie & {
  wishes: EntityTable<Wish, "id">;
  collections: EntityTable<Collection, "id">;
  meta: EntityTable<MetaRow, "key">;
  photos: EntityTable<PhotoRow, "id">;
  checklists: EntityTable<Checklist, "id">;
  checklistItems: EntityTable<ChecklistItem, "id">;
  shareRecords: EntityTable<ShareRecord, "id">;
};

let db: WishlistDB | null = null;

function database(): WishlistDB {
  if (typeof indexedDB === "undefined") {
    throw new Error("Хранилище недоступно в этом браузере");
  }
  if (!db) {
    const next = new Dexie("wishlist") as WishlistDB;
    next.version(1).stores({
      wishes: "id, order, updatedAt",
      meta: "key",
    });
    next
      .version(2)
      .stores({
        wishes: "id, order, updatedAt, kind, collectionId, priority, archived",
        collections: "id, order",
        meta: "key",
      })
      .upgrade(async (tx) => {
        const wishes = await tx.table("wishes").toArray();
        for (const w of wishes) {
          await tx.table("wishes").update(w.id, {
            kind: "purchase",
            collectionId: null,
            priority: "medium",
            targetAmount: null,
            savedAmount: 0,
            deadline: null,
            savingsHistory: [],
            countries: [],
            cities: [],
            startDate: null,
            endDate: null,
          });
        }
      });
    next
      .version(3)
      .stores({
        wishes: "id, order, updatedAt, kind, collectionId, priority, archived",
        collections: "id, order",
        meta: "key",
      })
      .upgrade(async (tx) => {
        const wishes = await tx.table("wishes").toArray();
        for (const w of wishes) {
          const row = w as Wish;
          if (row.mapX == null || row.mapY == null) {
            await tx.table("wishes").update(w.id, {
              mapX: row.mapX ?? null,
              mapY: row.mapY ?? null,
            });
          }
        }
      });
    next
      .version(4)
      .stores({
        wishes: "id, order, updatedAt, kind, collectionId, priority, archived, completed",
        collections: "id, order",
        meta: "key",
        photos: "id, createdAt",
      })
      .upgrade(async (tx) => {
        const wishes = await tx.table("wishes").toArray();
        for (const w of wishes) {
          const row = w as Partial<Wish> & { id: string };
          const kind = isWishKind(row.kind) ? row.kind : "purchase";
          const savedAmount = typeof row.savedAmount === "number" ? row.savedAmount : 0;
          const targetAmount =
            typeof row.targetAmount === "number" && Number.isFinite(row.targetAmount) ? row.targetAmount : null;
          const hasSavings =
            savedAmount > 0 ||
            targetAmount != null ||
            (Array.isArray(row.savingsHistory) && row.savingsHistory.length > 0) ||
            Boolean(row.deadline);
          await tx.table("wishes").update(row.id, {
            kind,
            completed: row.completed === true,
            savingsEnabled: row.savingsEnabled === true || hasSavings,
            location: typeof row.location === "string" ? row.location : "",
            eventDate: typeof row.eventDate === "string" ? row.eventDate : null,
          });
        }
        const settings = await tx.table("meta").get("settings");
        if (!settings) {
          const initial = normalizeSettings({ theme: "system", dockOrder: [...DEFAULT_DOCK_ORDER] });
          await tx.table("meta").put({
            key: "settings",
            theme: initial.theme,
            homeScreen: initial.homeScreen,
            dockOrder: initial.dockOrder,
            dockHidden: initial.dockHidden,
          });
        }
      });
    next.version(5).stores({
      wishes: "id, order, updatedAt, kind, collectionId, priority, archived, completed",
      collections: "id, order",
      meta: "key",
      photos: "id, createdAt",
      checklists: "id, order, updatedAt",
      checklistItems: "id, checklistId, order",
    });
    next.version(6).stores({
      wishes: "id, order, updatedAt, kind, collectionId, priority, archived, completed",
      collections: "id, order",
      meta: "key",
      photos: "id, createdAt",
      checklists: "id, order, updatedAt",
      checklistItems: "id, checklistId, order",
      shareRecords: "id, entityId, entityType",
    });
    db = next;
  }
  return db;
}

const DEFAULT_NAME = "Мои хотелки";

function normalizeWish(wish: Wish): Wish {
  const kind = isWishKind(wish.kind) ? wish.kind : "purchase";
  return {
    ...wish,
    kind,
    completed: wish.completed === true,
    savingsEnabled: wish.savingsEnabled === true,
    mapX: wish.mapX ?? null,
    mapY: wish.mapY ?? null,
    savingsHistory: Array.isArray(wish.savingsHistory) ? wish.savingsHistory : [],
    countries: Array.isArray(wish.countries) ? wish.countries : [],
    cities: Array.isArray(wish.cities) ? wish.cities : [],
    location: typeof wish.location === "string" ? wish.location : "",
    eventDate: typeof wish.eventDate === "string" ? wish.eventDate : null,
    savedAmount: Number.isFinite(wish.savedAmount) ? Math.max(0, wish.savedAmount) : 0,
  };
}

export async function loadWishlist(): Promise<{
  name: string;
  currency: Currency;
  wishes: Wish[];
  collections: Collection[];
  mapReady: boolean;
  settings: AppSettings;
}> {
  const store = database();
  const [wishesRaw, collections, profile, settingsRow] = await Promise.all([
    store.wishes.toArray(),
    store.collections.toArray(),
    store.meta.get("profile"),
    store.meta.get("settings"),
  ]);
  const wishes = wishesRaw.map(normalizeWish);
  wishes.sort((a, b) => a.order - b.order);
  collections.sort((a, b) => a.order - b.order);
  const currency = profile?.currency === "USD" || profile?.currency === "EUR" ? profile.currency : "RUB";
  const space = await store.meta.get("map-space");
  return {
    name: profile?.name?.trim() || DEFAULT_NAME,
    currency,
    wishes,
    collections,
    mapReady: space?.name === "percent-v1",
    settings: normalizeSettings({
      theme: settingsRow?.theme,
      homeScreen: settingsRow?.homeScreen,
      dockOrder: settingsRow?.dockOrder,
      dockHidden: settingsRow?.dockHidden,
    }),
  };
}

export async function saveProfile(patch: { name?: string; currency?: Currency }): Promise<void> {
  const store = database();
  const current = await store.meta.get("profile");
  await store.meta.put({
    key: "profile",
    name: patch.name?.trim() || current?.name || DEFAULT_NAME,
    currency: patch.currency ?? current?.currency ?? "RUB",
  });
}

export async function saveSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const store = database();
  const current = await store.meta.get("settings");
  const next = normalizeSettings({
    theme: patch.theme ?? current?.theme,
    homeScreen: patch.homeScreen ?? current?.homeScreen,
    dockOrder: patch.dockOrder ?? current?.dockOrder,
    dockHidden: patch.dockHidden ?? current?.dockHidden,
  });
  await store.meta.put({
    key: "settings",
    theme: next.theme,
    homeScreen: next.homeScreen,
    dockOrder: next.dockOrder,
    dockHidden: next.dockHidden,
  });
  return next;
}

export async function putWish(wish: Wish): Promise<void> {
  await database().wishes.put(normalizeWish(wish));
}

export async function removeWish(id: string): Promise<void> {
  const store = database();
  const wish = await store.wishes.get(id);
  await store.wishes.delete(id);
  if (wish?.image?.startsWith("idb:")) {
    await store.photos.delete(wish.image.slice(4)).catch(() => undefined);
  }
}

export async function putCollection(collection: Collection): Promise<void> {
  await database().collections.put(collection);
}

export async function removeCollection(id: string): Promise<void> {
  const store = database();
  await store.transaction("rw", store.wishes, store.collections, async () => {
    await store.collections.delete(id);
    const wishes = await store.wishes.where("collectionId").equals(id).toArray();
    for (const w of wishes) {
      await store.wishes.update(w.id, { collectionId: null });
    }
  });
}

export async function saveMapPositions(updates: Array<{ id: string; mapX: number; mapY: number }>): Promise<void> {
  if (!updates.length) return;
  const store = database();
  await store.transaction("rw", store.wishes, async () => {
    await Promise.all(updates.map((update) => store.wishes.update(update.id, { mapX: update.mapX, mapY: update.mapY })));
  });
}

export async function markMapSpace(): Promise<void> {
  await database().meta.put({ key: "map-space", name: "percent-v1" });
}

export async function saveWishOrders(pairs: { id: string; order: number }[]): Promise<void> {
  const store = database();
  await store.transaction("rw", store.wishes, async () => {
    await Promise.all(pairs.map((pair) => store.wishes.update(pair.id, { order: pair.order })));
  });
}

export async function saveChecklistHomeOrders(pairs: { id: string; homeOrder: number }[]): Promise<void> {
  const store = database();
  await store.transaction("rw", store.checklists, async () => {
    await Promise.all(pairs.map((pair) => store.checklists.update(pair.id, { homeOrder: pair.homeOrder })));
  });
}

export async function setChecklistOnHome(id: string, onHome: boolean): Promise<void> {
  const store = database();
  let homeOrder = 0;
  if (onHome) {
    const [wishes, lists] = await Promise.all([store.wishes.toArray(), store.checklists.toArray()]);
    const maxWish = wishes.reduce((max, wish) => Math.max(max, wish.order), -1);
    const maxList = lists.reduce((max, list) => Math.max(max, list.homeOrder ?? -1), -1);
    homeOrder = Math.max(maxWish, maxList) + 1;
  }
  await store.checklists.update(id, { onHome, homeOrder, updatedAt: Date.now() });
}

export async function saveOrder(ids: string[]): Promise<void> {
  const store = database();
  await store.transaction("rw", store.wishes, async () => {
    await Promise.all(ids.map((id, index) => store.wishes.update(id, { order: index })));
  });
}

export async function saveCollectionOrder(ids: string[]): Promise<void> {
  const store = database();
  await store.transaction("rw", store.collections, async () => {
    await Promise.all(ids.map((id, index) => store.collections.update(id, { order: index })));
  });
}

export async function putPhoto(blob: Blob, id = crypto.randomUUID()): Promise<string> {
  const store = database();
  await store.photos.put({
    id,
    blob,
    mime: blob.type || "image/jpeg",
    createdAt: Date.now(),
  });
  return `idb:${id}`;
}

export async function getPhotoBlob(ref: string): Promise<Blob | null> {
  if (!ref.startsWith("idb:")) return null;
  const row = await database().photos.get(ref.slice(4));
  return row?.blob ?? null;
}

export async function removePhoto(ref: string | null): Promise<void> {
  if (!ref?.startsWith("idb:")) return;
  await database().photos.delete(ref.slice(4)).catch(() => undefined);
}

export async function replaceWishlist(
  name: string | null,
  wishes: Wish[],
  collections: Collection[] = [],
): Promise<void> {
  const store = database();
  await store.transaction("rw", store.wishes, store.collections, store.meta, async () => {
    await store.wishes.clear();
    await store.collections.clear();
    if (wishes.length) await store.wishes.bulkAdd(wishes.map(normalizeWish));
    if (collections.length) await store.collections.bulkAdd(collections);
    if (name?.trim()) {
      const current = await store.meta.get("profile");
      await store.meta.put({
        key: "profile",
        name: name.trim(),
        currency: current?.currency ?? "RUB",
      });
    }
  });
}

export { DEFAULT_NAME };

export async function loadChecklists(): Promise<{ lists: Checklist[]; items: ChecklistItem[] }> {
  const store = database();
  const [lists, items] = await Promise.all([
    store.checklists.orderBy("order").toArray(),
    store.checklistItems.orderBy("order").toArray(),
  ]);
  return { lists, items };
}

export async function countChecklists(): Promise<number> {
  return database().checklists.count();
}

export async function createChecklist(title: string, rawItems: string, coverImage: string | null = null): Promise<string> {
  const store = database();
  const id = crypto.randomUUID();
  const now = Date.now();
  const lines = parseChecklistLines(rawItems);
  await store.transaction("rw", store.checklists, store.checklistItems, async () => {
    const order = await store.checklists.count();
    await store.checklists.add({
      id,
      title: title.trim().slice(0, 80),
      coverImage,
      order,
      createdAt: now,
      updatedAt: now,
    });
    if (lines.length) {
      await store.checklistItems.bulkAdd(
        lines.map((text, index) => ({
          id: crypto.randomUUID(),
          checklistId: id,
          text: text.slice(0, 240),
          note: "",
          done: false,
          order: index,
          createdAt: now,
          updatedAt: now,
        })),
      );
    }
  });
  return id;
}

export async function addChecklistItem(checklistId: string, text: string): Promise<void> {
  const trimmed = text.trim().slice(0, 240);
  if (!trimmed) return;
  const store = database();
  const now = Date.now();
  await store.transaction("rw", store.checklists, store.checklistItems, async () => {
    const existing = await store.checklistItems.where("checklistId").equals(checklistId).toArray();
    const order = existing.reduce((max, item) => Math.max(max, item.order), -1) + 1;
    await store.checklistItems.add({
      id: crypto.randomUUID(),
      checklistId,
      text: trimmed,
      note: "",
      done: false,
      order,
      createdAt: now,
      updatedAt: now,
    });
    await store.checklists.update(checklistId, { updatedAt: now });
  });
}

export async function toggleChecklistItem(id: string, done: boolean): Promise<void> {
  const store = database();
  const item = await store.checklistItems.get(id);
  if (!item) return;
  const now = Date.now();
  await store.transaction("rw", store.checklists, store.checklistItems, async () => {
    await store.checklistItems.update(id, { done, updatedAt: now });
    await store.checklists.update(item.checklistId, { updatedAt: now });
  });
}

export async function saveChecklistItemNote(id: string, note: string): Promise<void> {
  const store = database();
  const item = await store.checklistItems.get(id);
  if (!item) return;
  const now = Date.now();
  await store.transaction("rw", store.checklists, store.checklistItems, async () => {
    await store.checklistItems.update(id, { note: note.trim().slice(0, 500), updatedAt: now });
    await store.checklists.update(item.checklistId, { updatedAt: now });
  });
}

export async function renameChecklistItem(id: string, text: string): Promise<void> {
  const trimmed = text.trim().slice(0, 240);
  if (!trimmed) return;
  const store = database();
  const item = await store.checklistItems.get(id);
  if (!item) return;
  const now = Date.now();
  await store.transaction("rw", store.checklists, store.checklistItems, async () => {
    await store.checklistItems.update(id, { text: trimmed, updatedAt: now });
    await store.checklists.update(item.checklistId, { updatedAt: now });
  });
}

export async function removeChecklistItem(id: string): Promise<void> {
  const store = database();
  const item = await store.checklistItems.get(id);
  if (!item) return;
  await store.transaction("rw", store.checklists, store.checklistItems, async () => {
    await store.checklistItems.delete(id);
    await store.checklists.update(item.checklistId, { updatedAt: Date.now() });
  });
}

export async function updateChecklist(
  id: string,
  patch: { title?: string; coverImage?: string | null },
): Promise<void> {
  const store = database();
  const current = await store.checklists.get(id);
  if (!current) return;
  const title = patch.title !== undefined ? patch.title.trim().slice(0, 80) : current.title;
  if (!title) return;
  const next: Partial<Checklist> = { title, updatedAt: Date.now() };
  if (patch.coverImage !== undefined) next.coverImage = patch.coverImage;
  await store.checklists.update(id, next);
  const previous = current.coverImage;
  if (previous?.startsWith("idb:") && patch.coverImage !== undefined && patch.coverImage !== previous) {
    await removePhoto(previous);
  }
}

export async function removeChecklist(id: string): Promise<void> {
  const store = database();
  const current = await store.checklists.get(id);
  await store.transaction("rw", store.checklists, store.checklistItems, async () => {
    await store.checklistItems.where("checklistId").equals(id).delete();
    await store.checklists.delete(id);
  });
  if (current?.coverImage?.startsWith("idb:")) await removePhoto(current.coverImage);
}

export async function replaceChecklistContents(
  id: string,
  patch: { title: string; coverImage: string | null; updatedAt: number },
  items: Array<Omit<ChecklistItem, "checklistId">>,
): Promise<void> {
  const store = database();
  const current = await store.checklists.get(id);
  if (!current) return;
  const title = patch.title.trim().slice(0, 80);
  if (!title) return;
  await store.transaction("rw", store.checklists, store.checklistItems, async () => {
    await store.checklists.update(id, {
      title,
      coverImage: patch.coverImage,
      updatedAt: patch.updatedAt,
    });
    await store.checklistItems.where("checklistId").equals(id).delete();
    if (items.length) {
      await store.checklistItems.bulkAdd(
        items.map((item) => ({
          ...item,
          checklistId: id,
          text: item.text.trim().slice(0, 240),
          note: item.note.trim().slice(0, 500),
        })),
      );
    }
  });
  if (current.coverImage?.startsWith("idb:") && current.coverImage !== patch.coverImage) {
    await removePhoto(current.coverImage);
  }
}

export async function findActiveShare(entityType: ShareEntityType, entityId: string): Promise<ShareRecord | null> {
  const rows = await database().shareRecords.where("entityId").equals(entityId).toArray();
  const active = rows.filter((row) => row.entityType === entityType && row.revokedAt == null);
  active.sort((a, b) => b.createdAt - a.createdAt);
  return active[0] ?? null;
}

export async function putShareRecord(record: ShareRecord): Promise<void> {
  await database().shareRecords.put(record);
}

export async function markShareRevoked(id: string, revokedAt = Date.now()): Promise<void> {
  await database().shareRecords.update(id, { revokedAt });
}
