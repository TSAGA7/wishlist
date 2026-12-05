import {
  MAX_IMAGE_BYTES,
  MAX_JSON_BYTES,
  PayloadError,
  imageBytesMatch,
  normalizeImageType,
  parsePayload,
} from "./validate.ts";

export type EntityType = "wish" | "checklist";
export type Permission = "view" | "edit";

export interface ShareRow {
  id: string;
  token_hash: string;
  owner_key_hash: string;
  entity_type: EntityType;
  permission: Permission;
  payload_json: string;
  revision: number;
  created_at: number;
  updated_at: number;
  revoked_at: number | null;
}

export interface ShareDb {
  insert(row: ShareRow): Promise<void>;
  findByTokenHash(hash: string): Promise<ShareRow | null>;
  findById(id: string): Promise<ShareRow | null>;
  updatePayload(id: string, payload: string, revision: number, now: number): Promise<boolean>;
  revoke(id: string, now: number): Promise<void>;
}

export interface MediaBucket {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<{ bytes: Uint8Array; contentType: string } | null>;
  delete(key: string): Promise<void>;
}

export interface ShareDeps {
  db: ShareDb;
  media: MediaBucket;
}

const WRITE_LIMIT = 30;
const READ_LIMIT = 120;
const WINDOW_MS = 60_000;
const SECRET = /^[0-9a-f]{64}$/i;
const SHARE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const buckets = new Map<string, { reset: number; count: number }>();

export function resetRateLimits(): void {
  buckets.clear();
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return hex(new Uint8Array(digest));
}

function safeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) diff |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return diff === 0;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function corsHeaders(request: Request, allowedOrigins: string[]): Headers {
  const headers = new Headers({
    "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,X-Owner-Key",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  });
  const origin = request.headers.get("Origin") ?? "";
  if (origin && allowedOrigins.includes(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return headers;
}

function withCors(response: Response, headers: Headers): Response {
  const merged = new Headers(response.headers);
  headers.forEach((value, key) => merged.set(key, value));
  return new Response(response.body, { status: response.status, headers: merged });
}

function allow(request: Request, kind: "read" | "write"): boolean {
  const now = Date.now();
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  const key = `${kind}:${ip}`;
  const limit = kind === "read" ? READ_LIMIT : WRITE_LIMIT;
  const row = buckets.get(key);
  if (!row || now >= row.reset) {
    buckets.set(key, { reset: now + WINDOW_MS, count: 1 });
    pruneBuckets(now);
    return true;
  }
  if (row.count >= limit) return false;
  row.count += 1;
  return true;
}

function pruneBuckets(now: number): void {
  if (buckets.size < 2000) return;
  for (const [key, row] of buckets) {
    if (now >= row.reset) buckets.delete(key);
  }
}

function originAllowed(request: Request, allowedOrigins: string[], mutating: boolean): boolean {
  const origin = request.headers.get("Origin");
  if (!origin) return !mutating;
  return allowedOrigins.includes(origin);
}

function mediaKey(id: string): string {
  return `shares/${id}/image`;
}

async function ownerMatches(request: Request, row: ShareRow): Promise<boolean> {
  const key = request.headers.get("X-Owner-Key") ?? "";
  if (!SECRET.test(key)) return false;
  return safeEqual(await sha256Hex(key.toLowerCase()), row.owner_key_hash);
}

async function readJson(request: Request): Promise<unknown> {
  const declared = Number(request.headers.get("Content-Length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_JSON_BYTES) throw new PayloadError(413, "Слишком большой объект");
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_JSON_BYTES) throw new PayloadError(413, "Слишком большой объект");
  try {
    return JSON.parse(raw);
  } catch {
    throw new PayloadError(400, "Некорректный запрос");
  }
}

function snapshot(row: ShareRow, payload: unknown) {
  return {
    id: row.id,
    entityType: row.entity_type,
    permission: row.permission,
    payload,
    revision: row.revision,
    updatedAt: row.updated_at,
  };
}

async function route(request: Request, deps: ShareDeps, allowedOrigins: string[]): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  const mutating = request.method !== "GET" && request.method !== "HEAD";
  if (!originAllowed(request, allowedOrigins, mutating)) return json({ error: "Источник запроса не разрешён" }, 403);
  if (!allow(request, request.method === "GET" ? "read" : "write")) return json({ error: "Слишком много запросов" }, 429);

  const path = new URL(request.url).pathname.split("/").filter(Boolean);
  if (path[0] !== "api" || path[1] !== "shares") return json({ error: "Маршрут не найден" }, 404);

  if (request.method === "POST" && path.length === 2) return createShare(request, deps);
  if (path.length === 3 && request.method === "GET") return readShare(deps, path[2] ?? "");
  if (path.length === 3 && request.method === "PUT") return updateShare(request, deps, path[2] ?? "");
  if (path.length === 3 && request.method === "DELETE") return revokeShare(request, deps, path[2] ?? "");
  if (path.length === 4 && path[3] === "media" && request.method === "POST") return writeMedia(request, deps, path[2] ?? "");
  if (path.length === 4 && path[3] === "media" && request.method === "GET") return readMedia(deps, path[2] ?? "");
  return json({ error: "Маршрут не найден" }, 404);
}

async function createShare(request: Request, deps: ShareDeps): Promise<Response> {
  if (!jsonRequest(request)) return json({ error: "Ожидается JSON" }, 415);
  const body = await readJson(request);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Некорректные данные общего доступа" }, 400);
  const record = body as Record<string, unknown>;
  if (record.entityType !== "wish" && record.entityType !== "checklist") return json({ error: "Некорректный тип объекта" }, 400);
  if (record.permission !== "view" && record.permission !== "edit") return json({ error: "Некорректный уровень доступа" }, 400);
  if (typeof record.ownerKey !== "string" || !SECRET.test(record.ownerKey)) {
    return json({ error: "Некорректные данные общего доступа" }, 400);
  }
  const payload = parsePayload(record.entityType, record.payload);
  if (!payload) return json({ error: "Некорректные данные общего доступа" }, 400);
  const id = crypto.randomUUID();
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const now = Date.now();
  await deps.db.insert({
    id,
    token_hash: await sha256Hex(token),
    owner_key_hash: await sha256Hex(record.ownerKey.toLowerCase()),
    entity_type: record.entityType,
    permission: record.permission,
    payload_json: JSON.stringify(payload),
    revision: 1,
    created_at: now,
    updated_at: now,
    revoked_at: null,
  });
  return json({ id, token, permission: record.permission, revision: 1 }, 201);
}

async function readShare(deps: ShareDeps, token: string): Promise<Response> {
  const row = await rowByToken(deps, token);
  if (!row || row.revoked_at) return json({ error: "Ссылка недействительна или доступ отозван" }, 410);
  return json(snapshot(row, JSON.parse(row.payload_json)));
}

async function updateShare(request: Request, deps: ShareDeps, token: string): Promise<Response> {
  if (!jsonRequest(request)) return json({ error: "Ожидается JSON" }, 415);
  const row = await rowByToken(deps, token);
  if (!row || row.revoked_at) return json({ error: "Ссылка недействительна или доступ отозван" }, 410);
  const owner = await ownerMatches(request, row);
  if (!owner && row.permission !== "edit") return json({ error: "Доступ разрешает только просмотр" }, 403);
  const body = await readJson(request);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Некорректные данные" }, 400);
  const record = body as Record<string, unknown>;
  if (record.revision !== row.revision) return json({ error: "Конфликт версий" }, 409);
  const payload = parsePayload(row.entity_type, record.payload);
  if (!payload) return json({ error: "Некорректные данные" }, 400);
  const now = Date.now();
  const stored = JSON.stringify(payload);
  const saved = await deps.db.updatePayload(row.id, stored, row.revision, now);
  if (!saved) return json({ error: "Конфликт версий" }, 409);
  return json({
    id: row.id,
    entityType: row.entity_type,
    permission: row.permission,
    payload,
    revision: row.revision + 1,
    updatedAt: now,
  });
}

async function revokeShare(request: Request, deps: ShareDeps, id: string): Promise<Response> {
  if (!SHARE_ID.test(id)) return json({ error: "Ссылка не найдена" }, 404);
  const row = await deps.db.findById(id);
  if (!row) return json({ error: "Ссылка не найдена" }, 404);
  if (!(await ownerMatches(request, row))) return json({ error: "Нет прав владельца" }, 403);
  const now = Date.now();
  await deps.db.revoke(id, now);
  await deps.media.delete(mediaKey(row.id));
  return json({ ok: true });
}

async function writeMedia(request: Request, deps: ShareDeps, id: string): Promise<Response> {
  if (!SHARE_ID.test(id)) return json({ error: "Ссылка недействительна" }, 410);
  const row = await deps.db.findById(id);
  if (!row || row.revoked_at) return json({ error: "Ссылка недействительна" }, 410);
  if (!(await ownerMatches(request, row))) return json({ error: "Нет прав владельца" }, 403);
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return json({ error: "Нужно изображение" }, 400);
  const contentType = normalizeImageType(file.type);
  if (!contentType) return json({ error: "Нужно изображение JPEG, PNG, WEBP или GIF" }, 400);
  if (file.size > MAX_IMAGE_BYTES) return json({ error: "Изображение больше 5 МБ" }, 413);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength > MAX_IMAGE_BYTES) return json({ error: "Изображение больше 5 МБ" }, 413);
  if (!imageBytesMatch(contentType, bytes)) return json({ error: "Файл не похож на изображение" }, 400);
  await deps.media.put(mediaKey(row.id), bytes, contentType);
  return json({ ok: true });
}

async function readMedia(deps: ShareDeps, token: string): Promise<Response> {
  const row = await rowByToken(deps, token);
  if (!row || row.revoked_at) return new Response(null, { status: 404 });
  const object = await deps.media.get(mediaKey(row.id));
  if (!object) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(object.bytes), {
    headers: {
      "Content-Type": object.contentType,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function rowByToken(deps: ShareDeps, token: string): Promise<ShareRow | null> {
  if (!SECRET.test(token)) return null;
  return deps.db.findByTokenHash(await sha256Hex(token.toLowerCase()));
}

function jsonRequest(request: Request): boolean {
  const type = request.headers.get("Content-Type") ?? "";
  return type.toLowerCase().startsWith("application/json");
}

export async function handleShareRequest(request: Request, deps: ShareDeps, allowedOrigins: string[]): Promise<Response> {
  const headers = corsHeaders(request, allowedOrigins);
  try {
    return withCors(await route(request, deps, allowedOrigins), headers);
  } catch (error) {
    if (error instanceof PayloadError) return withCors(json({ error: error.message }, error.status), headers);
    return withCors(json({ error: "Внутренняя ошибка" }, 500), headers);
  }
}
