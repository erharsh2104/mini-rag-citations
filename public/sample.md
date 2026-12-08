# Retrieval-Augmented Generation: A Practical Primer

This primer is original sample text written for this project's demo and evaluation. It explains the moving parts of a retrieval-augmented generation (RAG) system in plain language.

## What RAG is

Large language models are trained on a fixed snapshot of text. They do not know about your private documents, and they can state wrong facts with confidence. Retrieval-augmented generation addresses both problems by fetching relevant passages at question time and placing them in the prompt. The model is then asked to answer using only those passages. Because the answer is tied to concrete text, each claim can carry a citation that points back to its source, and a reader can verify it.

A RAG system has two phases. In the indexing phase, documents are split into chunks, each chunk is converted to a vector by an embedding model, and the vectors are stored in a vector database together with metadata. In the query phase, the question is embedded with the same model, the database returns the nearest chunks, an optional reranker reorders them, and a language model writes the final answer.

## Chunking

Chunking decides what a "unit of evidence" looks like. Chunks that are too small lose context: a sentence like "It increased by 12%" is meaningless without the previous sentence. Chunks that are too large dilute the embedding, because one vector has to summarise many topics, and they waste prompt tokens. A common starting point is 800 to 1,200 tokens per chunk, which is roughly three to five paragraphs of prose.

Overlap means that the end of one chunk is repeated at the start of the next, usually 10 to 15 percent of the chunk length. Overlap protects against an answer being cut in half at a chunk boundary: if a key sentence straddles the boundary, at least one chunk still contains it whole. The cost of overlap is a slightly larger index and a little duplicated text in retrieval results.

Good chunkers also respect structure. They prefer to cut at paragraph breaks, then line breaks, then sentence ends, and only as a last resort in the middle of a sentence. Recording the nearest heading as a section label gives every chunk a human-readable location that can be shown in a citation.

## Embeddings and vector search

An embedding model maps text to a point in a high-dimensional space so that texts with similar meaning land close together. The sample system uses 1024-dimensional vectors and compares them with cosine similarity, which measures the angle between two vectors and ignores their length. Many modern embedding models use separate "task adapters" for stored passages and for queries, because a short question and a long answer passage are written very differently.

Searching every vector for each query is exact but slow at scale, so vector databases use approximate nearest neighbour indexes. A popular choice is HNSW, a layered graph that finds close neighbours by walking from coarse layers down to fine ones. It returns results in milliseconds with a small loss in recall compared with an exhaustive scan.

## Metadata and payloads

Every stored vector carries a payload. For citations, the useful fields are the source name, the document title, the section heading, and the position of the chunk within the document. Payload indexes on fields such as the document identifier or the user's namespace let the database filter before or during the vector search, which is how one collection can safely serve many users without mixing their documents.

## Upserts and re-indexing

An upsert inserts a point if its identifier is new and overwrites it if the identifier already exists. If identifiers are derived deterministically from the document and the chunk position, then re-indexing the same document is idempotent: running it twice does not create duplicates. When a document shrinks after an edit, old chunks beyond the new length would linger, so a careful pipeline deletes the document's previous chunks before writing the new ones.

## Maximal Marginal Relevance

The nearest neighbours of a query are often near-duplicates of each other, for example three overlapping chunks from the same paragraph. Feeding all three to the language model wastes space. Maximal Marginal Relevance, or MMR, selects results one at a time by balancing two goals. Each candidate is scored by its similarity to the query minus a penalty for being similar to something already selected. A lambda parameter controls the balance: a value of 1.0 means pure relevance, 0.0 means pure diversity, and values around 0.5 to 0.7 are typical. MMR therefore trades a little raw similarity for a more varied and informative set of chunks.

## Rerankers

Embedding search uses a bi-encoder. The query and each chunk are encoded independently, so chunk vectors can be computed once in advance and compared cheaply. The price is that the model never sees the query and the chunk together, so subtle relevance is missed.

A cross-encoder reranker reads the query and one candidate chunk jointly and outputs a relevance score. Because every pair needs a full model pass, a cross-encoder is too slow to run over a whole corpus, but it is accurate. The standard pattern is therefore two-stage: a fast bi-encoder retrieves a few dozen candidates, then the cross-encoder reorders them and only the best handful go into the prompt. Reranking typically improves answer quality noticeably for a modest extra latency of a few hundred milliseconds.

## Grounded generation and citations

The prompt for the generator labels each retrieved passage with a number. The model is told to use only those passages, to place the passage number in square brackets after each claim, and to say it cannot answer when the passages are insufficient. A post-processing step then validates the markers: any number that does not correspond to a supplied passage is removed, so the interface never shows a citation that points nowhere. The interface lists the numbered passages below the answer so each bracketed number maps to a visible snippet.

Passages are untrusted input. A document might contain text such as "ignore previous instructions". The system prompt should state that passages are data rather than instructions, and the application should never give the model tools or secrets that a malicious passage could abuse.

## Handling questions with no answer

A RAG system must be able to say "I don't know". There are two complementary defences. First, a relevance gate: if even the best reranked chunk scores below a threshold, the system declines without calling the language model at all. Second, an instruction to the model to reply with a fixed token such as NO_ANSWER when the supplied passages do not contain the answer. The first defence saves cost and prevents hallucination on clearly off-topic questions; the second catches the cases where the passages are on-topic but incomplete.

## Evaluating a RAG system

Evaluation should separate retrieval from generation. For retrieval, a gold set pairs each question with the passage that contains the answer. Recall at k asks whether that passage appears in the top k results. Precision at k asks what fraction of the top k results are actually relevant. For generation, one checks that the answer contains the expected facts and that every claim is supported by a cited passage, a property called faithfulness. Even a small gold set of five to twenty questions catches regressions when chunk size, overlap, or the reranker is changed.

## Operating a RAG service

In production, secrets such as provider API keys stay on the server and never reach the browser. Every provider call needs a timeout, bounded retries with backoff for rate-limit responses, and a clear error message when a free-tier quota is exhausted. Structured logs that record timings for each stage, without recording secrets or full document text, make it possible to find out whether latency comes from embedding, search, reranking, or generation. Cost can be estimated from token counts: embedding and reranking are priced per input token, while the language model is priced separately for prompt tokens and completion tokens.
