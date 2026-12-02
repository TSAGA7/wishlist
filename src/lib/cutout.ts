import { getPhoto, replacePhoto } from "@/database/wishlist-db";
import { isLocalPhotoRef } from "@/services/paths";

/**
 * Background removal runs on the device.
 *
 * GitHub does not host an endpoint that accepts a photo and returns a cutout.
 * Uploading wishlist photos into the public repository would publish them.
 * The weights come from the open-source project github.com/imgly/background-removal-js
 * (CDN of that package). The photo itself never leaves IndexedDB.
 */

export type CutoutPhase = "idle" | "fetch" | "cut" | "failed";

export interface CutoutView {
  phase: CutoutPhase;
  label: string | null;
}

const IDLE: CutoutView = { phase: "idle", label: null };

type RemoveBackground = (
  image: Blob,
  config?: {
    model?: "small";
    device?: "cpu";
    proxyToWorker?: boolean;
    output?: { format: "image/png"; quality: number };
    progress?: (key: string, current: number, total: number) => void;
  },
) => Promise<Blob>;

const views = new Map<string, CutoutView>();
const revisions = new Map<string, number>();
const queued = new Set<string>();
const failed = new Set<string>();
const tokens = new Map<string, number>();
const queue: string[] = [];
const progressListeners = new Set<() => void>();
const revisionListeners = new Set<(ref: string) => void>();

let pumping = false;
let engine: Promise<RemoveBackground> | null = null;
let lastProgressNotify = 0;

export function cutoutView(ref: string | null | undefined): CutoutView {
  if (!ref) return IDLE;
  return views.get(ref) ?? IDLE;
}

export function cutoutRevision(ref: string | null | undefined): number {
  if (!ref) return 0;
  return revisions.get(ref) ?? 0;
}

export function subscribeCutoutProgress(listener: () => void): () => void {
  progressListeners.add(listener);
  return () => progressListeners.delete(listener);
}

export function subscribeCutoutRevision(listener: (ref: string) => void): () => void {
  revisionListeners.add(listener);
  return () => revisionListeners.delete(listener);
}

export function retryCutout(ref: string): void {
  if (!isLocalPhotoRef(ref)) return;
  failed.delete(ref);
  enqueueCutout(ref);
}

/** Starts a cutout for a local photo. Safe to call again: a running job is not duplicated. */
export async function ensureCutout(ref: string | null | undefined): Promise<void> {
  if (!isLocalPhotoRef(ref) || queued.has(ref) || failed.has(ref)) return;
  const row = await getPhoto(ref);
  if (!row || row.cutout) return;
  if (await looksTransparent(row.blob)) {
    const saved = await replacePhoto(ref, row.blob, true);
    if (saved) bump(ref);
    return;
  }
  enqueueCutout(ref);
}

export function enqueueCutout(ref: string): void {
  if (!isLocalPhotoRef(ref) || failed.has(ref)) return;
  const token = (tokens.get(ref) ?? 0) + 1;
  tokens.set(ref, token);
  queued.add(ref);
  if (!queue.includes(ref)) queue.push(ref);
  setView(ref, { phase: "cut", label: "Убираем фон…" });
  void pump();
}

function setView(ref: string, view: CutoutView, force = false): void {
  views.set(ref, view);
  const now = Date.now();
  if (!force && now - lastProgressNotify < 180) return;
  lastProgressNotify = now;
  for (const listener of progressListeners) listener();
}

function bump(ref: string): void {
  revisions.set(ref, (revisions.get(ref) ?? 0) + 1);
  views.set(ref, IDLE);
  for (const listener of revisionListeners) listener(ref);
  for (const listener of progressListeners) listener();
}

async function pump(): Promise<void> {
  if (pumping) return;
  pumping = true;
  try {
    while (queue.length) {
      const ref = queue.shift();
      if (!ref) continue;
      await runOne(ref);
    }
  } finally {
    pumping = false;
    if (queue.length) void pump();
  }
}

async function runOne(ref: string): Promise<void> {
  const token = tokens.get(ref);
  try {
    const row = await getPhoto(ref);
    if (!row || tokens.get(ref) !== token) return;
    if (row.cutout || (await looksTransparent(row.blob))) {
      if (tokens.get(ref) !== token) return;
      await replacePhoto(ref, row.blob, true);
      if (tokens.get(ref) === token) bump(ref);
      return;
    }
    setView(ref, { phase: "fetch", label: "Скачиваем модель…" }, true);
    const removeBackground = await loadEngine();
    const input = await shrink(row.blob, 1024);
    if (tokens.get(ref) !== token) return;
    const result = await removeBackground(input, {
      model: "small",
      device: "cpu",
      proxyToWorker: false,
      output: { format: "image/png", quality: 0.8 },
      progress: (key, current, total) => {
        const fetching = key.startsWith("fetch");
        const percent = total > 0 ? Math.round((current / total) * 100) : null;
        setView(ref, {
          phase: fetching ? "fetch" : "cut",
          label: fetching
            ? percent == null
              ? "Скачиваем модель…"
              : `Скачиваем модель ${percent}%`
            : "Убираем фон…",
        });
      },
    });
    if (tokens.get(ref) !== token) return;
    const cleaned = await cleanCutout(result);
    if (!(cleaned instanceof Blob) || cleaned.size < 32 || !(await looksTransparent(cleaned))) {
      throw new Error("empty-mask");
    }
    const stillThere = await getPhoto(ref);
    if (!stillThere || tokens.get(ref) !== token) return;
    const saved = await replacePhoto(ref, cleaned, true);
    if (!saved || tokens.get(ref) !== token) return;
    bump(ref);
  } catch {
    if (tokens.get(ref) !== token) return;
    failed.add(ref);
    setView(ref, { phase: "failed", label: "Фон не убрался. Фото сохранено как есть" }, true);
  } finally {
    if (tokens.get(ref) === token) queued.delete(ref);
  }
}

