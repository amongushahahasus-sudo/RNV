const configUrl = new URL("./supabase-config.json", import.meta.url);
const sdkUrl = new URL("./assets/supabase-2.120.0.js", import.meta.url);
const sdkIntegrity = "sha384-52qrr4g2otI6DO3GY9aVkrMvpcIQmZsUFXzMF3SqV/x7cWDxfdXmNBaNj1lio1MV";
const timeoutMs = 10_000;

let pendingClient;
let pendingSdk;

function projectUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && /^[a-z0-9-]+\.supabase\.co$/.test(url.hostname)
        && !url.username && !url.password && !url.port && url.pathname === "/" && !url.search && !url.hash) {
      return url;
    }
  } catch {
    return null;
  }
  return null;
}

function decodeJwtPart(part) {
  const bytes = Uint8Array.from(atob(part.replace(/-/g, "+").replace(/_/g, "/")), (character) => character.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

function isBrowserKey(key, url) {
  if (typeof key !== "string") return false;
  if (/^sb_publishable_[a-zA-Z0-9_-]{20,}$/.test(key)) return true;
  if (!/^[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$/.test(key)) return false;
  try {
    const [encodedHeader, encodedPayload] = key.split(".");
    const header = decodeJwtPart(encodedHeader);
    const payload = decodeJwtPart(encodedPayload);
    return header.alg === "HS256" && payload.iss === "supabase" && payload.role === "anon"
      && payload.ref === url.hostname.split(".")[0] && Number.isFinite(payload.exp)
      && payload.exp * 1000 > Date.now();
  } catch {
    return false;
  }
}

function loadSdk() {
  pendingSdk ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = sdkUrl.href;
    script.integrity = sdkIntegrity;
    const timeout = setTimeout(fail, timeoutMs);
    function fail() {
      clearTimeout(timeout);
      script.remove();
      reject(new Error("Supabase SDK unavailable"));
    }
    script.addEventListener("error", fail, { once: true });
    script.addEventListener("load", () => {
      if (typeof window.supabase?.createClient !== "function") return fail();
      clearTimeout(timeout);
      resolve(window.supabase);
    }, { once: true });
    document.head.append(script);
  }).catch((error) => {
    pendingSdk = undefined;
    throw error;
  });
  return pendingSdk;
}

async function createConfiguredClient() {
  if (!window.isSecureContext || !["http:", "https:"].includes(configUrl.protocol)) return null;
  const response = await fetch(configUrl, { cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) return null;
  const config = await response.json();
  const url = projectUrl(config?.url);
  const key = typeof config?.publishableKey === "string" ? config.publishableKey.trim() : "";
  if (!url || !isBrowserKey(key, url)) return null;
  const sdk = await loadSdk();
  const scope = encodeURIComponent(new URL("./", configUrl).pathname);
  return sdk.createClient(url.origin, key, {
    auth: {
      flowType: "pkce",
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storageKey: `mango-rnv-${url.hostname}-${scope}`,
    },
    global: {
      fetch: (input, options) => fetch(input, {
        ...options,
        signal: options?.signal ?? AbortSignal.timeout(15_000),
      }),
    },
  });
}

export function getSupabase() {
  pendingClient ??= createConfiguredClient().catch(() => null).then((client) => {
    if (!client) pendingClient = undefined;
    return client;
  });
  return pendingClient;
}
