import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { buildBackup } from "./backup.ts";
import { mergeChecklistItems, remoteImageUrl, wishSharePayload, checklistSharePayload, localChangesSinceSync, applySharedWish } from "./share-payload.ts";
import { parsePayload } from "../../share-worker/src/validate.ts";
import type { Checklist, ChecklistItem, Collection, Wish } from "@/types/wishlist";

function wish(patch: Partial<Wish> & Pick<Wish, "id" | "title">): Wish {
  return {
    kind: "purchase",
    price: 100,
    currency: "RUB",
    note: "",
    url: "https://shop.example/coat",
    image: null,
    priceAuto: false,
    archived: false,
    completed: false,
    order: 1,
    collectionId: "collection-secret",
    priority: "medium",
    savingsEnabled: false,
    targetAmount: null,
    savedAmount: 0,
    deadline: null,
    savingsHistory: [],
    countries: [],
    cities: [],
    startDate: null,
    endDate: null,
    location: "",
    eventDate: null,
    mapX: 0.2,
    mapY: 0.4,
    createdAt: 10,
    updatedAt: 20,
    ...patch,
  };
}

const coat = wish({ id: "wish-coat", title: "Пальто" });
const neighbor = wish({ id: "wish-secret", title: "Секретный соседний подарок", collectionId: "other" });

describe("share payload", () => {
  it("создаёт снимок ровно одного желания", () => {
    const payload = wishSharePayload(coat, null);
    const json = JSON.stringify(payload);
    assert.equal(payload.title, "Пальто");
    assert.equal(json.includes(neighbor.title), false);
    assert.equal(json.includes("wish-secret"), false);
    assert.equal("collectionId" in payload, false);
    assert.equal("mapX" in payload, false);
    assert.ok(parsePayload("wish", payload));
  });

  it("не кладёт idb-ссылку в снимок", () => {
    const local = wish({ id: "wish-photo", title: "Лампа", image: "idb:photo-1" });
    const payload = wishSharePayload(local, remoteImageUrl(local.image));
    assert.equal(payload.image, null);
    assert.equal(JSON.stringify(payload).includes("idb:"), false);
    assert.equal(parsePayload("wish", { ...payload, image: "idb:photo-1" }), null);
  });

  it("берёт в чек-лист только его пункты", () => {
    const list: Checklist = { id: "list-1", title: "Сборы", order: 0, createdAt: 5, updatedAt: 6 };
    const other: Checklist = { id: "list-2", title: "Соседний список", order: 1, createdAt: 5, updatedAt: 6 };
    const items: ChecklistItem[] = [
      { id: "a", checklistId: "list-1", text: "Паспорт", note: "", done: false, order: 0, createdAt: 5, updatedAt: 6 },
      { id: "b", checklistId: "list-2", text: "Чужой пункт", note: "", done: false, order: 0, createdAt: 5, updatedAt: 6 },
    ];
    const payload = checklistSharePayload(list, items, "idb:cover");
    assert.equal(payload.coverImage, null);
    assert.deepEqual(payload.items.map((item) => item.text), ["Паспорт"]);
    assert.equal(JSON.stringify(payload).includes(other.title), false);
    assert.equal(JSON.stringify(payload).includes("Чужой пункт"), false);
    assert.equal(JSON.stringify(payload).includes("idb:"), false);
    assert.ok(parsePayload("checklist", payload));
  });

  it("применяет общую версию только к исходному желанию", () => {
    const shared = wishSharePayload(coat, "https://cdn.example/coat.jpg");
    const next = applySharedWish({ ...coat, title: "Старое" }, { ...shared, title: "Новое пальто" });
    assert.equal(next.id, coat.id);
    assert.equal(next.title, "Новое пальто");
    assert.equal(next.collectionId, "collection-secret");
    assert.equal(next.mapX, 0.2);
    assert.equal(neighbor.title, "Секретный соседний подарок");
  });

  it("не заменяет пункты другого чек-листа", () => {
    const all: ChecklistItem[] = [
      { id: "a", checklistId: "list-1", text: "Паспорт", note: "", done: false, order: 0, createdAt: 1, updatedAt: 1 },
      { id: "b", checklistId: "list-2", text: "Чужой пункт", note: "", done: true, order: 0, createdAt: 1, updatedAt: 1 },
    ];
    const merged = mergeChecklistItems(all, "list-1", [
      { id: "a", text: "Паспорт и билеты", note: "", done: true, order: 0, createdAt: 1, updatedAt: 2 },
    ]);
    assert.equal(merged.find((item) => item.checklistId === "list-2")?.text, "Чужой пункт");
    assert.equal(merged.find((item) => item.id === "a")?.text, "Паспорт и билеты");
  });

  it("не пишет секреты ссылки в резервную копию", () => {
    const token = "a".repeat(64);
    const ownerKey = "b".repeat(64);
    const backup = buildBackup("Мои хотелки", [coat], [] as Collection[]);
    const json = JSON.stringify(backup);
    assert.equal("shareRecords" in backup, false);
    assert.equal(json.includes(token), false);
    assert.equal(json.includes(ownerKey), false);
    assert.equal(json.includes("ownerKey"), false);
    const source = readFileSync(new URL("./backup.ts", import.meta.url), "utf8");
    assert.equal(source.includes("shareRecords"), false);
    const guest = readFileSync(new URL("../features/share/guest-share.tsx", import.meta.url), "utf8");
    assert.equal(guest.includes("wishlist-db"), false);
    assert.equal(guest.includes("loadWishlist"), false);
  });

  it("отличает локальные правки новее синхронизации", () => {
    assert.equal(localChangesSinceSync(20, 10), true);
    assert.equal(localChangesSinceSync(10, 10), false);
  });
});
