import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildShareUrl, sharedAccessFromSearch } from "./share-link.ts";

const token = "ab".repeat(32);

describe("share links", () => {
  it("keeps the GitHub Pages directory and only the token", () => {
    assert.equal(buildShareUrl(token, "https://tsaga7.github.io/wishlist/"), `https://tsaga7.github.io/wishlist/?shared=${token}`);
    assert.equal(
      buildShareUrl(token, "https://tsaga7.github.io/wishlist/index.html?screen=home"),
      `https://tsaga7.github.io/wishlist/?shared=${token}`,
    );
    assert.equal(buildShareUrl(token, "https://tsaga7.github.io/wishlist"), `https://tsaga7.github.io/wishlist/?shared=${token}`);
  });

  it("rejects a token that is not 256 bits of hex", () => {
    assert.equal(sharedAccessFromSearch(""), null);
    assert.deepEqual(sharedAccessFromSearch("?shared=nope"), { kind: "invalid" });
    assert.deepEqual(sharedAccessFromSearch(`?shared=${token.toUpperCase()}`), { kind: "token", token });
  });
});
