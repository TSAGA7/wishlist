/** Strict shared-snapshot checks. Unknown keys are rejected so a client cannot hide the rest of the wishlist in an extra field. */

export const MAX_JSON_BYTES = 350_000;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

const WISH_KEYS = [
  "title",
  "kind",
  "price",
  "currency",
  "note",
  "url",
  "image",
  "priceAuto",
  "archived",
  "completed",
  "priority",
  "savingsEnabled",
  "targetAmount",
  "savedAmount",
  "deadline",
  "savingsHistory",
  "countries",
  "cities",
  "startDate",
  "endDate",
  "location",
  "eventDate",
  "createdAt",
  "updatedAt",
] as const;

const CHECKLIST_KEYS = ["title", "coverImage", "createdAt", "updatedAt", "items"] as const;
const ITEM_KEYS = ["id", "text", "note", "done", "order", "createdAt", "updatedAt"] as const;
const SAVING_KEYS = ["id", "date", "amount", "comment"] as const;

export class PayloadError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function parseAllowedOrigins(raw: string): string[] {
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0 && item !== "*" && !item.includes("*"));
}

export function normalizeImageType(type: string): string | null {
  const value = type.toLowerCase().split(";")[0]?.trim() ?? "";
  if (value === "image/jpg") return "image/jpeg";
  return IMAGE_TYPES.has(value) ? value : null;
}

