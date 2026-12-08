import { config, requireEnv } from "./config";
import { fetchJson } from "./http";

const BASE = "https://api.cohere.com/v2";

const headers = () => ({
  "Content-Type": "application/json",
  Accept: "application/json",
  Authorization: `Bearer ${requireEnv("COHERE_API_KEY")}`,
});

interface EmbedResponse {
  embeddings: { float: number[][] };
  meta?: { billed_units?: { input_tokens?: number } };
}

export async function embed(
  texts: string[],
  kind: "document" | "query",
): Promise<{ vectors: number[][]; tokens: number }> {
  const vectors: number[][] = [];
  let tokens = 0;
  const { batchSize, model, dimensions } = config.embedding;

  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const res = await fetchJson<EmbedResponse>("Cohere embeddings", `${BASE}/embed`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        model,
        texts: batch,
        input_type: kind === "document" ? "search_document" : "search_query",
        embedding_types: ["float"],
        output_dimension: dimensions,
        truncate: "END",
      }),
    });
    vectors.push(...res.embeddings.float);
    tokens += res.meta?.billed_units?.input_tokens ?? 0;
  }
  return { vectors, tokens };
}

interface RerankResponse {
  results: { index: number; relevance_score: number }[];
}

export async function rerank(
  query: string,
  documents: string[],
  topN: number,
): Promise<{ results: { index: number; score: number }[]; tokens: number }> {
  const res = await fetchJson<RerankResponse>("Cohere reranker", `${BASE}/rerank`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({
      model: config.rerank.model,
      query,
      documents,
      top_n: Math.min(topN, documents.length),
    }),
  });
  return {
    results: res.results.map((r) => ({ index: r.index, score: r.relevance_score })).sort((a, b) => b.score - a.score),
    tokens: 0,
  };
}
