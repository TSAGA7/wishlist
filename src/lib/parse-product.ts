import { canonicalUrl } from "@/lib/draft";
import { parseProductHtml, type ProductDraft } from "@/lib/product-html";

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

function normalizeUrl(raw: string): URL | null {
  const value = canonicalUrl(raw);
  if (!value) return null;
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

export async function parseProduct(input: { data: { url: string } }): Promise<ParseResult> {
  const url = normalizeUrl(input?.data?.url ?? "");
  if (!url) return fail("Некорректная ссылка");
  try {
    const res = await fetch(url.toString(), { mode: "cors", signal: AbortSignal.timeout(12000) });
    if (!res.ok) return fail("Не удалось прочитать страницу");
    const html = await res.text();
    const draft = parseProductHtml(html, url.toString());
    if (!draft.title && draft.price == null && !draft.image) return fail("На странице нет названия и цены");
    return { ...draft, error: null };
  } catch (error) {
    const name = error instanceof DOMException ? error.name : "";
    if (name === "TimeoutError" || name === "AbortError") {
      return fail("Сайт не ответил. Проверьте ссылку или попробуйте позже.");
    }
    return fail("Не удалось прочитать страницу");
  }
}
