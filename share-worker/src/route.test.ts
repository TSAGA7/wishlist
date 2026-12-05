import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, it } from "node:test";
import { handleShareRequest, resetRateLimits, type MediaBucket, type ShareDb, type ShareDeps, type ShareRow } from "./route.ts";
import { parseAllowedOrigins } from "./validate.ts";

const ORIGINS = ["https://tsaga7.github.io", "http://localhost:5173", "http://127.0.0.1:5173"];

class MemoryDb implements ShareDb {
  rows: ShareRow[] = [];
  async insert(row: ShareRow) {
    if (this.rows.some((item) => item.id === row.id || item.token_hash === row.token_hash)) throw new Error("constraint");
    this.rows.push({ ...row });
  }
  async findByTokenHash(hash: string) {
    const row = this.rows.find((item) => item.token_hash === hash);
    return row ? { ...row } : null;
  }
  async findById(id: string) {
    const row = this.rows.find((item) => item.id === id);
    return row ? { ...row } : null;
  }
  async updatePayload(id: string, payload: string, revision: number, now: number) {
    const row = this.rows.find((item) => item.id === id && item.revision === revision && item.revoked_at == null);
    if (!row) return false;
    row.payload_json = payload;
    row.revision += 1;
    row.updated_at = now;
    return true;
  }
  async revoke(id: string, now: number) {
    const row = this.rows.find((item) => item.id === id);
    if (!row) return;
    row.revoked_at = now;
    row.updated_at = now;
  }
}

class MemoryMedia implements MediaBucket {
  files = new Map<string, { bytes: Uint8Array; contentType: string }>();
  async put(key: string, bytes: Uint8Array, contentType: string) {
    this.files.set(key, { bytes, contentType });
  }
  async get(key: string) {
    const file = this.files.get(key);
    return file ? { bytes: file.bytes, contentType: file.contentType } : null;
  }
  async delete(key: string) {
    this.files.delete(key);
  }
}

function deps(): ShareDeps & { db: MemoryDb; media: MemoryMedia } {
  return { db: new MemoryDb(), media: new MemoryMedia() };
}

function wish(title: string) {
  return {
    title,
    kind: "purchase",
    price: 100,
    currency: "RUB",
    note: "",
    url: "",
    image: null,
    priceAuto: false,
    archived: false,
    completed: false,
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
    createdAt: 1,
    updatedAt: 1,
  };
}

function checklist(title: string, item: string) {
  return {
    title,
    coverImage: null,
    createdAt: 1,
    updatedAt: 1,
    items: [{ id: "item-1", text: item, note: "", done: false, order: 0, createdAt: 1, updatedAt: 1 }],
  };
}

async function call(
  store: ShareDeps,
  method: string,
  path: string,
  options: { json?: unknown; ownerKey?: string; ip?: string; origin?: string | null; form?: FormData } = {},
) {
  const headers = new Headers();
  if (options.origin !== null) headers.set("origin", options.origin ?? ORIGINS[0]!);
  headers.set("cf-connecting-ip", options.ip ?? "203.0.113.10");
  if (options.ownerKey) headers.set("x-owner-key", options.ownerKey);
  let body: BodyInit | undefined;
  if (options.form) body = options.form;
  else if (options.json !== undefined) {
    headers.set("content-type", "application/json");
    body = JSON.stringify(options.json);
  }
  return handleShareRequest(new Request(`https://share.example${path}`, { method, headers, body }), store, ORIGINS);
}

beforeEach(() => resetRateLimits());

