const installDialog = document.getElementById("install-dialog");
const installButton = document.getElementById("pwa-install");
const help = document.getElementById("pwa-install-help");
const status = document.getElementById("pwa-install-status");
const external = document.getElementById("pwa-install-external");

const appName = document.querySelector('meta[name="apple-mobile-web-app-title"]')?.content || "mango RNV";
const appRoot = new URL("./", import.meta.url);
const standalone = matchMedia("(display-mode: standalone)");
const embedded = window.self !== window.top;
const userAgent = navigator.userAgent;
const appleMobile = /iPad|iPhone|iPod/i.test(userAgent)
  || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const chromium = /Chrom(?:e|ium)|CriOS|Edg|OPR/i.test(userAgent);
const safari = navigator.vendor.includes("Apple") && !chromium && !/FxiOS/i.test(userAgent);
const fileCopy = location.protocol === "file:";

let browserPrompt = null;
let prompting = false;
let installed = false;
let offlineReady = false;
let workerFailed = false;
let outcome = "";

function appIsOpen() {
  return standalone.matches || navigator.standalone === true;
}

function instructions(canPrompt) {
  if (appIsOpen() || installed) return `ホーム画面やアプリ一覧から ${appName} を開けます。`;
  if (fileCopy) return "保存したファイルをブラウザで開いて使えます。アプリとして追加する場合は、ウェブ版を開いてください。";
  if (canPrompt || prompting) return "「インストール」を押し、ブラウザの案内に従ってください。";
  if (embedded) return external ? "「ブラウザで開く」でページを開いてから、ブラウザのメニューで追加してください。"
    : "プレビューのリンクをブラウザの新しいタブで開いてから、ブラウザのメニューで追加してください。";
  if (!window.isSecureContext) return "HTTPS のページか、この端末で起動した localhost をブラウザで開いてください。";
  if (appleMobile) return "Safariでこのページを開き、共有ボタンから「ホーム画面に追加」を選びます。「Webアプリとして開く」が表示されたらオンにして追加してください。";
  if (safari) return "Safariの「ファイル」メニューから「Dockに追加」を選んでください。項目が表示されない場合は、ChromeやEdgeでも追加できます。";
  if (chromium) return "アドレスバーのインストールアイコンを押すか、メニューの「ページをアプリとしてインストール」や「ホーム画面に追加」を選んでください。";
  return "ブラウザのメニューに「アプリをインストール」や「ホーム画面に追加」が表示される場合は、その項目を選んでください。ChromeやEdgeでも追加できます。";
}

function installState(canPrompt) {
  if (appIsOpen()) return "アプリとして起動中です。";
  if (installed) return `${appName} の追加が完了しました。`;
  if (prompting) return "ブラウザの追加画面を開いています。";
  if (outcome) return outcome;
  if (fileCopy) return "ダウンロード版を表示中です。";
  if (canPrompt) return `このブラウザに ${appName} を追加できます。`;
  if (embedded) return "プレビューを表示中です。";
  if (workerFailed) return "アプリの準備に失敗しました。ページを再読み込みして再試行できます。";
  return "";
}

function renderInstallPanel() {
  if (!installDialog) return;
  const canPrompt = !!browserPrompt && !appIsOpen() && !installed;
  help.textContent = instructions(canPrompt);
  status.textContent = [
    installState(canPrompt),
    offlineReady ? "読み込み済みの時刻表はオフラインでも使えます。" : "",
  ].filter(Boolean).join(" ");
  status.hidden = !status.textContent;
  installButton.hidden = appIsOpen() || installed || !(canPrompt || prompting);
  installButton.disabled = prompting;
  if (external) external.hidden = !embedded || fileCopy || canPrompt || appIsOpen() || installed;
}

if (installDialog) {
  status.tabIndex = -1;
  if (external && !fileCopy) external.href = appRoot;

  document.addEventListener("click", (event) => {
    if (!event.target.closest("#open-install, [data-open-install]")) return;
    event.preventDefault();
    renderInstallPanel();
    if (!installDialog.open) installDialog.showModal();
  });

  installDialog.addEventListener("click", (event) => {
    if (event.target !== installDialog) return;
    const rect = installDialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right
      || event.clientY < rect.top || event.clientY > rect.bottom) installDialog.close();
  });

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    browserPrompt = event;
    outcome = "";
    renderInstallPanel();
  });

  installButton.addEventListener("click", async () => {
    if (!browserPrompt || prompting) return;
    const prompt = browserPrompt;
    browserPrompt = null;
    prompting = true;
    renderInstallPanel();
    try {
      const response = await prompt.prompt();
      const choice = response?.outcome ? response : await prompt.userChoice;
      if (choice?.outcome === "accepted") outcome = "追加を選択しました。ブラウザの案内を確認してください。";
      if (choice?.outcome === "dismissed") outcome = "追加をキャンセルしました。";
    } catch {
      outcome = "追加画面を開けませんでした。ブラウザのメニューから追加できます。";
    } finally {
      prompting = false;
      renderInstallPanel();
      if (installDialog.open) status.focus({ preventScroll: true });
    }
  });

  window.addEventListener("appinstalled", () => {
    installed = true;
    browserPrompt = null;
    renderInstallPanel();
  });
  standalone.addEventListener?.("change", renderInstallPanel);
  renderInstallPanel();
}

if (window.isSecureContext && !fileCopy && "serviceWorker" in navigator) {
  navigator.serviceWorker.register(new URL("sw.js", appRoot), { scope: appRoot.href, updateViaCache: "none" })
    .then(() => navigator.serviceWorker.ready).then(() => {
    offlineReady = true;
    renderInstallPanel();
  }).catch(() => {
    workerFailed = true;
    renderInstallPanel();
  });
}
