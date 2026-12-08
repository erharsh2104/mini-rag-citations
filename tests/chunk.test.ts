import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chunkDocument, estimateTokens } from "../lib/chunk";
import { cosine, mmr } from "../lib/mmr";
import { pointId } from "../lib/qdrant";
import { sanitizeCitations } from "../lib/rag";

const sample = readFileSync(new URL("../public/sample.md", import.meta.url), "utf8");

test("chunks respect size budget and overlap", () => {
  const chunks = chunkDocument(sample, { chunkTokens: 300, overlapRatio: 0.15 });
  assert.ok(chunks.length >= 4, `expected several chunks, got ${chunks.length}`);
  for (const c of chunks) assert.ok(c.tokens <= 300 + 5, `chunk ${c.position} too big: ${c.tokens}`);
  for (let i = 1; i < chunks.length; i++) {
    assert.ok(chunks[i].charStart < chunks[i - 1].charEnd, `no overlap between ${i - 1} and ${i}`);
    assert.ok(chunks[i].charStart > chunks[i - 1].charStart, "must make forward progress");
  }
  assert.deepEqual(chunks.map((c) => c.position), chunks.map((_, i) => i));
});

test("default 1000-token config yields few, large chunks", () => {
  const chunks = chunkDocument(sample, { chunkTokens: 1000, overlapRatio: 0.12 });
  assert.ok(chunks.length >= 2 && chunks.length <= 6);
  assert.ok(chunks[0].tokens > 700);
});

test("section labels come from the nearest preceding heading", () => {
  const doc = "# Intro\n\nHello world.\n\n## Details\n\n" + "More text here. ".repeat(100);
  const chunks = chunkDocument(doc, { chunkTokens: 100, overlapRatio: 0.1 });
  assert.equal(chunks[0].section, "Intro");
  assert.equal(chunks[chunks.length - 1].section, "Details");
});

test("empty / whitespace input yields no chunks; tiny input yields one", () => {
  assert.equal(chunkDocument("   \n\n ", { chunkTokens: 1000, overlapRatio: 0.12 }).length, 0);
  assert.equal(chunkDocument("just one line", { chunkTokens: 1000, overlapRatio: 0.12 }).length, 1);
});

test("text without any spaces still terminates", () => {
  const chunks = chunkDocument("x".repeat(5000), { chunkTokens: 100, overlapRatio: 0.1 });
  assert.ok(chunks.length > 5);
});

test("estimateTokens ~ chars/4", () => {
  assert.equal(estimateTokens("a".repeat(400)), 100);
});

test("mmr: lambda=1 is pure relevance, low lambda diversifies", () => {
  const q = [1, 0];
  const v = [
    [1, 0],
    [0.99, 0.01],
    [0.6, 0.8],
  ];
  assert.deepEqual(mmr(q, v, 2, 1.0), [0, 1]);
  assert.deepEqual(mmr(q, v, 2, 0.3), [0, 2]);
  assert.equal(mmr(q, v, 10, 0.5).length, 3);
  assert.ok(Math.abs(cosine([1, 0], [0, 1])) < 1e-9);
});

test("pointId is a deterministic UUID-shaped string", () => {
  const a = pointId("ns", "doc", 3);
  assert.equal(a, pointId("ns", "doc", 3));
  assert.notEqual(a, pointId("ns", "doc", 4));
  assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
});

test("sanitizeCitations normalises bracket styles and drops invalid numbers", () => {
  const a = sanitizeCitations("Claim【1†L9-L12】 and more【2, 3】.", 3);
  assert.equal(a.text, "Claim[1] and more[2][3].");
  assert.deepEqual([...a.cited].sort(), [1, 2, 3]);

  const b = sanitizeCitations("Good [1][2] but bad [9] and [0].", 2);
  assert.equal(b.text, "Good [1][2] but bad  and .");
  assert.deepEqual([...b.cited].sort(), [1, 2]);

  assert.equal(sanitizeCitations("See [1, 2].", 5).text, "See [1][2].");
});
