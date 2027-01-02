"use client";

import { useState } from "react";
import { Check, Code2, Copy } from "lucide-react";

export function ApiSnippetsCard({ fromEmail, trafficType }: { fromEmail: string; trafficType: string }) {
  const [lang, setLang] = useState<"curl" | "node" | "python">("curl");
  const [copied, setCopied] = useState(false);

  const safeFrom = fromEmail || "alerts@yourdomain.com";
  const payload = `{
  "version": "1.0",
  "userName": "YOUR_USERNAME",
  "password": "YOUR_PASSWORD",
  "includeFooter": "${trafficType === "promotional" ? "yes" : "no"}",
  "requestType": "Single",
  "message": {
    "custRef": "otp-1001",
    "fromEmail": "${safeFrom}",
    "fromName": "Unicorn Auth",
    "replyTo": "${safeFrom}",
    "recipient": "user@example.com",
    "subject": "Your verification code is {{code}}",
    "html": "<p>Your code is <strong>{{code}}</strong>. Expires in 10 minutes.</p>",
    "text": "Your code is {{code}}. Expires in 10 minutes.",
    "templateValues": { "code": "482910" }
  }
}`;

  const snippets: Record<"curl" | "node" | "python", string> = {
    curl: `curl -X POST https://api.theunicorn.global/sendEmail \\\n  -H "Content-Type: application/json" \\\n  -d '${payload}'`,
    node: `await fetch("https://api.theunicorn.global/sendEmail", {\n  method: "POST",\n  headers: { "Content-Type": "application/json" },\n  body: JSON.stringify(${payload}),\n});`,
    python: `import requests\n\nrequests.post(\n  "https://api.theunicorn.global/sendEmail",\n  json=${payload.replaceAll('"no"', '"no"').replaceAll('"yes"', '"yes"')},\n)`,
  };

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(snippets[lang]);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="cb-pane p-5" aria-label="Developer API quick start">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--cb-well)]">
            <Code2 size={17} />
          </span>
          <div>
            <h2 className="text-[16px] font-semibold tracking-[-0.01em]">Quick OTP API Integration</h2>
            <p className="cb-muted text-xs">Copy &amp; paste to send priority-0 transactional emails from your backend.</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-full bg-[var(--cb-well)] p-0.5 text-xs font-semibold">
            {(["curl", "node", "python"] as const).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setLang(item)}
                className={`rounded-full px-3 py-1 transition ${
                  lang === item ? "bg-[var(--cb-pill)] text-[var(--cb-on-pill)]" : "cb-muted"
                }`}
              >
                {item === "curl" ? "cURL" : item === "node" ? "Node.js" : "Python"}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => void copyCode()} className="cb-btn h-8 px-3 text-xs">
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>
      <pre className="cb-result max-h-72 overflow-auto text-[12px] leading-relaxed">{snippets[lang]}</pre>
    </section>
  );
}
