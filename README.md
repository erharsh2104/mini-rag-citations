# Mini RAG

Paste (or upload) text, ask a question, and get an answer grounded in that text with **inline citations** `[1] [2]` that map to the exact source chunks shown below the answer. Retrieval runs on a **cloud-hosted vector DB**, is diversified with **MMR**, then **reranked** by a cross-encoder before an LLM writes the answer.

- **Live URL:** https://mini-rag-citations.vercel.app/
- **Resume:** https://drive.google.com/file/d/1A2riMWuFKnF-w6N1IbIJSqcTFIwlJxHD/view?usp=sharing
- **Author:** Harsh Tripathi ([@erharsh2104](https://github.com/erharsh2104))

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser (Next.js UI)"]
    A["Paste / upload text"] --> B["POST /api/ingest"]
    Q["Question box"] --> C["POST /api/query"]
    R["Answer + citations + timing/cost"]
  end

  subgraph Server["Next.js route handlers (keys live here only)"]
    B --> CH["Chunker<br/>1000 tok, 12% overlap<br/>heading-aware"]
    CH --> E1["Cohere embed v4<br/>search_document"]
    E1 --> UP[("Qdrant Cloud<br/>mini_rag, 1024-d, cosine")]

    C --> E2["Cohere embed v4<br/>search_query"]
    E2 --> S["Top-20 vector search<br/>namespace filter"]
    UP --> S
    S --> M["MMR lambda 0.6, keep 10"]
    M --> RR["Cohere rerank v3.5, keep top 5"]
    RR --> G{"best score >= 0.1?"}
    G -- no --> NA["No-answer, no LLM call"]
    G -- yes --> L["Groq gpt-oss-120b<br/>grounded prompt"]
    L --> V["Validate [n] citations"]
  end
  V --> R
  NA --> R
```

Every request is scoped by a random per-browser **namespace** (stored in `localStorage`), so many visitors can share one collection without seeing each other's documents.

## Providers

| Concern | Provider | Model |
|---|---|---|
| Vector DB (hosted) | **Qdrant Cloud** (free tier) | collection `mini_rag` |
| Embeddings | **Cohere** | `embed-v4.0`, 1024-d (`output_dimension`), input types `search_document` / `search_query` |
| Reranker | **Cohere** | `rerank-v3.5` |
| LLM | **Groq Cloud** | `openai/gpt-oss-120b` |
| Hosting | **Vercel** (Next.js 16, App Router) | — |

Only three secrets are needed: `COHERE_API_KEY`, `GROQ_API_KEY`, `QDRANT_URL` + `QDRANT_API_KEY`.

## Index config (vector DB)

| Setting | Value |
|---|---|
| Collection | `mini_rag` (`QDRANT_COLLECTION`) |
| Dimensionality | **1024** (`embed-v4.0` with `output_dimension=1024`; the server checks an existing collection's size on startup and fails loudly on mismatch) |
| Distance | Cosine |
| Payload | `namespace, doc_id, title, source, section, position, total_chunks, char_start, char_end, tokens, text, created_at` |
| Payload indexes | `namespace` (keyword), `doc_id` (keyword) |
| Created | Automatically on first request (`ensureCollection` in `lib/qdrant.ts`) |

**Upsert strategy**

- `doc_id = sha1(namespace + title)[:16]` → re-indexing a document with the same title *replaces* it.
- Point id = UUID derived from `sha1(namespace:doc_id:position)` → deterministic, so re-runs never duplicate.
- Before writing, the document's previous chunks are deleted (so a shortened document leaves no stale tail), then chunks are upserted in batches of 64 with `wait: true`.

## Chunking

| Param | Value |
|---|---|
| Size | **1000 tokens** (`CHUNK_TOKENS`), estimated at 4 chars/token → ~4000 chars |
| Overlap | **12%** (`CHUNK_OVERLAP=0.12`) → ~480 chars |
| Boundaries | Sliding window that snaps the cut to paragraph → line → sentence → word, searching only the last 40% of the window so chunks stay near target size |
| Metadata | `source`, `title`, `section` (nearest preceding Markdown heading), `position` (0-based chunk index) + char offsets |

The text embedded for each chunk is prefixed with `title — section`, which helps retrieval on short or generic chunks.

## Retriever + reranker settings

| Stage | Setting |
|---|---|
| Vector search | top **20** (`RETRIEVE_K`), cosine, filtered by namespace |
| MMR | keep **10** (`MMR_K`), λ = **0.6** (`MMR_LAMBDA`; 1 = relevance only, 0 = diversity only) computed client-side on the returned vectors |
| Rerank | Cohere cross-encoder over the 10, keep top **5** (`RERANK_TOP_N`) |
| Relevance gate | if the best rerank score < **0.1** (`MIN_RERANK_SCORE`) the LLM is **not called** and the UI shows a graceful "couldn't find it" |
| LLM | temperature 0.1, max 1500 output tokens (reasoning effort low), must cite `[n]` or reply `NO_ANSWER` |

**Citations are validated server-side**: any `[n]` the model emits that doesn't match a supplied passage is stripped; `[1, 2]` is normalised to `[1][2]`; sources actually cited are flagged in the UI.

**No-answer handling** has two layers: the rerank-score gate above (cheap, catches off-topic questions) and the `NO_ANSWER` instruction (catches on-topic-but-insufficient context). Empty index is its own message.

## API

| Route | Purpose |
|---|---|
| `POST /api/ingest` `{namespace,title,text,source?}` | chunk → embed → upsert; returns chunk count, tokens, timings, est. cost |
| `POST /api/query` `{namespace,query}` | full pipeline; returns answer, numbered sources, funnel counts, timings, tokens, est. cost |
| `GET /api/docs?namespace=` | list indexed documents for this session |
| `DELETE /api/docs?namespace=[&docId=]` | delete one / all of the session's documents |

Errors are uniform JSON `{ "error": { "code", "message" } }` with sensible status codes (400 validation, 413 too long, 429 rate limit, 502/504 provider problems).

## Quick start

```bash
git clone <this repo> && cd <this repo>
npm install
cp .env.example .env.local      # then fill in the 4 secrets
npm run dev                     # http://localhost:3000
```

1. Click **Load sample** → **Index text**.
2. Ask: *"What is the difference between a bi-encoder and a cross-encoder?"* — the last example chip is intentionally off-topic to show the no-answer path.

Getting free keys: [Qdrant Cloud](https://cloud.qdrant.io) (1 GB free cluster → copy URL + API key), [Cohere](https://dashboard.cohere.com/api-keys) (free trial key), [Groq](https://console.groq.com/keys).

Other scripts: `npm test` (unit tests: chunker, MMR, ids), `npm run typecheck`, `npm run eval` (see below), `npm run build`.

### Deploy to Vercel

Import the GitHub repo in Vercel, add the 4 environment variables from `.env.example`, deploy. No other config is needed (route handlers use the Node runtime, `maxDuration = 60`).

## Evaluation (gold set)

`npm run eval` ingests `public/sample.md` into a throwaway namespace, runs **5 gold Q/A pairs + 1 off-topic negative** (`eval/gold.json`) through the same pipeline the UI uses, prints a table and writes `eval/results.json`.

Metrics:
- **recall@k** – does a chunk containing the gold evidence appear among the returned sources?
- **precision@k** – fraction of returned sources that contain gold evidence.
- **answer success** – answer is not a refusal and matches all keyword patterns for the gold answer.
- **citation correct** – at least one *cited* source is an evidence chunk.
- **no-answer handled** – the off-topic question is declined.

Results (Cohere embed-v4 + rerank-v3.5, gpt-oss-120b, 300-token chunks, one run): **recall@5 5/5, MRR 1.0, mean precision@5 0.65, answer success 5/5, citation correct 5/5, off-topic question declined 1/1.** Raw output is in `eval/results.json`.

Caveats (honest ones): the gold set is tiny and I wrote both the document and the questions, so this is a regression check, not a benchmark; precision@k is naturally low because up to 5 chunks are always returned while only 1–2 hold the evidence. For this eval the chunk size is set to 300 tokens (in `gold.json`) because the 3.4k-token sample would otherwise yield only ~4 chunks.

## Project layout

```
app/page.tsx            UI (paste/upload, query, answer, citations, metrics)
app/api/*               ingest / query / docs route handlers
lib/chunk.ts            chunker            lib/mmr.ts       MMR + cosine
lib/cohere.ts           embeddings+rerank  lib/groq.ts      LLM call
lib/qdrant.ts           collection, upsert, search, list/delete
lib/rag.ts              ingest + query orchestration, prompt, citation validation
lib/http.ts             timeouts + retry/backoff + provider error mapping
lib/route.ts            handler wrapper, request ids, rate limit
tests/ eval/ public/sample.md
```

## Remarks

**Limits hit / design around**
- Free tiers: Cohere (trial key: about 1,000 calls a month, rerank about 10 calls a minute), Groq (requests/min and tokens/min), Qdrant (1 GB, cluster idles after inactivity — first request after a long pause can be slow). Calls have 30 s timeouts and retry on 429/5xx with backoff; a persistent 429 shows a readable "rate limit" message.
- Text input capped at 100k characters and queries at 1,000 characters to protect free quotas.
- The in-memory rate limiter is per serverless instance, so it only prevents accidents, not abuse.

**Trade-offs**
- Provider choice: I first built this on Jina, but its free trial key runs out of tokens quickly, so embeddings and reranking use Cohere (free trial key). `embed-v4.0` is used instead of the v3 models because v3 is capped at 512 tokens per input, which is smaller than the 1000-token chunks.
- Token counts are estimated (4 chars/token) for chunking; billing-grade counts come from provider `usage` fields where available (embedding, LLM); rerank tokens are estimated and rerank cost is per search. Cost shown in the UI is a rough list-price estimate.
- MMR runs in the app over fetched vectors rather than in the DB, which costs ~20×1024 floats of transfer per query but works on any vector store.
- No auth: isolation is by an unguessable random namespace in `localStorage`. Anyone who learns the id can read that session's documents.
- Plain-text/Markdown upload only (no PDF parsing) to keep scope small.
- Non-streaming responses; typical end-to-end latency is dominated by the LLM call.

**What I'd do next**
- Hybrid retrieval (BM25 + dense) and a query-rewriting step for follow-up questions.
- Stream the answer; add PDF/HTML ingestion; per-user auth with real tenancy.
- A larger eval set with LLM-judged faithfulness (Ragas) and tracing (OpenTelemetry / LangSmith).
- Shared rate limiting (Upstash Redis) and a TTL job that deletes stale namespaces.

## Attribution

Built from scratch with Next.js; no template or boilerplate repo was copied. `public/sample.md` is original text written for this project. AI coding tools were used as an assistant while building; I reviewed and understand the code.
