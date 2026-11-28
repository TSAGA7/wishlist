import { canonicalUrl } from "@/lib/draft";
import type { ProductDraft } from "@/lib/product-html";

export interface ParseResult extends ProductDraft {
  error: string | null;
}

const EMPTY_RESULT: ParseResult = {
  title: null,
  price: null,
  currency: null,
  image: null,
  error: null,
};

function fail(error: string): ParseResult {
  return { ...EMPTY_RESULT, error };
}

function isProductDraft(value: unknown): value is ProductDraft {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return (
    (row.title === null || typeof row.title === "string") &&
    (row.price === null || typeof row.price === "number") &&
    (row.currency === null || row.currency === "RUB" || row.currency === "USD" || row.currency === "EUR") &&
    (row.image === null || typeof row.image === "string")
  );
}

/**
 * Product pages must be fetched by our same-purpose server endpoint.
 * Browser-to-store fetches fail on most shops because of their CORS policy.
 */
export async function parseProduct(input: { data: { url: string } }): Promise<ParseResult> {
  const url = canonicalUrl(input?.data?.url ?? "");
  if (!url) return fail("Нужна корректная ссылка http или https");

  const endpoint = import.meta.env.VITE_PRODUCT_PARSER_URL?.trim();
  if (!endpoint) {
    return fail("Автозаполнение пока не подключено. Ссылку можно сохранить и заполнить поля вручную.");
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 18_000);

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ url }),
      signal: controller.signal,
    });

    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const message =
        payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
          ? payload.error
          : "Магазин не удалось обработать. Ссылку можно сохранить вручную.";
      return fail(message);
    }

    if (!payload || typeof payload !== "object") {
      return fail("Сервис вернул некорректный ответ. Заполните данные вручную.");
    }

    const row = payload as Record<string, unknown>;
    if (typeof row.error === "string" && row.error) return fail(row.error);
    if (!isProductDraft(row)) return fail("Сервис вернул некорректные данные товара.");

    return { ...row, error: null };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return fail("Сайт отвечает слишком долго. Ссылку можно сохранить и заполнить вручную.");
    }
    return fail("Не удалось связаться с сервисом. Ссылку можно сохранить и заполнить вручную.");
  } finally {
    window.clearTimeout(timeout);
  }
}
