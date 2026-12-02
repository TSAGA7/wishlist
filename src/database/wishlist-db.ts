import Dexie, { type EntityTable } from "dexie";
import type { Currency } from "@/lib/money";
import { isWishKind } from "@/lib/kinds";
import { normalizeSettings } from "@/lib/navigation";
import {
  DEFAULT_DOCK_ORDER,
  type AppSettings,
  type Collection,
  type DockTab,
  type ThemeMode,
  type Wish,
} from "@/types/wishlist";

export type { Collection, Priority, SavingOperation, Wish, WishKind } from "@/types/wishlist";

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
  /** True after the background has been removed, or the file was already transparent. */
  cutout?: boolean;
}

type WishlistDB = Dexie & {
  wishes: EntityTable<Wish, "id">;
  collections: EntityTable<Collection, "id">;
  meta: EntityTable<MetaRow, "key">;
  photos: EntityTable<PhotoRow, "id">;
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

export async function getPhoto(ref: string): Promise<PhotoRow | null> {
  if (!ref.startsWith("idb:")) return null;
  return (await database().photos.get(ref.slice(4))) ?? null;
}

export async function getPhotoBlob(ref: string): Promise<Blob | null> {
  const row = await getPhoto(ref);
  return row?.blob ?? null;
}

/** Replaces pixels in place. The `idb:` id stays, so wishes keep pointing at the same photo. */
export async function replacePhoto(ref: string, blob: Blob, cutout: boolean): Promise<boolean> {
  if (!ref.startsWith("idb:")) return false;
  const store = database();
  const row = await store.photos.get(ref.slice(4));
  if (!row) return false;
  await store.photos.put({
    ...row,
    blob,
    mime: blob.type || row.mime || "image/png",
    cutout,
  });
  return true;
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
