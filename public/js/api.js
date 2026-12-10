/* Client API v1 — un seul point d'entrée pour tous les appels réseau. */

export class ApiError extends Error {
  constructor(message, { status = 0, code = "NETWORK", details = null } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let unauthorizedHandler = null;
/** Branché par app.js : redirige vers /login quand la session a expiré. */
export function onUnauthorized(fn) { unauthorizedHandler = fn; }

function buildQuery(query) {
  if (!query) return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const s = params.toString();
  return s ? `?${s}` : "";
}

export async function request(path, { method = "GET", body, query, signal } = {}) {
  const url = `/api/v1${path}${buildQuery(query)}`;
  const init = {
    method,
    credentials: "same-origin",
    signal,
    headers: body === undefined ? { accept: "application/json" } : { accept: "application/json", "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  };
  let res;
  try {
    res = await fetch(url, init);
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    // Une lecture peut échouer sur une coupure brève : un seul nouvel essai, jamais sur une écriture.
    if (method === "GET") {
      try {
        await new Promise((r) => setTimeout(r, 150));
        res = await fetch(url, init);
      } catch {
        throw new ApiError("Réseau indisponible. Vérifiez la connexion au serveur.", { status: 0, code: "NETWORK" });
      }
    } else {
      throw new ApiError("Réseau indisponible. Vérifiez la connexion au serveur.", { status: 0, code: "NETWORK" });
    }
  }

  const text = await res.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = null; }
  }

  if (!res.ok) {
    const err = data?.error ?? {};
    if (res.status === 401 && unauthorizedHandler && !path.startsWith("/auth/")) unauthorizedHandler();
    throw new ApiError(err.message || `Erreur ${res.status}.`, {
      status: res.status,
      code: err.code || "HTTP_ERROR",
      details: err.details ?? null,
    });
  }
  return data;
}

export const api = {
  get: (path, query) => request(path, { query }),
  post: (path, body) => request(path, { method: "POST", body: body ?? {} }),
  patch: (path, body) => request(path, { method: "PATCH", body: body ?? {} }),
  del: (path) => request(path, { method: "DELETE" }),
};

/** Télécharge un export protégé (cookie de session) et renvoie son nom. */
export async function download(path, query) {
  const res = await fetch(`/api/v1${path}${buildQuery(query)}`, { credentials: "same-origin" });
  if (!res.ok) {
    let message = `Export impossible (${res.status}).`;
    try { const data = await res.json(); message = data?.error?.message || message; } catch { /* ignore */ }
    throw new ApiError(message, { status: res.status, code: "EXPORT" });
  }
  const disposition = res.headers.get("content-disposition") || "";
  const match = /filename="([^"]+)"/.exec(disposition);
  const filename = match ? match[1] : "export.csv";
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return filename;
}
