import { buildShareUrl } from "@/lib/share-link";
import type { ShareEntityType, SharePermission } from "@/types/share";

export class ShareApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ShareApiError";
    this.status = status;
  }
}

export interface SharedResource<T> {
  id: string;
  entityType: ShareEntityType;
  permission: SharePermission;
  payload: T;
  revision: number;
  updatedAt: number;
}

function apiBase(): string {
  return String(import.meta.env.VITE_SHARE_API_URL ?? "").replace(/\/+$/, "");
}

export function shareApiConfigured(): boolean {
  return apiBase().length > 0;
}

export function shareMediaUrl(token: string): string {
  return `${apiBase()}/api/shares/${encodeURIComponent(token)}/media`;
}

function apiUrl(path: string): string {
  const base = apiBase();
  if (!base) throw new ShareApiError(0, "Не настроен сервер общего доступа");
  return `${base}${path}`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiUrl(path), {
      ...init,
      cache: "no-store",
      credentials: "omit",
      headers: {
        ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
        ...init?.headers,
      },
    });
  } catch {
    throw new ShareApiError(0, "Нет соединения с сервером общего доступа");
  }
  const body = (await response.json().catch(() => ({}))) as { error?: string } & T;
  if (!response.ok) {
    if (response.status === 409) throw new ShareApiError(409, "Объект изменился на другом устройстве. Обновите данные.");
    if (response.status === 404 || response.status === 410) {
      throw new ShareApiError(response.status, "Общий доступ недействителен или отозван");
    }
    if (response.status === 403) throw new ShareApiError(403, "Недостаточно прав");
    throw new ShareApiError(response.status, body.error || "Не удалось выполнить действие");
  }
  return body;
}

function randomSecret(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function createShare<T>(args: { entityType: ShareEntityType; permission: SharePermission; payload: T }) {
  const ownerKey = randomSecret();
  const created = await request<{ id: string; token: string; permission: SharePermission; revision: number }>("/api/shares", {
    method: "POST",
    body: JSON.stringify({ ...args, ownerKey }),
  });
  return { ...created, ownerKey };
}

export function getSharedResource<T>(token: string) {
  return request<SharedResource<T>>(`/api/shares/${encodeURIComponent(token)}`);
}

export function updateSharedResource<T>(token: string, payload: T, revision: number, ownerKey?: string) {
  return request<SharedResource<T>>(`/api/shares/${encodeURIComponent(token)}`, {
    method: "PUT",
    headers: ownerKey ? { "X-Owner-Key": ownerKey } : {},
    body: JSON.stringify({ payload, revision }),
  });
}

export function revokeShare(id: string, ownerKey: string) {
  return request<{ ok: true }>(`/api/shares/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { "X-Owner-Key": ownerKey },
  });
}

export function uploadShareImage(id: string, ownerKey: string, blob: Blob) {
  const form = new FormData();
  const type = blob.type || "image/jpeg";
  form.set("file", new File([blob], "shared-image", { type }), "shared-image");
  return request<{ ok: true }>(`/api/shares/${encodeURIComponent(id)}/media`, {
    method: "POST",
    headers: { "X-Owner-Key": ownerKey },
    body: form,
  });
}

export async function sendShareLink(token: string, title: string) {
  const url = buildShareUrl(token, window.location.href);
  if (navigator.share) {
    await navigator.share({ title, text: `Общий доступ к «${title}»`, url });
    return "shared" as const;
  }
  await navigator.clipboard.writeText(url);
  return "copied" as const;
}
