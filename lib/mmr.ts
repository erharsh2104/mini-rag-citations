export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom === 0 ? 0 : dot / denom;
}

export function mmr(queryVector: number[], vectors: number[][], k: number, lambda: number): number[] {
  const n = vectors.length;
  const take = Math.min(k, n);
  const relevance = vectors.map((v) => cosine(queryVector, v));
  const selected: number[] = [];
  const remaining = new Set<number>(Array.from({ length: n }, (_, i) => i));

  while (selected.length < take) {
    let best = -1;
    let bestScore = -Infinity;
    for (const i of remaining) {
      let redundancy = 0;
      for (const j of selected) redundancy = Math.max(redundancy, cosine(vectors[i], vectors[j]));
      const score = lambda * relevance[i] - (1 - lambda) * redundancy;
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    selected.push(best);
    remaining.delete(best);
  }
  return selected;
}
