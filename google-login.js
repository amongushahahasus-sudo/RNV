const dialog = document.getElementById("account-dialog");
const trigger = document.getElementById("open-account");
const label = document.getElementById("account-label");
const title = document.getElementById("account-title");
const status = document.getElementById("account-status");
const button = document.getElementById("google-signin-button");
const profile = document.getElementById("account-profile");
const name = document.getElementById("account-name");
const logout = document.getElementById("account-logout");

let loading = false;
let ready = false;
let expiryTimer;

function message(text) {
  status.textContent = text;
  status.hidden = !text;
}

function accountTitle(text) {
  label.textContent = text;
  title.textContent = text;
  trigger.setAttribute("aria-label", text);
}

function loadGoogle() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    const timeout = setTimeout(fail, 10_000);
    function fail() {
      clearTimeout(timeout);
      script.remove();
      reject(new Error("Google Identity Services is unavailable"));
    }
    script.addEventListener("error", fail, { once: true });
    script.addEventListener("load", () => {
      const sdk = window.google?.accounts?.id;
      if (!sdk) return fail();
      clearTimeout(timeout);
      resolve(sdk);
    }, { once: true });
    document.head.append(script);
  });
}

function base64url(value) {
  return Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
}

async function verifyCredential(credential, clientId, nonce) {
  const segments = credential.split(".");
  if (segments.length !== 3 || segments.some((segment) => !segment)) throw new Error("Invalid Google ID token");
  const [header, payload, signature] = segments;
  const decode = new TextDecoder();
  const { alg, kid } = JSON.parse(decode.decode(base64url(header)));
  const claims = JSON.parse(decode.decode(base64url(payload)));
  if (alg !== "RS256" || typeof kid !== "string" || claims.aud !== clientId || claims.nonce !== nonce
      || !["https://accounts.google.com", "accounts.google.com"].includes(claims.iss)
      || typeof claims.sub !== "string" || !claims.sub || !Number.isSafeInteger(claims.exp)) {
    throw new Error("Invalid Google ID token");
  }

  const response = await fetch("https://www.googleapis.com/oauth2/v3/certs", {
    credentials: "omit", signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error("Google public keys are unavailable");
  const { keys } = await response.json();
  const jwk = keys.find((key) => key.kid === kid && key.kty === "RSA" && key.use === "sig");
  if (!jwk) throw new Error("Google signing key not found");
  const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("jwk", jwk, algorithm, false, ["verify"]);
  const valid = await crypto.subtle.verify(algorithm, key, base64url(signature), new TextEncoder().encode(`${header}.${payload}`));
  if (!valid || claims.exp * 1000 <= Date.now()) throw new Error("Invalid Google ID token");
  return claims;
}

function clearProfile(text) {
  clearTimeout(expiryTimer);
  accountTitle("Googleログイン");
  name.textContent = "";
  profile.hidden = true;
  button.hidden = false;
  message(text);
}

async function signIn({ credential }, clientId, nonce) {
  if (button.hidden || !credential) return;
  button.hidden = true;
  message("ログインを確認中…");
  try {
    const claims = await verifyCredential(credential, clientId, nonce);
    name.textContent = typeof claims.name === "string" && claims.name.trim() ? claims.name : "Google アカウント";
    accountTitle("アカウント");
    profile.hidden = false;
    message("");
    // Keep the session in this app window, without storing the Google credential.
    expiryTimer = setTimeout(() => clearProfile("ログインの有効期限が切れました。再度ログインしてください。"),
      claims.exp * 1000 - Date.now());
    if (dialog.open) logout.focus();
  } catch {
    button.hidden = false;
    message("ログインを確認できませんでした。もう一度お試しください。");
  }
}

async function prepareSignIn() {
  if (loading || ready) return;
  loading = true;
  message("Googleログインを読み込み中…");
  try {
    const response = await fetch(new URL("./google-config.json", import.meta.url), {
      cache: "no-store", signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("Login configuration is unavailable");
    const { clientId } = await response.json();
    if (typeof clientId !== "string" || !/^[a-z0-9_-]+\.apps\.googleusercontent\.com$/i.test(clientId)) {
      message("Googleログインは準備中です。時刻表や運行情報はそのまま利用できます。");
      return;
    }

    const sdk = await loadGoogle();
    const nonce = crypto.randomUUID();
    sdk.initialize({ client_id: clientId, nonce, callback: (response) => signIn(response, clientId, nonce) });
    button.hidden = false;
    sdk.renderButton(button, { theme: "outline", size: "large", text: "signin_with", locale: "ja", width: 232 });
    message("");
    ready = true;
  } catch {
    button.hidden = true;
    message("Googleログインを読み込めませんでした。接続を確認して開き直してください。");
  } finally {
    loading = false;
  }
}

trigger.addEventListener("click", () => {
  dialog.showModal();
  prepareSignIn();
});

logout.addEventListener("click", () => {
  window.google?.accounts?.id.disableAutoSelect();
  clearProfile("ログアウトしました。");
  dialog.querySelector("button").focus();
});
