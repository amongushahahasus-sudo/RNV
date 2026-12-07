import { getSupabase } from "./backend.js";

const PANEL = document.getElementById("timetable-feedback");
const TRIGGER = document.getElementById("open-timetable-feedback");
const DIALOG = document.getElementById("timetable-report-dialog");
const FORM = document.getElementById("timetable-report-form");
const SUBMIT = document.getElementById("timetable-report-submit");
const STATUS = document.getElementById("timetable-report-status");
const reasons = {
  unpublished: "発車時刻が未掲載",
  expired: "時刻表の掲載期間が終了",
};
const reported = new Map();

let context = null;
let backend = null;
let version = 0;
let pending = false;

function reportKey(value) {
  return value ? JSON.stringify([value.stationId, value.routeId, value.reason]) : "";
}

function validContext(value) {
  return value && Object.hasOwn(reasons, value.reason) &&
    [value.stationId, value.stationName, value.routeId, value.routeName]
      .every((field) => typeof field === "string" && field.trim());
}

function setStatus(message, enabled = false, label = "報告する") {
  STATUS.textContent = message;
  SUBMIT.disabled = !enabled;
  SUBMIT.textContent = label;
}

function isCurrent(attempt) {
  return DIALOG.open && attempt === version;
}

function updateTrigger() {
  PANEL.hidden = !context;
  TRIGGER.textContent = reported.has(reportKey(context)) ? "報告済み" : "運営に報告";
}

async function prepareReport() {
  const attempt = ++version;
  backend = null;
  const previous = reported.get(reportKey(context));
  if (previous) {
    setStatus(previous, false, "報告済み");
    return;
  }
  if (location.protocol === "file:" || !navigator.onLine) {
    setStatus("運営への報告にはインターネット接続が必要です。");
    return;
  }

  setStatus("報告機能を確認しています。");
  try {
    const client = await getSupabase();
    if (!isCurrent(attempt)) return;
    backend = client;
    if (client) setStatus("", true);
    else setStatus("現在、運営への報告を利用できません。");
  } catch {
    if (isCurrent(attempt)) setStatus("報告機能に接続できませんでした。時間をおいてお試しください。");
  }
}

TRIGGER.addEventListener("click", () => {
  if (!context || pending || DIALOG.open) return;
  document.getElementById("timetable-report-station").textContent = context.stationName;
  document.getElementById("timetable-report-route").textContent = context.routeName;
  document.getElementById("timetable-report-reason").textContent = reasons[context.reason];
  DIALOG.showModal();
  prepareReport();
});

FORM.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!context || !backend || pending || SUBMIT.disabled || !DIALOG.open) return;
  if (!navigator.onLine) {
    setStatus("運営への報告にはインターネット接続が必要です。");
    return;
  }

  const attempt = version;
  const key = reportKey(context);
  const payload = {
    station_id: context.stationId,
    station_name: context.stationName,
    route_id: context.routeId,
    route_name: context.routeName,
    reason: context.reason,
  };

  pending = true;
  setStatus("送信しています。", false, "送信中…");
  try {
    const { error } = await backend.from("rnv_timetable_reports").insert(payload);
    if (error && error.code !== "23505") throw error;
    const message = error ? "この駅・路線の同じ内容は報告済みです。" : "運営に報告しました。";
    reported.set(key, message);
    updateTrigger();
    if (isCurrent(attempt)) setStatus(message, false, "報告済み");
  } catch {
    if (isCurrent(attempt)) setStatus("送信できませんでした。接続を確認して、もう一度お試しください。", navigator.onLine);
  } finally {
    pending = false;
  }
});

document.addEventListener("rnv:timetable-report-context", ({ detail }) => {
  const next = validContext(detail) ? detail : null;
  if (reportKey(next) === reportKey(context)) return;
  context = next;
  version++;
  backend = null;
  if (DIALOG.open) DIALOG.close();
  updateTrigger();
});

window.addEventListener("online", () => {
  if (DIALOG.open && !pending) prepareReport();
});