export function imageBytesMatch(type: string, bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  if (type === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8;
  if (type === "image/png") return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (type === "image/gif") return bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46;
  if (type === "image/webp") {
    return (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}

export function parsePayload(entityType: string, value: unknown): Record<string, unknown> | null {
  if (entityType === "wish") return parseWish(value);
  if (entityType === "checklist") return parseChecklist(value);
  return null;
}

function parseWish(value: unknown): Record<string, unknown> | null {
  const row = plain(value);
  if (!row || !exactKeys(row, WISH_KEYS)) return null;
  const title = text(row.title, 1, 180);
  const kind = oneOf(row.kind, ["purchase", "trip", "venue", "place", "event"]);
  const currency = oneOf(row.currency, ["RUB", "USD", "EUR"]);
  const priority = oneOf(row.priority, ["low", "medium", "high", "critical"]);
  const note = text(row.note, 0, 500);
  const location = text(row.location, 0, 200);
  const url = optionalHttp(row.url, true);
  const image = optionalHttp(row.image, false);
  const price = money(row.price, true);
  const targetAmount = money(row.targetAmount, true);
  const savedAmount = money(row.savedAmount, false);
  const priceAuto = flag(row.priceAuto);
  const archived = flag(row.archived);
  const completed = flag(row.completed);
  const savingsEnabled = flag(row.savingsEnabled);
  const deadline = shortDate(row.deadline);
  const startDate = shortDate(row.startDate);
  const endDate = shortDate(row.endDate);
  const eventDate = shortDate(row.eventDate);
  const createdAt = stamp(row.createdAt);
  const updatedAt = stamp(row.updatedAt);
  const countries = words(row.countries);
  const cities = words(row.cities);
  const savingsHistory = history(row.savingsHistory);
  if (
    title == null ||
    !kind ||
    !currency ||
    !priority ||
    note == null ||
    location == null ||
    url === undefined ||
    image === undefined ||
    price === undefined ||
    targetAmount === undefined ||
    savedAmount == null ||
    priceAuto == null ||
    archived == null ||
    completed == null ||
    savingsEnabled == null ||
    deadline === undefined ||
    startDate === undefined ||
    endDate === undefined ||
    eventDate === undefined ||
    createdAt == null ||
    updatedAt == null ||
    !countries ||
    !cities ||
    !savingsHistory
  ) {
    return null;
  }
  return {
    title,
    kind,
    price,
    currency,
    note,
    url,
    image,
    priceAuto,
    archived,
    completed,
    priority,
    savingsEnabled,
    targetAmount,
    savedAmount,
    deadline,
    savingsHistory,
    countries,
    cities,
    startDate,
    endDate,
    location,
    eventDate,
    createdAt,
    updatedAt,
  };
}

function parseChecklist(value: unknown): Record<string, unknown> | null {
  const row = plain(value);
  if (!row || !exactKeys(row, CHECKLIST_KEYS)) return null;
  const title = text(row.title, 1, 80);
  const coverImage = optionalHttp(row.coverImage, false);
  const createdAt = stamp(row.createdAt);
  const updatedAt = stamp(row.updatedAt);
  const items = checklistItems(row.items);
  if (title == null || coverImage === undefined || createdAt == null || updatedAt == null || !items) return null;
  return { title, coverImage, createdAt, updatedAt, items };
}

function checklistItems(value: unknown): Record<string, unknown>[] | null {
  if (!Array.isArray(value) || value.length > 400) return null;
  const items: Record<string, unknown>[] = [];
  for (const entry of value) {
    const row = plain(entry);
    if (!row || !exactKeys(row, ITEM_KEYS)) return null;
    const id = ident(row.id);
    const itemText = text(row.text, 1, 240);
    const note = text(row.note, 0, 500);
    const done = flag(row.done);
    const order = index(row.order);
    const createdAt = stamp(row.createdAt);
    const updatedAt = stamp(row.updatedAt);
    if (!id || itemText == null || note == null || done == null || order == null || createdAt == null || updatedAt == null) {
      return null;
    }
    items.push({ id, text: itemText, note, done, order, createdAt, updatedAt });
  }
  return items;
}

function history(value: unknown): Record<string, unknown>[] | null {
  if (!Array.isArray(value) || value.length > 100) return null;
  const ops: Record<string, unknown>[] = [];
  for (const entry of value) {
    const row = plain(entry);
    if (!row || !exactKeys(row, SAVING_KEYS)) return null;
    const id = ident(row.id);
    const date = stamp(row.date);
    const amount = money(row.amount, false);
    if (!id || date == null || amount == null || amount <= 0) return null;
    const op: Record<string, unknown> = { id, date, amount };
    if ("comment" in row && row.comment != null) {
      const comment = text(row.comment, 0, 200);
      if (comment == null) return null;
      if (comment) op.comment = comment;
    }
    ops.push(op);
  }
  return ops;
}

function plain(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function exactKeys(row: Record<string, unknown>, allowed: readonly string[]): boolean {
  const keys = Object.keys(row);
  if (keys.some((key) => !allowed.includes(key))) return false;
  return allowed.every((key) => key in row || key === "comment");
}

function text(value: unknown, min: number, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) return null;
  if (trimmed.includes("\u0000")) return null;
  return trimmed;
}

function ident(value: unknown): string | null {
  if (typeof value !== "string" || !/^[\w-]{1,80}$/.test(value)) return null;
  return value;
}

function oneOf(value: unknown, allowed: readonly string[]): string | null {
  return typeof value === "string" && allowed.includes(value) ? value : null;
}

function flag(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

function stamp(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 4_000_000_000_000) return null;
  return value;
}

function index(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 100_000) return null;
  return value;
}

function money(value: unknown, nullable: boolean): number | null | undefined {
  if (value === null) return nullable ? null : undefined;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1_000_000_000) return undefined;
  return Math.round(value * 100) / 100;
}

function shortDate(value: unknown): string | null | undefined {
  if (value === null) return null;
  const parsed = text(value, 1, 40);
  return parsed == null ? undefined : parsed;
}

/** Empty string is a missing link. Null is a missing image. `idb:` and other schemes are rejected. */
function optionalHttp(value: unknown, allowEmpty: boolean): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return allowEmpty ? "" : undefined;
  if (trimmed.length > 2000 || trimmed.includes("idb:") || trimmed.startsWith("data:") || trimmed.startsWith("blob:")) {
    return undefined;
  }
  try {
    const url = new URL(trimmed);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

function words(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > 40) return null;
  const list: string[] = [];
  for (const entry of value) {
    const word = text(entry, 1, 80);
    if (!word) return null;
    list.push(word);
  }
  return list;
}
