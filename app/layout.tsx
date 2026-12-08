import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Mini RAG — grounded answers with citations",
  description: "Paste text, ask a question. Retrieval (Qdrant + MMR) → rerank (Cohere) → answer (Groq) with inline citations.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
