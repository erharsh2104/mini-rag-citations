"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";

interface Source {
  n: number;
  title: string;
  section: string;
  source: string;
  position: number;
  totalChunks: number;
  text: string;
  rerankScore: number;
  vectorScore: number;
  cited: boolean;
}
interface QueryResult {
  answer: string;
  noAnswer: boolean;
  noAnswerReason?: string;
  sources: Source[];
  pipeline: { retrieved: number; afterMmr: number; reranked: number; sentToLlm: number };
  metrics: {
    timingsMs: { embed: number; search: number; mmr: number; rerank: number; llm: number; total: number };
    tokens: { embed: number; rerank: number; llmPrompt: number; llmCompletion: number };
    estCostUsd: { embed: number; rerank: number; llm: number; total: number };
  };
  models: { embedding: string; reranker: string; llm: string };
}
interface IngestResult {
  title: string;
  chunks: number;
  embedTokens: number;
  avgChunkTokens: number;
  timingsMs: { total: number };
  estCostUsd: number;
}
interface Doc {
  docId: string;
  title: string;
  chunks: number;
}

const EXAMPLES = [
  "What is the difference between a bi-encoder and a cross-encoder?",
  "Why use overlap when chunking documents?",
  "What does MMR do?",
  "Who won the 2018 FIFA World Cup?",
];

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message ?? `Request failed (${res.status})`);
  return data as T;
}

const usd = (n: number) => (n < 0.0001 ? "<$0.0001" : `$${n.toFixed(4)}`);

function Answer({ text, onCite }: { text: string; onCite: (n: number) => void }) {
  const parts = text.split(/(\[\d+\]|\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((p, i) => {
        const c = /^\[(\d+)\]$/.exec(p);
        if (c) {
          const n = Number(c[1]);
          return (
            <button key={i} className="cite" onClick={() => onCite(n)} title={`Jump to source ${n}`} aria-label={`Source ${n}`}>
              {n}
            </button>
          );
        }
        if (p.startsWith("**") && p.endsWith("**")) return <strong key={i}>{p.slice(2, -2)}</strong>;
        return <Fragment key={i}>{p}</Fragment>;
      })}
    </>
  );
}

