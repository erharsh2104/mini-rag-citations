import { createHash } from "node:crypto";
import { QdrantClient } from "@qdrant/js-client-rest";
import { config, requireEnv } from "./config";
import { ApiError } from "./errors";
import { log } from "./log";

export type ChunkPayload = {
  namespace: string;
  doc_id: string;
  title: string;
  source: string;
  section: string;
  position: number;
  total_chunks: number;
  char_start: number;
  char_end: number;
  tokens: number;
  text: string;
  created_at: string;
};

let client: QdrantClient | null = null;
let ready: Promise<void> | null = null;

function qdrant(): QdrantClient {
  if (!client) {
    client = new QdrantClient({
      url: requireEnv("QDRANT_URL"),
      apiKey: requireEnv("QDRANT_API_KEY"),
      checkCompatibility: false,
    });
  }
  return client;
}

export function ensureCollection(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      const c = qdrant();
      const name = config.qdrant.collection;
      const { exists } = await c.collectionExists(name);
      if (!exists) {
        await c.createCollection(name, { vectors: { size: config.embedding.dimensions, distance: "Cosine" } });
        log("info", "created collection", { name, size: config.embedding.dimensions });
      } else {
        const info = await c.getCollection(name);
        const vectors = info.config.params.vectors as { size?: number } | undefined;
        if (vectors?.size && vectors.size !== config.embedding.dimensions) {
          throw new ApiError(
            500,
            "dimension_mismatch",
            `Collection "${name}" has ${vectors.size}-dim vectors but EMBED_DIM=${config.embedding.dimensions}.`,
          );
        }
      }
      for (const field of ["namespace", "doc_id"]) {
        try {
          await c.createPayloadIndex(name, { field_name: field, field_schema: "keyword", wait: true });
        } catch {
        }
      }
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

export function pointId(namespace: string, docId: string, position: number): string {
  const h = createHash("sha1").update(`${namespace}:${docId}:${position}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

const nsFilter = (namespace: string, docId?: string) => ({
  must: [
    { key: "namespace", match: { value: namespace } },
    ...(docId ? [{ key: "doc_id", match: { value: docId } }] : []),
  ],
});

export async function deleteDocument(namespace: string, docId?: string): Promise<void> {
  await ensureCollection();
  await qdrant().delete(config.qdrant.collection, { wait: true, filter: nsFilter(namespace, docId) });
}

export async function replaceDocument(
  namespace: string,
  docId: string,
  points: { id: string; vector: number[]; payload: ChunkPayload }[],
): Promise<void> {
  await ensureCollection();
  const c = qdrant();
  const name = config.qdrant.collection;
  await c.delete(name, { wait: true, filter: nsFilter(namespace, docId) });
  for (let i = 0; i < points.length; i += 64) {
    await c.upsert(name, { wait: true, points: points.slice(i, i + 64) });
  }
}

export interface Hit {
  id: string;
  score: number;
  vector: number[];
  payload: ChunkPayload;
}

export async function search(namespace: string, vector: number[], limit: number): Promise<Hit[]> {
  await ensureCollection();
  const res = await qdrant().query(config.qdrant.collection, {
    query: vector,
    limit,
    filter: nsFilter(namespace),
    with_payload: true,
    with_vector: true,
  });
  return res.points.map((p) => ({
    id: String(p.id),
    score: p.score,
    vector: p.vector as number[],
    payload: p.payload as unknown as ChunkPayload,
  }));
}

export interface DocSummary {
  docId: string;
  title: string;
  source: string;
  chunks: number;
  createdAt: string;
}

export async function listDocuments(namespace: string): Promise<DocSummary[]> {
  await ensureCollection();
  const c = qdrant();
  const docs = new Map<string, DocSummary>();
  let offset: string | number | Record<string, unknown> | null | undefined = undefined;
  do {
    const page: Awaited<ReturnType<typeof c.scroll>> = await c.scroll(config.qdrant.collection, {
      filter: nsFilter(namespace),
      limit: 256,
      offset: offset as string | number | undefined,
      with_payload: { include: ["doc_id", "title", "source", "created_at"] },
      with_vector: false,
    });
    for (const p of page.points) {
      const pl = p.payload as Partial<ChunkPayload>;
      if (!pl.doc_id) continue;
      const d = docs.get(pl.doc_id) ?? {
        docId: pl.doc_id,
        title: pl.title ?? "Untitled",
        source: pl.source ?? "",
        chunks: 0,
        createdAt: pl.created_at ?? "",
      };
      d.chunks += 1;
      docs.set(pl.doc_id, d);
    }
    offset = page.next_page_offset as typeof offset;
  } while (offset);
  return [...docs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
