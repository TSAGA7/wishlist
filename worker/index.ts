import { parseProductHtml } from "../src/lib/product-html";

interface Env {
  ALLOWED_ORIGINS: string;
}

const MAX_HTML_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const FETCH_TIMEOUT_MS = 12_000;

function allowedOrigins(env: Env): Set<string> {
  return new Set((env.ALLOWED_ORIGINS || "").split(",").map((value) => value.trim()).filter(Boolean));
}

function cors(origin: string | null, env: Env): Headers {
  const headers = new Headers({
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  });
  if (origin && allowedOrigins(env).has(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return headers;
}

function json(data: unknown, status: number, headers: Headers): Response {
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(data), { status, headers });
}

function validatePublicHttpUrl(raw: string): URL {
  const url = new URL(raw);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Разрешены только HTTP и HTTPS ссылки.");
  if (url.username || url.password) throw new Error("Ссылки с логином или паролем не поддерживаются.");
  if (url.port && url.port !== "80" && url.port !== "443") throw new Error("Нестандартные порты не поддерживаются.");

  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".test") ||
    host.endsWith(".invalid") ||
    host.endsWith(".example") ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
    host.includes(":") ||
    !host.includes(".")
  ) {
    throw new Error("Адрес сайта не поддерживается.");
  }

  url.hash = "";
  return url;
}

async function readLimited(response: Response): Promise<string> {
  const length = Number(response.headers.get("content-length") || 0);
  if (length > MAX_HTML_BYTES) throw new Error("Страница слишком большая для автоматического разбора.");
  if (!response.body) throw new Error("Сайт вернул пустую страницу.");

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > MAX_HTML_BYTES) {
        await reader.cancel();
        throw new Error("Страница слишком большая для автоматического разбора.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8").decode(merged);
}

async function fetchProductPage(start: URL): Promise<{ html: string; finalUrl: string }> {
  let current = start;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    // Validate every redirect target, not only the user-supplied URL.
    current = validatePublicHttpUrl(current.toString());

    let response: Response;
    try {
      response = await fetch(current.toString(), {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
          "Accept-Language": "ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7",
          "User-Agent":
            "Mozilla/5.0 (compatible; WishlistProductParser/1.0; +https://tsaga7.github.io/wishlist/)",
        },
      });
    } catch (error) {
      if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
        throw new Error("Сайт отвечает слишком долго.");
      }
      throw error;
    }

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("Location");
      await response.body?.cancel();
      if (!location) throw new Error("Сайт вернул некорректное перенаправление.");
      if (hop === MAX_REDIRECTS) throw new Error("Слишком много перенаправлений.");
      current = new URL(location, current);
      continue;
    }

    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Сайт ответил ошибкой HTTP ${response.status}.`);
    }

    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    if (!contentType.includes("text/html") && !contentType.includes("application/xhtml+xml")) {
      await response.body?.cancel();
      throw new Error("По этой ссылке находится не HTML-страница товара.");
    }

    return { html: await readLimited(response), finalUrl: current.toString() };
  }

  throw new Error("Не удалось открыть страницу товара.");
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("Origin");
    const headers = cors(origin, env);
    const url = new URL(request.url);

    if (origin && !allowedOrigins(env).has(origin)) {
      return json({ error: "Источник запроса не разрешён." }, 403, headers);
    }

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST" || url.pathname !== "/parse-product") {
      return json({ error: "Not found" }, 404, headers);
    }

    const contentType = request.headers.get("Content-Type") || "";
    if (!contentType.toLowerCase().includes("application/json")) {
      return json({ error: "Ожидается JSON-запрос." }, 415, headers);
    }

    try {
      const body = (await request.json()) as { url?: unknown };
      if (typeof body.url !== "string" || body.url.length > 2048) {
        return json({ error: "Передана некорректная ссылка." }, 400, headers);
      }

      const target = validatePublicHttpUrl(body.url);
      const page = await fetchProductPage(target);
      const product = parseProductHtml(page.html, page.finalUrl);

      if (!product.title && product.price == null && !product.image) {
        return json(
          { error: "Сайт открылся, но не отдал данные товара. Ссылку можно сохранить и заполнить вручную." },
          200,
          headers,
        );
      }

      return json(product, 200, headers);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Не удалось обработать страницу.";
      const status =
        message.includes("Разрешены") ||
        message.includes("Адрес сайта") ||
        message.includes("Ссылки с") ||
        message.includes("порты")
          ? 400
          : 502;
      return json({ error: message }, status, headers);
    }
  },
};
