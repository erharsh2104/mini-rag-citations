import { handle, rateLimit, readJson } from "../../../lib/route";
import { ingestDocument, validateNamespace } from "../../../lib/rag";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  return handle("POST /api/ingest", async () => {
    rateLimit(req, "ingest", 12);
    const body = await readJson<{ namespace?: string; title?: string; text?: string; source?: string }>(req);
    const namespace = validateNamespace(body.namespace);
    return ingestDocument({
      namespace,
      title: body.title ?? "",
      text: body.text ?? "",
      source: body.source,
    });
  });
}
