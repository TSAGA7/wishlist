import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { parseProduct } from "./parse-product.ts";

const original = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = original;
});

describe("parseProduct", () => {
  it("rejects an invalid url", async () => {
    const result = await parseProduct({ data: { url: "not a link" } });
    assert.equal(result.error, "Некорректная ссылка");
  });

  it("rejects an unsafe scheme", async () => {
    const result = await parseProduct({ data: { url: "javascript:alert(1)" } });
    assert.equal(result.error, "Некорректная ссылка");
  });

  it("reports a network failure without calling the page readable", async () => {
    globalThis.fetch = async () => {
      throw new TypeError("Failed to fetch");
    };
    const result = await parseProduct({ data: { url: "https://shop.example/item" } });
    assert.equal(result.error, "Не удалось прочитать страницу");
  });

  it("reports a timeout separately", async () => {
    globalThis.fetch = async () => {
      const error = new DOMException("The operation was aborted", "TimeoutError");
      throw error;
    };
    const result = await parseProduct({ data: { url: "https://shop.example/item" } });
    assert.equal(result.error, "Сайт не ответил. Проверьте ссылку или попробуйте позже.");
  });

  it("reads a title from a successful page and does not invent a price", async () => {
    globalThis.fetch = async () =>
      new Response('<html><head><meta property="og:title" content="Café de Flore"></head></html>', { status: 200 });
    const result = await parseProduct({ data: { url: "https://shop.example/item" } });
    assert.equal(result.error, null);
    assert.equal(result.title, "Café de Flore");
    assert.equal(result.price, null);
  });

  it("reports an empty page", async () => {
    globalThis.fetch = async () => new Response("<html></html>", { status: 200 });
    const result = await parseProduct({ data: { url: "https://shop.example/item" } });
    assert.equal(result.error, "На странице нет названия и цены");
  });

  it("reports a non-ok response as unreadable", async () => {
    globalThis.fetch = async () => new Response("no", { status: 404 });
    const result = await parseProduct({ data: { url: "https://shop.example/item" } });
    assert.equal(result.error, "Не удалось прочитать страницу");
  });
});
