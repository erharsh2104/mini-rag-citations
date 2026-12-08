import { readFileSync, writeFileSync } from "node:fs";
import { answerQuery, ingestDocument } from "../lib/rag";
import { deleteDocument } from "../lib/qdrant";
import gold from "./gold.json";

const NAMESPACE = "eval-gold-set";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PAUSE_MS = 7000;
const has = (hay: string, needle: string) => hay.toLowerCase().includes(needle.toLowerCase());

async function main() {
  const text = readFileSync(new URL("../" + gold.document, import.meta.url), "utf8");
  const ing = await ingestDocument({ namespace: NAMESPACE, title: gold.title, text, source: gold.document }, gold.chunking);
  console.log(`Ingested ${ing.chunks} chunks (chunk=${gold.chunking.chunkTokens} tok, overlap=${gold.chunking.overlapRatio}).\n`);

  const rows: Record<string, unknown>[] = [];
  let hit = 0;
  let precSum = 0;
  let rrSum = 0;
  let ansOk = 0;
  let citeOk = 0;

  for (const q of gold.questions) {
    const r = await answerQuery({ namespace: NAMESPACE, query: q.question });
    const relevant = r.sources.map((s) => q.evidence.some((e) => has(s.text, e)));
    const firstRel = relevant.indexOf(true);
    const recall = firstRel !== -1;
    const precision = r.sources.length ? relevant.filter(Boolean).length / r.sources.length : 0;
    const answered = !r.noAnswer && q.answerKeywords.every((k) => new RegExp(k, "i").test(r.answer));
    const citedCorrect = r.sources.some((s, i) => s.cited && relevant[i]);

    if (recall) hit++;
    precSum += precision;
    rrSum += recall ? 1 / (firstRel + 1) : 0;
    if (answered) ansOk++;
    if (citedCorrect) citeOk++;

    rows.push({
      id: q.id,
      question: q.question,
      recallAtK: recall,
      precisionAtK: Number(precision.toFixed(2)),
      firstRelevantRank: recall ? firstRel + 1 : null,
      answerOk: answered,
      citationOk: citedCorrect,
      totalMs: r.metrics.timingsMs.total,
      answer: r.answer,
    });
    console.log(`${q.id} recall=${recall ? "Y" : "N"} prec=${precision.toFixed(2)} answer=${answered ? "Y" : "N"} cite=${citedCorrect ? "Y" : "N"} ${r.metrics.timingsMs.total}ms`);
    await sleep(PAUSE_MS);
  }

  const neg: Record<string, unknown>[] = [];
  let negOk = 0;
  for (const q of gold.negative) {
    const r = await answerQuery({ namespace: NAMESPACE, query: q.question });
    if (r.noAnswer) negOk++;
    neg.push({ id: q.id, question: q.question, declined: r.noAnswer, reason: r.noAnswerReason ?? null });
    console.log(`${q.id} declined=${r.noAnswer ? "Y" : "N"} (${r.noAnswerReason ?? "answered"})`);
    await sleep(PAUSE_MS);
  }

  const n = gold.questions.length;
  const summary = {
    questions: n,
    "recall@k": `${hit}/${n}`,
    "mean precision@k": Number((precSum / n).toFixed(2)),
    MRR: Number((rrSum / n).toFixed(2)),
    "answer success": `${ansOk}/${n}`,
    "citation correct": `${citeOk}/${n}`,
    "no-answer handled": `${negOk}/${gold.negative.length}`,
  };
  console.log("\nSummary:", summary);

  writeFileSync(new URL("./results.json", import.meta.url), JSON.stringify({ summary, rows, negative: neg }, null, 2));
  await deleteDocument(NAMESPACE);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