function loadEngine(): Promise<RemoveBackground> {
  engine ??= import("@imgly/background-removal").then((mod) => {
    const loaded = mod as unknown as { default?: RemoveBackground; removeBackground?: RemoveBackground };
    const candidate = loaded.default ?? loaded.removeBackground;
    if (typeof candidate !== "function") throw new Error("no-engine");
    return candidate;
  });
  return engine;
}

async function shrink(blob: Blob, maxEdge: number): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && blob.size < 3_500_000) return blob;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return blob;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const next = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    return next ?? blob;
  } finally {
    bitmap.close();
  }
}

/** Drops stray mask islands so a white studio background does not leave specks around the product. */
async function cleanCutout(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return blob;
    context.drawImage(bitmap, 0, 0);
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    const { data, width, height } = image;
    const count = width * height;
    const solid = new Uint8Array(count);
    for (let index = 0; index < count; index += 1) {
      if ((data[index * 4 + 3] ?? 0) > 64) solid[index] = 1;
    }
    const seen = new Uint8Array(count);
    const stack = new Int32Array(count);
    let bestStart = -1;
    let bestSize = 0;
    for (let start = 0; start < count; start += 1) {
      if (!solid[start] || seen[start]) continue;
      let size = 0;
      let pointer = 0;
      stack[pointer] = start;
      pointer += 1;
      seen[start] = 1;
      while (pointer > 0) {
        pointer -= 1;
        const index = stack[pointer] ?? 0;
        size += 1;
        const x = index % width;
        const y = (index - x) / width;
        const nexts = [
          x > 0 ? index - 1 : -1,
          x + 1 < width ? index + 1 : -1,
          y > 0 ? index - width : -1,
          y + 1 < height ? index + width : -1,
        ];
        for (const next of nexts) {
          if (next < 0 || seen[next] || !solid[next]) continue;
          seen[next] = 1;
          stack[pointer] = next;
          pointer += 1;
        }
      }
      if (size > bestSize) {
        bestSize = size;
        bestStart = start;
      }
    }
    if (bestStart < 0 || bestSize < 32) return blob;
    seen.fill(0);
    let pointer = 0;
    stack[pointer] = bestStart;
    pointer += 1;
    seen[bestStart] = 1;
    while (pointer > 0) {
      pointer -= 1;
      const index = stack[pointer] ?? 0;
      const x = index % width;
      const y = (index - x) / width;
      const nexts = [
        x > 0 ? index - 1 : -1,
        x + 1 < width ? index + 1 : -1,
        y > 0 ? index - width : -1,
        y + 1 < height ? index + width : -1,
      ];
      for (const next of nexts) {
        if (next < 0 || seen[next] || !solid[next]) continue;
        seen[next] = 1;
        stack[pointer] = next;
        pointer += 1;
      }
    }
    for (let index = 0; index < count; index += 1) {
      if (seen[index]) continue;
      data[index * 4 + 3] = 0;
    }
    context.putImageData(image, 0, 0);
    const next = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    return next ?? blob;
  } finally {
    bitmap.close();
  }
}

/** True when the corners are already transparent — a cutout, not a solid product photo. */
export async function looksTransparent(blob: Blob): Promise<boolean> {
  try {
    const bitmap = await createImageBitmap(blob);
    try {
      const size = 24;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) return false;
      context.drawImage(bitmap, 0, 0, size, size);
      const pixels = context.getImageData(0, 0, size, size).data;
      let clear = 0;
      let seen = 0;
      const sample = (x: number, y: number) => {
        const alpha = pixels[(y * size + x) * 4 + 3] ?? 255;
        seen += 1;
        if (alpha < 24) clear += 1;
      };
      for (let i = 0; i < size; i += 1) {
        sample(i, 0);
        sample(i, size - 1);
        sample(0, i);
        sample(size - 1, i);
      }
      return seen > 0 && clear / seen > 0.45;
    } finally {
      bitmap.close();
    }
  } catch {
    return false;
  }
}
