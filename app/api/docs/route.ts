import { ApiError } from "../../../lib/errors";
import { handle, rateLimit } from "../../../lib/route";
import { validateNamespace } from "../../../lib/rag";
import { deleteDocument, listDocuments } from "../../../lib/qdrant";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function GET(req: Request) {
  return handle("GET /api/docs", async () => {
    rateLimit(req, "docs", 60);
    const ns = validateNamespace(new URL(req.url).searchParams.get("namespace"));
    return { documents: await listDocuments(ns) };
  });
}

export async function DELETE(req: Request) {
  return handle("DELETE /api/docs", async () => {
    rateLimit(req, "docs", 60);
    const url = new URL(req.url);
    const ns = validateNamespace(url.searchParams.get("namespace"));
    const docId = url.searchParams.get("docId") || undefined;
    if (docId && !/^[a-f0-9]{16}$/.test(docId)) {
      throw new ApiError(400, "bad_doc_id", "Invalid document id.");
    }
    await deleteDocument(ns, docId);
    return { ok: true };
  });
}
