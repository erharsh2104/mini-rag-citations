import { handle, rateLimit, readJson } from "../../../lib/route";
import { answerQuery, validateNamespace } from "../../../lib/rag";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  return handle("POST /api/query", async () => {
    rateLimit(req, "query", 30);
    const body = await readJson<{ namespace?: string; query?: string }>(req);
    const namespace = validateNamespace(body.namespace);
    return answerQuery({ namespace, query: body.query ?? "" });
  });
}