export default function Home() {
  const [namespace, setNamespace] = useState("");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [source, setSource] = useState("pasted text");
  const [docs, setDocs] = useState<Doc[]>([]);
  const [ingesting, setIngesting] = useState(false);
  const [ingestMsg, setIngestMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [query, setQuery] = useState("");
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState("");
  const [result, setResult] = useState<QueryResult | null>(null);
  const [flash, setFlash] = useState<number | null>(null);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let id = localStorage.getItem("mini-rag-session");
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem("mini-rag-session", id);
    }
    setNamespace(id);
  }, []);

  const refreshDocs = useCallback(async (ns: string) => {
    try {
      const d = await api<{ documents: Doc[] }>(`/api/docs?namespace=${encodeURIComponent(ns)}`);
      setDocs(d.documents);
    } catch {
    }
  }, []);

  useEffect(() => {
    if (namespace && localStorage.getItem("mini-rag-has-docs")) void refreshDocs(namespace);
  }, [namespace, refreshDocs]);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > 500_000) {
      setIngestMsg({ kind: "err", text: "File is too large (max ~500 KB of plain text)." });
      return;
    }
    setText(await f.text());
    setSource(f.name);
    if (!title) setTitle(f.name.replace(/\.[^.]+$/, ""));
    e.target.value = "";
  }

  async function loadSample() {
    const t = await (await fetch("/sample.md")).text();
    setText(t);
    setSource("sample.md");
    setTitle("Retrieval-Augmented Generation primer");
  }

  async function ingest() {
    setIngesting(true);
    setIngestMsg(null);
    try {
      const r = await api<IngestResult>("/api/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ namespace, title, text, source }),
      });
      setIngestMsg({
        kind: "ok",
        text: `Indexed “${r.title}”: ${r.chunks} chunk${r.chunks === 1 ? "" : "s"} (~${r.avgChunkTokens} tokens each), ${r.embedTokens} embed tokens, ${r.timingsMs.total} ms, ~${usd(r.estCostUsd)}.`,
      });
      localStorage.setItem("mini-rag-has-docs", "1");
      await refreshDocs(namespace);
    } catch (e) {
      setIngestMsg({ kind: "err", text: (e as Error).message });
    } finally {
      setIngesting(false);
    }
  }

  async function removeDoc(docId?: string) {
    try {
      await api(`/api/docs?namespace=${encodeURIComponent(namespace)}${docId ? `&docId=${docId}` : ""}`, { method: "DELETE" });
      await refreshDocs(namespace);
    } catch (e) {
      setIngestMsg({ kind: "err", text: (e as Error).message });
    }
  }

  async function ask(q = query) {
    if (!q.trim()) return;
    setAsking(true);
    setAskError("");
    setExpanded(new Set());
    try {
      setResult(
        await api<QueryResult>("/api/query", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ namespace, query: q }),
        }),
      );
    } catch (e) {
      setResult(null);
      setAskError((e as Error).message);
    } finally {
      setAsking(false);
    }
  }

  function jumpTo(n: number) {
    document.getElementById(`source-${n}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    setFlash(n);
    setTimeout(() => setFlash(null), 1400);
  }

  const m = result?.metrics;

  return (
    <main className="shell">
      <header className="top">
        <div>
          <h1>Mini RAG</h1>
          <p>Paste text, ask a question, get an answer grounded in your text with citations you can check.</p>
        </div>
        <div className="stack" aria-label="Providers">
          <span>Qdrant Cloud</span>
          <span>Cohere embed v4</span>
          <span>Cohere rerank v3.5</span>
          <span>Groq · gpt-oss-120b</span>
        </div>
      </header>

      <div className="grid">
        <section aria-label="Documents">
          <div className="card">
            <h2>1 · Add text</h2>
            <label className="field" htmlFor="title">Title</label>
            <input id="title" name="title" type="text" value={title} maxLength={120} placeholder="e.g. Company handbook" onChange={(e) => setTitle(e.target.value)} />
            <div className="gap" />
            <label className="field" htmlFor="text">Text <span className="hint">(Markdown headings become citation sections)</span></label>
            <textarea id="text" name="text" value={text} placeholder="Paste text here, or upload a .txt / .md file…" onChange={(e) => setText(e.target.value)} />
            <div className="row space gap">
              <div className="row">
                <input ref={fileRef} id="file" name="file" aria-label="Upload a text file" type="file" accept=".txt,.md,.markdown,text/plain,text/markdown" onChange={onFile} hidden />
                <button onClick={() => fileRef.current?.click()}>Upload file</button>
                <button className="link" onClick={loadSample}>Load sample</button>
              </div>
              <button className="primary" onClick={ingest} disabled={ingesting || !text.trim() || !namespace}>
                {ingesting && <span className="spinner" />}
                {ingesting ? "Indexing…" : "Index text"}
              </button>
            </div>
            {ingestMsg && <div className={`msg ${ingestMsg.kind}`} role="status">{ingestMsg.text}</div>}
          </div>

          <div className="card">
            <div className="row space">
              <h2 style={{ margin: 0 }}>Your documents</h2>
              {docs.length > 0 && <button className="link danger" onClick={() => removeDoc()}>Clear all</button>}
            </div>
            {docs.length === 0 ? (
              <p className="hint" style={{ marginBottom: 0 }}>Nothing indexed yet. Documents are private to this browser session.</p>
            ) : (
              <ul className="docs">
                {docs.map((d) => (
                  <li key={d.docId}>
                    <div>
                      <div className="t">{d.title}</div>
                      <div className="m">{d.chunks} chunk{d.chunks === 1 ? "" : "s"}</div>
                    </div>
                    <button className="link danger" onClick={() => removeDoc(d.docId)} aria-label={`Delete ${d.title}`}>Delete</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section aria-label="Ask">
          <div className="card">
            <h2>2 · Ask</h2>
            <form className="ask" onSubmit={(e) => { e.preventDefault(); void ask(); }}>
              <input id="question" name="question" type="text" value={query} maxLength={1000} placeholder="Ask something about your text…" onChange={(e) => setQuery(e.target.value)} aria-label="Question" />
              <button className="primary" type="submit" disabled={asking || !query.trim() || !namespace}>
                {asking && <span className="spinner" />}
                {asking ? "Thinking…" : "Ask"}
              </button>
            </form>
            <div className="examples">
              {EXAMPLES.map((e) => (
                <button key={e} onClick={() => { setQuery(e); void ask(e); }} disabled={asking}>{e}</button>
              ))}
            </div>
            <p className="hint" style={{ margin: "10px 0 0" }}>The last example is deliberately off-topic for the sample, to show the no-answer path.</p>
          </div>

          {askError && <div className="card"><div className="msg err" role="alert" style={{ margin: 0 }}>{askError}</div></div>}

          {result && (
            <>
              <div className="card" aria-live="polite">
                <h2>Answer</h2>
                <div className="funnel" title="How candidates narrow through the pipeline">
                  <span><b>{result.pipeline.retrieved}</b> retrieved</span><span className="arrow">→</span>
                  <span><b>{result.pipeline.afterMmr}</b> after MMR</span><span className="arrow">→</span>
                  <span><b>{result.pipeline.reranked}</b> reranked</span><span className="arrow">→</span>
                  <span><b>{result.pipeline.sentToLlm}</b> sent to LLM</span>
                </div>
                <div className={`answer${result.noAnswer ? " noanswer" : ""}`}>
                  <Answer text={result.answer} onCite={jumpTo} />
                </div>

                {m && (
                  <div className="metrics">
                    <div className="metric"><div className="k">Total time</div><div className="v">{m.timingsMs.total} ms</div>
                      <div className="s">embed {m.timingsMs.embed} · search {m.timingsMs.search} · mmr {m.timingsMs.mmr} · rerank {m.timingsMs.rerank} · llm {m.timingsMs.llm}</div></div>
                    <div className="metric"><div className="k">LLM tokens</div><div className="v">{m.tokens.llmPrompt} in / {m.tokens.llmCompletion} out</div>
                      <div className="s">{result.models.llm}</div></div>
                    <div className="metric"><div className="k">Embed + rerank tokens</div><div className="v">{m.tokens.embed} / {m.tokens.rerank}</div>
                      <div className="s">{result.models.embedding}</div></div>
                    <div className="metric"><div className="k">Est. cost</div><div className="v">{usd(m.estCostUsd.total)}</div>
                      <div className="s">rough list prices</div></div>
                  </div>
                )}
              </div>

              {result.sources.length > 0 && (
                <div className="card">
                  <h2>Sources ({result.sources.length})</h2>
                  <div className="sources">
                    {result.sources.map((s) => {
                      const open = expanded.has(s.n);
                      return (
                        <article key={s.n} id={`source-${s.n}`} className={`source${s.cited ? " cited" : ""}${flash === s.n ? " flash" : ""}${open ? "" : " collapsed"}`}>
                          <div className="head">
                            <span className="num">{s.n}</span>
                            <span className="title">{s.title}</span>
                            <span className="where">{s.section ? `${s.section} · ` : ""}chunk {s.position + 1}/{s.totalChunks} · {s.source}</span>
                            {s.cited && <span className="badge">cited</span>}
                            <span className="scores" title="rerank relevance · vector cosine similarity">rr {s.rerankScore.toFixed(3)} · cos {s.vectorScore.toFixed(3)}</span>
                          </div>
                          <p>{s.text}</p>
                          <button className="link" onClick={() => setExpanded((prev) => { const next = new Set(prev); if (next.has(s.n)) next.delete(s.n); else next.add(s.n); return next; })}>
                            {open ? "Show less" : "Show full chunk"}
                          </button>
                        </article>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}

          {!result && !askError && !asking && (
            <div className="card empty">Answers appear here with numbered citations that link to the exact source chunks.</div>
          )}
        </section>
      </div>

      <footer>Retrieval → MMR → rerank → grounded answer. Cost figures are rough estimates, not billing data.</footer>
    </main>
  );
}
