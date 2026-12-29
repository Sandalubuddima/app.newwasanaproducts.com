"use client";

import { en } from "@/i18n/en";
import { si } from "@/i18n/si";

/** Shown only if the root layout itself fails, so it uses no shared styles or context. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="si">
      <body style={{ fontFamily: "sans-serif", padding: 24, textAlign: "center" }}>
        <h1>{si.errorTitle}</h1>
        <p>{en.errorTitle}</p>
        <button onClick={() => retry()} style={{ padding: "12px 24px", fontSize: 16 }}>
          {si.retry} / {en.retry}
        </button>
      </body>
    </html>
  );
}
