import assert from "node:assert/strict";
import test from "node:test";
import {
  getLocalSchedule,
  isValidTimeZone,
  normalizeWebsiteUrl,
  appendBoundedPageChunk,
  WebsiteReadError,
} from "../src/lib/safe-website-reader.ts";

test("normalizes a public HTTPS website URL", () => {
  assert.equal(normalizeWebsiteUrl(" https://Example.org/about ").href, "https://example.org/about");
});

test("rejects unsafe or unsupported website URLs before fetching", () => {
  for (const address of [
    "http://example.org",
    "https://127.0.0.1",
    "https://192.168.1.1",
    "https://localhost",
    "https://user:password@example.org",
    "https://example.org/?token=value",
    "https://example.org/#fragment",
    "https://example.org:8443",
  ]) {
    assert.throws(() => normalizeWebsiteUrl(address), WebsiteReadError, address);
  }
});

test("keeps a bounded prefix when a page chunk exceeds the reading limit", () => {
  const chunks = [];
  const first = appendBoundedPageChunk(chunks, Buffer.from("head"), 0, 8);
  const second = appendBoundedPageChunk(chunks, Buffer.from("page-is-large"), first.totalBytes, 8);

  assert.equal(first.truncated, false);
  assert.equal(second.truncated, true);
  assert.equal(second.totalBytes, 8);
  assert.equal(Buffer.concat(chunks).toString(), "headpage");
});

test("validates timezone values and derives the local daily slot", () => {
  assert.equal(isValidTimeZone("Africa/Johannesburg"), true);
  assert.equal(isValidTimeZone("Invalid/Zone"), false);
  assert.deepEqual(
    getLocalSchedule("Africa/Johannesburg", new Date("2026-04-08T21:00:00.000Z")),
    { date: "2026-04-08", time: "23:00" },
  );
});
