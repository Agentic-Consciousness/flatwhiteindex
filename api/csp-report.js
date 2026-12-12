// Receives Content-Security-Policy violation reports from browsers and writes
// a short line to the runtime log, so the Report-Only policy in vercel.json can
// be checked before it is enforced. Query strings are dropped from URLs.

export const config = { runtime: "nodejs" };

const MAX_BODY = 16 * 1024;
const MAX_REPORTS = 20;

function clean(value) {
  const text = String(value ?? "");
  try {
    const url = new URL(text);
    return `${url.origin}${url.pathname}`.slice(0, 200);
  } catch {
    return text.slice(0, 200);
  }
}

function summarise(r) {
  return {
    page: clean(r["document-uri"] ?? r.documentURL),
    blocked: clean(r["blocked-uri"] ?? r.blockedURL),
    directive: clean(r["effective-directive"] ?? r.effectiveDirective ?? r["violated-directive"]),
    source: clean(r["source-file"] ?? r.sourceFile),
    line: Number(r["line-number"] ?? r.lineNumber) || undefined,
    sample: clean(r["script-sample"] ?? r.sample).slice(0, 60) || undefined,
    mode: clean(r.disposition) || undefined,
  };
}

export function reportsFrom(body) {
  if (Array.isArray(body)) {
    // Reporting API: [{ type: "csp-violation", body: {...} }, ...]
    return body
      .filter((x) => x && typeof x === "object" && x.type === "csp-violation")
      .map((x) => x.body ?? {});
  }
  if (body && typeof body === "object" && body["csp-report"] && typeof body["csp-report"] === "object") {
    // report-uri: { "csp-report": {...} }
    return [body["csp-report"]];
  }
  return [];
}

function parse(body) {
  if (body == null) return null;
  if (Buffer.isBuffer(body)) body = body.toString("utf8");
  if (typeof body === "string") {
    if (body.length > MAX_BODY) return null;
    return JSON.parse(body);
  }
  return body;
}

export default function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  if (Number(req.headers["content-length"] || 0) > MAX_BODY) return res.status(413).end();
  try {
    for (const r of reportsFrom(parse(req.body)).slice(0, MAX_REPORTS)) {
      console.warn("csp-violation", JSON.stringify(summarise(r)));
    }
  } catch {
    // Ignore bodies that are not JSON.
  }
  res.status(204).end();
}
