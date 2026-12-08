import { ApiError } from "./errors";

const num = (key: string, fallback: number): number => {
  const raw = process.env[key];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
};

const str = (key: string, fallback: string): string => process.env[key] || fallback;

export function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) {
    console.error(JSON.stringify({ level: "error", msg: "missing env var", name }));
    throw new ApiError(500, "server_misconfigured", `Server is missing required configuration: ${name}`);
  }
  return v;
}

export const config = {
  qdrant: {
    collection: str("QDRANT_COLLECTION", "mini_rag"),
  },
  embedding: {
    model: str("EMBED_MODEL", "embed-v4.0"),
    dimensions: num("EMBED_DIM", 1024),
    batchSize: 96,
  },
  rerank: {
    model: str("RERANK_MODEL", "rerank-v3.5"),
    topN: num("RERANK_TOP_N", 5),
    minScore: num("MIN_RERANK_SCORE", 0.1),
  },
  llm: {
    model: str("GROQ_MODEL", "openai/gpt-oss-120b"),
    temperature: 0.1,
    maxTokens: 1500,
  },
  chunk: {
    tokens: num("CHUNK_TOKENS", 1000),
    overlapRatio: num("CHUNK_OVERLAP", 0.12),
  },
  retrieval: {
    topK: num("RETRIEVE_K", 20),
    mmrK: num("MMR_K", 10),
    mmrLambda: num("MMR_LAMBDA", 0.6),
  },
  limits: {
    maxDocChars: num("MAX_DOC_CHARS", 100_000),
    maxQueryChars: num("MAX_QUERY_CHARS", 1_000),
  },
  pricing: {
    embedPerMTok: 0.12,
    rerankPerSearch: 0.002,
    llmInPerMTok: 0.15,
    llmOutPerMTok: 0.60,
  },
} as const;
