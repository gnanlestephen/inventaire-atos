/* Routeur léger basé sur le hash (aucune dépendance). */
import { session } from "./session.js";
import { view, errorPanel, loading, $ } from "./ui.js";

const routes = [];

export function route(pattern, handler, { module } = {}) {
  const parts = pattern.split("/").filter(Boolean);
  routes.push({ parts, handler, module });
}

/** Décode `#/route/:id?filtre=valeur`. `#/` et `#` valent le tableau de bord. */
export function parseHash() {
  const raw = location.hash.replace(/^#/, "");
  const [pathPart, queryPart] = raw.split("?");
  const path = pathPart === "" || pathPart === "/" ? "/dashboard" : pathPart;
  const segments = path.split("/").filter(Boolean);
  const params = Object.fromEntries(new URLSearchParams(queryPart || ""));
  return { segments, params, path };
}

function match(segments) {
  for (const r of routes) {
    if (r.parts.length !== segments.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < r.parts.length; i += 1) {
      const p = r.parts[i];
      if (p.startsWith(":")) params[p.slice(1)] = decodeURIComponent(segments[i]);
      else if (p !== segments[i]) { ok = false; break; }
    }
    if (ok) return { route: r, params };
  }
  return null;
}

export async function renderRoute() {
  const { segments, params } = parseHash();
  const found = match(segments);
  const el = $("#view");
  el.innerHTML = "";
  el.dataset.route = segments[0] || "dashboard";
  document.body.dataset.render = String(Number(document.body.dataset.render || 0) + 1);
  document.title = "ATOS INVENTORY";
  $("#pageActions").innerHTML = "";

  // Navigation : marque l'entrée active.
  const navKey = segments.slice(0, 2).join("/");
  document.querySelectorAll(".nav-item").forEach((b) => {
    const active = b.dataset.route === navKey || b.dataset.route === segments[0];
    if (active) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });

  if (!found) {
    errorPanel({ message: "Page inconnue.", status: 404 }, `<a class="btn" href="#/dashboard">Retour au tableau de bord</a>`);
    return;
  }
  if (found.route.module && !session.canRead(found.route.module)) {
    $("#pageTitle").textContent = "Accès refusé";
    $("#pageSub").textContent = "Votre rôle ne donne pas accès à ce module.";
    view(`<div class="card"><div class="card-body">
      <div class="notice bad">Accès refusé. Le serveur vérifie aussi chaque requête.</div>
      <p class="mt-16"><a class="btn btn-primary" href="#/dashboard">Retour au tableau de bord</a></p>
    </div></div>`);
    return;
  }

  loading();
  try {
    await found.route.handler({ ...found.params, ...params, params, segments });
  } catch (err) {
    if (err?.name === "AbortError") return;
    console.error("[route]", err);
    errorPanel(err, `<button class="btn btn-primary" id="retryLoad">Réessayer</button>`);
    $("#retryLoad")?.addEventListener("click", () => renderRoute());
  }
  if (window.scrollY > 0) window.scrollTo({ top: 0 });
}

export function startRouter() {
  window.addEventListener("hashchange", renderRoute);
  if (!location.hash) history.replaceState(null, "", "#/dashboard");
  return renderRoute();
}
