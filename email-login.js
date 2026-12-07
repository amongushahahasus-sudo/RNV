import { getSupabase } from "./backend.js";

const dialog = document.getElementById("account-dialog");
const trigger = document.getElementById("open-account");
const form = document.getElementById("email-login-form");
const input = document.getElementById("email-login-address");
const send = document.getElementById("email-login-send");
const message = document.getElementById("email-login-message");
const retry = document.getElementById("email-login-retry");
const profile = document.getElementById("email-login-profile");
const profileEmail = document.getElementById("email-login-profile-address");
const logout = document.getElementById("email-login-logout");

const redirectTo = new URL("./", import.meta.url).href;
const callbackUrl = new URL(window.location.href);
const callbackHash = new URLSearchParams(callbackUrl.hash.slice(1));
const tokenHash = callbackUrl.searchParams.get("type") === "email" ? callbackUrl.searchParams.get("token_hash") : null;
const callbackError = callbackUrl.searchParams.has("error_code") || callbackHash.has("error_code");
const loginCallback = Boolean(tokenHash || callbackUrl.searchParams.has("code") || callbackError);

let client;
let loading = false;
let busy = false;
let signedIn = false;

function showMessage(text) {
  message.textContent = text;
  message.hidden = !text;
}

function updateControls() {
  input.disabled = !client || loading || busy;
  send.disabled = input.disabled;
  logout.disabled = loading || busy;
  form.hidden = signedIn;
  profile.hidden = !signedIn;
}

function showSession(session) {
  signedIn = Boolean(session?.user);
  profileEmail.textContent = signedIn ? session.user.email || "メールアカウント" : "";
  if (signedIn) input.value = "";
  updateControls();
}

function cleanCallback() {
  const url = new URL(window.location.href);
  for (const key of ["code", "sb_flow_id", "token_hash", "type", "error", "error_code", "error_description"]) {
    url.searchParams.delete(key);
  }
  if (callbackHash.has("error_code")) url.hash = "";
  window.history.replaceState(window.history.state, "", url);
}

async function prepareEmailLogin() {
  if (loading || client) return;
  loading = true;
  retry.hidden = true;
  updateControls();
  showMessage("メールログインを確認中…");
  try {
    const configured = await getSupabase();
    if (!configured) {
      retry.hidden = false;
      showMessage(navigator.onLine
        ? "メールログインは準備中です。設定が完了したら再読み込みしてください。"
        : "インターネットに接続して、もう一度お試しください。");
      return;
    }

    const { data, error } = tokenHash
      ? await configured.auth.verifyOtp({ type: "email", token_hash: tokenHash })
      : await configured.auth.getSession();
    if (error && !loginCallback) throw error;
    client = configured;
    showSession(data?.session);
    if (loginCallback) {
      showMessage(signedIn && !error && !callbackError
        ? "メールでログインしました。"
        : "リンクを確認できませんでした。送信したブラウザで開くか、リンクを再送してください。");
      cleanCallback();
    } else {
      showMessage("");
    }
    client.auth.onAuthStateChange((event, session) => {
      const wasSignedIn = signedIn;
      showSession(session);
      if (event === "SIGNED_IN" && signedIn && !wasSignedIn) showMessage("メールでログインしました。");
      if (event === "SIGNED_OUT" && wasSignedIn && !busy) showMessage("メールログインが終了しました。");
    });
  } catch {
    retry.hidden = false;
    showMessage("メールログインを確認できませんでした。接続を確認して再読み込みしてください。");
  } finally {
    loading = false;
    updateControls();
  }
}

function sendFailure(error) {
  if (error?.status === 429) return "送信回数の上限に達しました。少し待ってからお試しください。";
  if (error?.code === "email_address_not_authorized") return "このメールアドレスには送信できません。";
  return "ログインリンクを送信できませんでした。メールアドレスと接続を確認してお試しください。";
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!client || busy || !form.reportValidity()) return;
  busy = true;
  updateControls();
  showMessage("ログインリンクを送信中…");
  try {
    const { error } = await client.auth.signInWithOtp({
      email: input.value.trim(),
      options: { emailRedirectTo: redirectTo },
    });
    if (error) throw error;
    showMessage("ログインリンクを送信しました。受信したメールのリンクを、このブラウザで開いてください。");
  } catch (error) {
    showMessage(sendFailure(error));
  } finally {
    busy = false;
    updateControls();
  }
});

logout.addEventListener("click", async () => {
  if (!client || busy) return;
  busy = true;
  updateControls();
  try {
    const { error } = await client.auth.signOut({ scope: "local" });
    if (error) throw error;
    showSession(null);
    showMessage("メールアカウントからログアウトしました。");
  } catch {
    showMessage("ログアウトできませんでした。再度お試しください。");
  } finally {
    busy = false;
    updateControls();
    if (dialog.open && !signedIn) input.focus();
  }
});

trigger.addEventListener("click", prepareEmailLogin);
retry.addEventListener("click", prepareEmailLogin);
if (loginCallback) {
  if (!dialog.open) dialog.showModal();
  prepareEmailLogin();
}