describe("share worker", () => {
  it("stores one wish and one checklist without the neighboring payload", async () => {
    const store = deps();
    const ownerKey = "a".repeat(64);
    const wishResponse = await call(store, "POST", "/api/shares", {
      ip: "203.0.113.1",
      json: { entityType: "wish", permission: "view", ownerKey, payload: wish("Пальто") },
    });
    const listResponse = await call(store, "POST", "/api/shares", {
      ip: "203.0.113.2",
      json: { entityType: "checklist", permission: "edit", ownerKey, payload: checklist("Сборы", "Паспорт") },
    });
    assert.equal(wishResponse.status, 201);
    assert.equal(listResponse.status, 201);
    const wishCreated = (await wishResponse.json()) as { token: string; ownerKey?: string };
    const listCreated = (await listResponse.json()) as { token: string };
    assert.equal(wishCreated.ownerKey, undefined);
    const wishBody = await (await call(store, "GET", `/api/shares/${wishCreated.token}`, { ip: "203.0.113.3" })).json();
    const listBody = await (await call(store, "GET", `/api/shares/${listCreated.token}`, { ip: "203.0.113.4" })).json();
    assert.equal(wishBody.payload.title, "Пальто");
    assert.equal(JSON.stringify(wishBody).includes("Паспорт"), false);
    assert.equal(listBody.payload.items[0].text, "Паспорт");
    assert.equal(JSON.stringify(listBody).includes("Пальто"), false);
    const stored = JSON.stringify(store.db.rows);
    assert.equal(stored.includes(ownerKey), false);
    assert.equal(stored.includes(wishCreated.token), false);
  });

  it("rejects a view put and accepts an edit put", async () => {
    const store = deps();
    const ownerKey = "c".repeat(64);
    const view = (await (
      await call(store, "POST", "/api/shares", {
        ip: "203.0.113.11",
        json: { entityType: "wish", permission: "view", ownerKey, payload: wish("Книга") },
      })
    ).json()) as { token: string };
    const forbidden = await call(store, "PUT", `/api/shares/${view.token}`, {
      ip: "203.0.113.12",
      json: { revision: 1, payload: wish("Чужая правка") },
    });
    assert.equal(forbidden.status, 403);
    const ownerUpdate = await call(store, "PUT", `/api/shares/${view.token}`, {
      ip: "203.0.113.13",
      ownerKey,
      json: { revision: 1, payload: wish("Книга с полки") },
    });
    assert.equal(ownerUpdate.status, 200);

    const edit = (await (
      await call(store, "POST", "/api/shares", {
        ip: "203.0.113.14",
        json: { entityType: "wish", permission: "edit", ownerKey, payload: wish("Кружка") },
      })
    ).json()) as { token: string };
    const guest = await call(store, "PUT", `/api/shares/${edit.token}`, {
      ip: "203.0.113.15",
      json: { revision: 1, payload: wish("Кружка гостя") },
    });
    assert.equal(guest.status, 200);
    assert.equal(((await guest.json()) as { payload: { title: string } }).payload.title, "Кружка гостя");
  });

  it("refuses revoke with the wrong owner key and closes get and media afterwards", async () => {
    const store = deps();
    const ownerKey = "d".repeat(64);
    const created = (await (
      await call(store, "POST", "/api/shares", {
        ip: "203.0.113.21",
        json: { entityType: "wish", permission: "view", ownerKey, payload: wish("Ваза") },
      })
    ).json()) as { id: string; token: string };
    const denied = await call(store, "DELETE", `/api/shares/${created.id}`, { ip: "203.0.113.22", ownerKey: "e".repeat(64) });
    assert.equal(denied.status, 403);
    assert.equal((await call(store, "GET", `/api/shares/${created.token}`, { ip: "203.0.113.23" })).status, 200);

    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const form = new FormData();
    form.set("file", new File([jpeg], "photo.jpg", { type: "image/jpeg" }));
    assert.equal((await call(store, "POST", `/api/shares/${created.id}/media`, { ip: "203.0.113.24", ownerKey, form })).status, 200);
    assert.equal((await call(store, "GET", `/api/shares/${created.token}/media`, { ip: "203.0.113.25" })).status, 200);

    assert.equal((await call(store, "DELETE", `/api/shares/${created.id}`, { ip: "203.0.113.26", ownerKey })).status, 200);
    assert.equal((await call(store, "GET", `/api/shares/${created.token}`, { ip: "203.0.113.27" })).status, 410);
    assert.equal((await call(store, "GET", `/api/shares/${created.token}/media`, { ip: "203.0.113.28" })).status, 404);
    assert.equal(store.media.files.size, 0);
  });

  it("returns 409 and keeps the current payload when revision is stale", async () => {
    const store = deps();
    const ownerKey = "f".repeat(64);
    const created = (await (
      await call(store, "POST", "/api/shares", {
        ip: "203.0.113.31",
        json: { entityType: "wish", permission: "edit", ownerKey, payload: wish("Лампа") },
      })
    ).json()) as { token: string };
    const saved = await call(store, "PUT", `/api/shares/${created.token}`, {
      ip: "203.0.113.32",
      json: { revision: 1, payload: wish("Лампа новая") },
    });
    assert.equal(saved.status, 200);
    const conflict = await call(store, "PUT", `/api/shares/${created.token}`, {
      ip: "203.0.113.33",
      json: { revision: 1, payload: wish("Лампа чужая") },
    });
    assert.equal(conflict.status, 409);
    const current = (await (await call(store, "GET", `/api/shares/${created.token}`, { ip: "203.0.113.34" })).json()) as {
      payload: { title: string };
      revision: number;
    };
    assert.equal(current.payload.title, "Лампа новая");
    assert.equal(current.revision, 2);
  });

  it("rejects extra wishlist fields, idb images, and foreign origins", async () => {
    const store = deps();
    const ownerKey = "1".repeat(64);
    const extra = await call(store, "POST", "/api/shares", {
      ip: "203.0.113.41",
      json: { entityType: "wish", permission: "view", ownerKey, payload: { ...wish("Стул"), wishes: [wish("Чужое")] } },
    });
    assert.equal(extra.status, 400);
    const localPhoto = await call(store, "POST", "/api/shares", {
      ip: "203.0.113.42",
      json: { entityType: "wish", permission: "view", ownerKey, payload: { ...wish("Торшер"), image: "idb:photo-9" } },
    });
    assert.equal(localPhoto.status, 400);
    const foreign = await call(store, "POST", "/api/shares", {
      ip: "203.0.113.43",
      origin: "https://evil.example",
      json: { entityType: "wish", permission: "view", ownerKey, payload: wish("Стол") },
    });
    assert.equal(foreign.status, 403);
    assert.equal(foreign.headers.get("access-control-allow-origin"), null);
    assert.equal(store.db.rows.length, 0);
  });

  it("limits a burst of creates from one address", async () => {
    const store = deps();
    let last = 0;
    for (let index = 0; index < 31; index += 1) {
      const response = await call(store, "POST", "/api/shares", {
        ip: "203.0.113.50",
        json: { entityType: "wish", permission: "view", ownerKey: "9".repeat(64), payload: wish(`Вещь ${index}`) },
      });
      last = response.status;
    }
    assert.equal(last, 429);
  });

  it("does not log secrets and does not allow a wildcard origin", () => {
    const route = readFileSync(new URL("./route.ts", import.meta.url), "utf8");
    const entry = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
    const config = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
    assert.equal(route.includes("console."), false);
    assert.equal(entry.includes("console."), false);
    assert.equal(config.includes("*"), false);
    assert.equal(config.includes("https://tsaga7.github.io"), true);
    assert.deepEqual(parseAllowedOrigins("*,https://tsaga7.github.io,https://*.example.com"), ["https://tsaga7.github.io"]);
  });
});
