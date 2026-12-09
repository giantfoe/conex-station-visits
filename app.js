import {createWallet} from "./wallet.js";
import {fetchMember} from "./member-transport.js";

const el = (id) => document.getElementById(id);
const shortDate = new Intl.DateTimeFormat(undefined, {year: "numeric", month: "short", day: "numeric"});
const shortTime = new Intl.DateTimeFormat(undefined, {hour: "numeric", minute: "2-digit"});
let member = null;
let pairing = null;
let recoveryKey = null;
let lastSync = null;
let watching = false;
let changing = false;
let revision = 0;
let noticeSource = "";
let installPrompt = null;
let lastReceiptSet = null;
let deviceLink = null;
const wallet = createWallet(request, sync);

const screens = {wallet: "My fuel wallet", card: "My fuel card", activity: "Activity"};
function showScreen(moveFocus = false) {
  const fragment = location.hash.slice(1);
  const current = Object.hasOwn(screens, fragment) ? fragment : "wallet";
  for (const screen of Object.keys(screens)) el("screen-" + screen).hidden = screen !== current;
  for (const link of el("app-nav").querySelectorAll("a")) {
    if (link.dataset.screen === current) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  el("pass-heading").textContent = screens[current];
  if (fragment === "link-device") {
    const currentWallet = el("device-link-current");
    currentWallet.hidden = !member;
    currentWallet.textContent = member ? "Wallet " + member.memberLabel + " is already open here. To open another wallet, use a separate browser profile." : "";
    if (!el("device-link-dialog").open) {
      el("device-link-dialog").showModal();
      el("device-link-input").focus();
    }
    return;
  }
  if (el("device-link-dialog").open) el("device-link-dialog").close();
  if (moveFocus && member) {
    revealKey(false);
    window.scrollTo(0, 0);
    el("pass-heading").focus({preventScroll: true});
  }
}

function notice(message, source = "sync", canRetry = true) {
  noticeSource = message ? source : "";
  el("notice-text").textContent = message;
  el("notice").hidden = !message;
  el("retry").hidden = !canRetry;
}

function announce(message) {
  el("announcement").textContent = message;
}

async function request(action, fields = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const options = {method: action ? "POST" : "GET", cache: "no-store", signal: controller.signal};
    if (action) {
      options.headers = {"Content-Type": "application/json"};
      options.body = JSON.stringify({action, ...fields});
    }
    const {response, data} = await fetchMember(options, action);
    if (!response.ok) {
      const error = new Error(typeof data?.error === "string" ? data.error : "The member service is unavailable.");
      error.status = response.status;
      throw error;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function revealKey(visible) {
  el("recovery-value").textContent = visible ? recoveryKey : "";
  el("recovery-value").hidden = !visible;
  el("toggle-recovery").textContent = visible ? "Hide key" : "Show key";
  el("toggle-recovery").setAttribute("aria-expanded", String(visible));
  if (visible) el("dismiss-recovery").hidden = false;
}

function setRecovery(key, restored = false) {
  recoveryKey = typeof key === "string" && key.length ? key : null;
  revealKey(false);
  el("recovery").hidden = !recoveryKey;
  el("dismiss-recovery").hidden = true;
  el("recovery-feedback").textContent = "";
  el("recovery-title").textContent = restored ? "Save your new recovery key" : "Save your recovery key";
  el("recovery-detail").textContent = restored
    ? "Your previous key has expired. Save this replacement before leaving this page and keep it private."
    : "Save this private key before leaving this page. It opens the same pass on another phone or browser. Only show the pairing code to the attendant.";
}

function signedOut() {
  setRecovery(null);
  clearDeviceLink();
  el("device-link-panel").open = false;
  el("revoke-devices").hidden = true;
  member = pairing = lastSync = null;
  el("loading").hidden = true;
  el("pass").hidden = true;
  el("app-nav").hidden = true;
  document.body.classList.remove("has-app-nav");
  el("wallet-funding-id").textContent = "";
  el("pending-dot").hidden = true;
  el("welcome").hidden = false;
  el("code").textContent = "";
  el("member-label").textContent = "";
  el("total").textContent = "—";
  el("visits").replaceChildren();
  el("sales").replaceChildren();
  lastReceiptSet = null;
  wallet.clear();
  el("pair-block").hidden = true;
  showScreen();
}

function buttonState() {
  el("join").disabled = changing || !navigator.onLine;
  el("pair").disabled = changing || !navigator.onLine;
  el("restore-submit").disabled = changing || !navigator.onLine;
  el("device-link-submit").disabled = changing || !navigator.onLine;
  el("generate-device-code").disabled = changing || !navigator.onLine;
  el("revoke-devices").disabled = changing || !navigator.onLine;
  el("refresh").disabled = watching || changing || !navigator.onLine;
  el("retry").disabled = watching || changing || !navigator.onLine;
}

function clearDeviceLink() {
  deviceLink = null;
  el("device-link-result").hidden = true;
  el("device-link-value").textContent = "";
  el("device-link-expiry").textContent = "";
  el("device-link-feedback").textContent = "";
  el("generate-device-code").textContent = "Generate device code";
}

function showDeviceLink(data) {
  const plain = String(data?.code || "").replace(/[-\s]/g, "").toUpperCase();
  const expires = Date.parse(data?.expiresAt);
  if (!/^[A-Z0-9]{12}$/.test(plain) || !Number.isFinite(expires) || expires <= Date.now()) {
    throw new Error("The service returned an unusable device code. Generate another code.");
  }
  deviceLink = {code: plain.match(/.{4}/g).join("-"), expires};
  el("device-link-result").hidden = false;
  el("device-link-value").textContent = deviceLink.code;
  el("device-link-expiry").textContent = "Use once before " + shortTime.format(expires) + ". Anyone with this code can open your wallet.";
  el("generate-device-code").textContent = "Generate another code";
  el("device-link-feedback").textContent = "Your private device code is ready.";
}

function checkDeviceLinkExpiry() {
  if (deviceLink && deviceLink.expires <= Date.now()) {
    clearDeviceLink();
    el("device-link-feedback").textContent = "This code expired. Generate a new code.";
  }
}

function showPairing() {
  if (pairing && pairing.expires <= Date.now()) {
    pairing = null;
    announce("Pairing code expired. Show a new code to continue.");
    el("link-description").textContent = "Your code expired. Show a new code when the attendant is ready.";
  }
  el("pair-block").hidden = !pairing;
  el("pair").hidden = Boolean(member?.linked || pairing);
  el("code").textContent = pairing ? pairing.code : "";
  if (pairing) {
    const seconds = Math.ceil((pairing.expires - Date.now()) / 1000);
    el("expiry").textContent = "Expires in " + Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
  }
}

function showVisits(rows) {
  const items = document.createDocumentFragment();
  for (const row of rows) {
    const item = document.createElement("li");
    const station = document.createElement("strong");
    station.textContent = row.station;
    const time = document.createElement("time");
    const date = new Date(row.visitedAt);
    time.dateTime = date.toISOString();
    const day = document.createElement("span");
    day.textContent = shortDate.format(date);
    const hour = document.createElement("span");
    hour.textContent = shortTime.format(date);
    time.append(day, hour);
    item.append(station, time);
    items.append(item);
  }
  el("visits").replaceChildren(items);
}

const money = new Intl.NumberFormat("en-SL", {minimumFractionDigits: 2, maximumFractionDigits: 2});
const quantity = new Intl.NumberFormat("en-SL", {maximumFractionDigits: 3});
const tenderNames = {cash: "Cash", mobile_money: "Mobile money", external_card: "External card payment", conex_wallet: "CONEX prepaid balance"};

function receiptElement(sale) {
  const details = document.createElement("details");
  const summary = document.createElement("summary");
  const left = document.createElement("span");
  const right = document.createElement("span");
  const title = document.createElement("strong");
  title.textContent = sale.fuel + " · " + quantity.format(sale.volumeMl / 1000) + " L";
  const location = document.createElement("small");
  location.textContent = sale.station + (sale.scope === "qa" ? " · Verification sale" : "");
  const amount = document.createElement("strong");
  amount.textContent = "NLe " + money.format(sale.amountMinor / 100);
  const date = new Date(sale.postedAt);
  const timestamp = document.createElement("small");
  timestamp.textContent = shortDate.format(date) + " · " + shortTime.format(date);
  left.append(title, location); right.append(amount, timestamp); summary.append(left, right);
  const lines = document.createElement("dl");
  for (const [label, value] of [
    ["Receipt", sale.reference], ["Unit price", "NLe " + money.format(sale.priceMinor / 100) + " / L"],
    ["Pump", sale.pumpId], ["Tender", tenderNames[sale.tender] || sale.tender]
  ]) {
    const dt = document.createElement("dt"), dd = document.createElement("dd");
    dt.textContent = label; dd.textContent = value; lines.append(dt, dd);
  }
  details.append(summary, lines);
  return details;
}

function renderFuel(data) {
  const totals = data.saleTotals;
  const available = totals?.currency === "SLE" && Number.isSafeInteger(totals.amountMinor) &&
    Number.isSafeInteger(totals.volumeMl) && Number.isSafeInteger(totals.saleCount) && Array.isArray(data.sales);
  el("fuel-spend").textContent = available ? "NLe " + money.format(totals.amountMinor / 100) : "—";
  el("fuel-litres").textContent = available ? quantity.format(totals.volumeMl / 1000) + " L" : "—";
  el("fuel-count").textContent = available ? totals.saleCount + (totals.saleCount === 1 ? " purchase" : " purchases") : "—";
  const rows = available ? data.sales : [];
  const receiptSet = JSON.stringify([data.memberLabel, rows.map(s => s.reference)]);
  if (receiptSet !== lastReceiptSet) {
    const open = new Set([...el("sales").querySelectorAll("details[open]")].map(d => d.dataset.ref));
    const entries = rows.map(s => {
      const d = receiptElement(s); d.dataset.ref = s.reference; d.open = open.has(s.reference); return d;
    });
    el("sales").replaceChildren(...entries);
    lastReceiptSet = receiptSet;
  }
  el("empty-sales").hidden = rows.length > 0;
  el("empty-sales").textContent = available ? "Your linked fuel purchases will appear here." : "Fuel receipts are temporarily unavailable.";
  el("sales-range").hidden = !available || rows.length >= totals.saleCount;
  el("sales-range").textContent = available && totals.saleCount > rows.length ? "Showing the latest " + rows.length + " receipts." : "";
}

function profile(data) {
  if (!data || typeof data.memberLabel !== "string" || typeof data.linked !== "boolean" ||
      !Number.isSafeInteger(data.total) || data.total < 0 || !Array.isArray(data.visits) ||
      !data.visits.every(row => row && typeof row.station === "string" && Number.isFinite(new Date(row.visitedAt).getTime()))) {
    throw new Error("The member service returned an incomplete visit record.");
  }
  const old = member;
  if (old && old.memberLabel !== data.memberLabel) {
    pairing = null;
    setRecovery(null);
    clearDeviceLink();
  }
  member = {memberLabel: data.memberLabel, linked: data.linked, total: data.total};
  el("revoke-devices").hidden = data.canManageDevices !== true;
  lastSync = new Date();
  el("loading").hidden = true;
  el("welcome").hidden = true;
  el("pass").hidden = false;
  el("app-nav").hidden = false;
  document.body.classList.add("has-app-nav");
  showScreen();
  el("member-label").textContent = data.memberLabel;
  el("wallet-funding-id").textContent = data.memberLabel;
  el("wallet-card-state").textContent = data.linked ? "Linked and ready at the station" : "Link a contactless card at the station";
  const pendingCount = (data.pendingPayments || []).filter(payment => payment.status === "pending" && Date.parse(payment.expiresAt) > Date.now()).length;
  el("pending-dot").hidden = pendingCount === 0;
  el("app-nav").querySelector('[data-screen="wallet"]').setAttribute("aria-label", pendingCount ? "Wallet, payment awaiting approval" : "Wallet");
  el("total").textContent = data.total.toLocaleString();
  el("count-label").textContent = data.total === 1 ? "visit" : "visits";
  el("link-state").textContent = data.linked ? "Linked" : "Unlinked";
  el("link-state").classList.toggle("linked", data.linked);
  el("link-title").textContent = data.linked ? "Ready at the pump" : "Link your card";
  if (data.linked) {
    pairing = null;
    el("link-description").textContent = "Tap your linked card at the station. Approve the fuel and exact amount in your wallet, or authorise your next tap in advance.";
  } else if (pairing) {
    el("link-description").textContent = "Show this code to the attendant, then tap your card on the station reader.";
  } else if (!old || old.linked || !el("link-description").textContent.includes("expired")) {
    el("link-description").textContent = "Show your pairing code to the attendant, then tap your contactless card on the station reader.";
  }
  showPairing();
  showVisits(data.visits);
  renderFuel(data);
  wallet.render(data);
  el("empty-history").hidden = data.visits.length > 0;
  el("empty-history").textContent = data.total > 0 ? "No recent visits to display." : "Your first recorded station visit will appear here.";
  const range = data.total > data.visits.length && data.visits.length
    ? "Showing the latest " + data.visits.length + " of " + data.total.toLocaleString() + " visits. " : "";
  el("updated").textContent = range + "Last checked at " + shortTime.format(lastSync);
  if (old && !old.linked && data.linked) announce("Your card is linked. " + data.total + " recorded visits.");
  else if (old && old.total !== data.total) announce("Visit history updated. " + data.total + " recorded visits.");
}

function handleFailure(error, source) {
  if (error.status === 401) {
    const lost = !!member || source === "action";
    signedOut();
    notice(lost ? "Your browser session ended. Choose Open my existing wallet to link it again, or use your recovery key." : "", "session", false);
    return;
  }
  let message;
  if (!navigator.onLine) {
    message = member ? "You’re offline. Showing the last saved update." : "You’re offline. Connect to open your pass.";
  } else if (source === "action" && error.status) {
    message = error.message;
  } else {
    message = member ? "Couldn’t update your pass. Showing the last saved update." : "Couldn’t reach the member service. Try again.";
  }
  if (!member && el("welcome").hidden) el("loading").hidden = true;
  notice(message, source, source !== "action");
}

async function sync() {
  if (watching || changing || document.hidden) return;
  if (!navigator.onLine) {
    handleFailure(new Error("Offline"), "sync");
    buttonState();
    return;
  }
  const current = revision;
  watching = true;
  buttonState();
  try {
    const data = await request();
    if (current !== revision) return;
    profile(data);
    if (noticeSource !== "action") notice("");
  } catch (error) {
    if (current === revision) handleFailure(error, "sync");
  } finally {
    watching = false;
    buttonState();
  }
}

async function change(action, fields = {}) {
  if (changing || !navigator.onLine) return;
  const current = ++revision;
  changing = true;
  notice("");
  buttonState();
  try {
    const data = await request(action, fields);
    if (current !== revision) return;
    if (action === "createDeviceLink") {
      showDeviceLink(data);
    } else if (action === "revokeAdditionalDevices") {
      clearDeviceLink();
      el("device-link-feedback").textContent = "Other devices have been signed out and unused codes have expired.";
    } else if (action === "redeemDeviceLink") {
      history.replaceState(history.state, "", "#wallet");
      profile(data);
      if (data.sessionPersistenceFailed) {
        notice("Your wallet is open for this visit. Allow site storage to keep it on this device.", "action", false);
      } else if (data.alreadyLinked) {
        notice("This wallet is already open here. Enter the code on your other device.", "action", false);
      }
      el("pass-heading").focus();
      announce(data.alreadyLinked ? "This device already has this wallet." : "This device is linked to your wallet.");
    } else if (action === "join" || action === "restore") {
      if (data.recoveryCode && location.hash) history.replaceState(history.state, "", "#wallet");
      profile(data);
      setRecovery(data.recoveryCode, action === "restore");
      if (data.sessionPersistenceFailed) {
        notice("Your browser could not save this session. Save the recovery key before leaving this page.", "action", false);
      }
      if (action === "restore") el("restore-dialog").close();
      el("pass-heading").setAttribute("tabindex", "-1");
      el("pass-heading").focus();
      announce(action === "restore" ? "Your membership has been restored. Save the replacement recovery key." : "Your visit pass is ready.");
    } else {
      const expires = new Date(data?.expiresAt).getTime();
      if (!data || typeof data.code !== "string" || !data.code.length || !Number.isFinite(expires) || expires <= Date.now()) {
        throw new Error("Unable to open this pairing code.");
      }
      pairing = {code: data.code, expires};
      el("link-description").textContent = "Show this code to the attendant, then tap your card on the station reader.";
      showPairing();
      announce("Your pairing code is " + data.code.split("").join(" ") + ".");
    }
  } catch (error) {
    if (current !== revision) return;
    if (action === "redeemDeviceLink") {
      const field = el("device-link-error");
      field.textContent = error.status ? error.message : "Couldn’t open your wallet. Check your connection and try again.";
      field.hidden = false;
      el("device-link-input").setAttribute("aria-invalid", String(error.status === 400 || error.status === 401));
    } else if ((action === "createDeviceLink" || action === "revokeAdditionalDevices") && error.status !== 401) {
      el("device-link-feedback").textContent = error.status ? error.message : "Couldn’t complete this request. Check your connection and try again.";
    } else if (action === "restore") {
      const errorField = el("restore-error");
      errorField.textContent = error.status ? error.message : "Couldn’t restore your pass. Check your connection and try again.";
      errorField.hidden = false;
      el("restore-key").setAttribute("aria-invalid", String(error.status === 401));
    } else {
      handleFailure(error, "action");
    }
  } finally {
    changing = false;
    buttonState();
    if (current !== revision) sync();
  }
}

el("join").addEventListener("click", () => change("join"));
el("generate-device-code").addEventListener("click", () => {
  el("device-link-feedback").textContent = "Generating a private code…";
  change("createDeviceLink");
});
el("revoke-devices").addEventListener("click", () => {
  if (window.confirm("Sign out all other devices and expire all unused device codes? This wallet will stay open here.")) {
    change("revokeAdditionalDevices");
  }
});
el("copy-device-code").addEventListener("click", async () => {
  checkDeviceLinkExpiry();
  const current = deviceLink;
  if (!current) return;
  try {
    await navigator.clipboard.writeText(current.code);
    if (deviceLink === current) el("device-link-feedback").textContent = "Device code copied.";
  } catch {
    if (deviceLink === current) el("device-link-feedback").textContent = "Select and copy the code above.";
  }
});
function closeDeviceEntry() {
  history.replaceState(history.state, "", "#wallet");
  el("device-link-dialog").close();
  showScreen();
  el(member ? "pass-heading" : "open-existing-wallet").focus();
}
el("device-link-close").addEventListener("click", closeDeviceEntry);
el("device-link-dialog").addEventListener("cancel", event => {
  event.preventDefault();
  closeDeviceEntry();
});
el("device-link-dialog").addEventListener("close", () => {
  el("device-link-input").value = "";
  el("device-link-error").textContent = "";
  el("device-link-error").hidden = true;
  el("device-link-input").removeAttribute("aria-invalid");
});
el("device-link-form").addEventListener("submit", event => {
  event.preventDefault();
  const input = el("device-link-input");
  const code = input.value.trim().replace(/[-\s]/g, "").toUpperCase();
  const field = el("device-link-error");
  field.hidden = true;
  input.removeAttribute("aria-invalid");
  if (!/^[A-Z0-9]{12}$/.test(code)) {
    field.textContent = "Enter the 12 characters from your other device.";
    field.hidden = false;
    input.setAttribute("aria-invalid", "true");
    input.focus();
    return;
  }
  change("redeemDeviceLink", {code: code.match(/.{4}/g).join("-")});
});
el("restore-open").addEventListener("click", () => {
  el("restore-dialog").showModal();
  el("restore-key").focus();
});
el("restore-close").addEventListener("click", () => el("restore-dialog").close());
el("restore-dialog").addEventListener("close", () => {
  el("restore-key").value = "";
  el("restore-key").removeAttribute("aria-invalid");
  el("restore-error").hidden = true;
  el("restore-error").textContent = "";
});
el("restore-form").addEventListener("submit", event => {
  event.preventDefault();
  el("restore-error").hidden = true;
  el("restore-key").removeAttribute("aria-invalid");
  change("restore", {recoveryCode: el("restore-key").value});
});
el("toggle-recovery").addEventListener("click", () => revealKey(el("recovery-value").hidden));
el("copy-recovery").addEventListener("click", async () => {
  if (!recoveryKey) return;
  const keyToCopy = recoveryKey;
  try {
    await navigator.clipboard.writeText(keyToCopy);
    if (keyToCopy !== recoveryKey) return;
    el("recovery-feedback").textContent = "Recovery key copied.";
    el("dismiss-recovery").hidden = false;
  } catch {
    if (keyToCopy !== recoveryKey) return;
    revealKey(true);
    el("recovery-feedback").textContent = "Select and copy the key above.";
  }
});
el("dismiss-recovery").addEventListener("click", () => {
  setRecovery(null);
  el("pass-heading").setAttribute("tabindex", "-1");
  el("pass-heading").focus();
  announce("Recovery key dismissed.");
});
window.addEventListener("pagehide", () => {
  clearDeviceLink();
  el("device-link-input").value = "";
  setRecovery(null);
  el("restore-key").value = "";
});
el("pair").addEventListener("click", () => change("pair"));
el("retry").addEventListener("click", sync);
el("refresh").addEventListener("click", sync);
el("help").addEventListener("click", () => el("help-dialog").showModal());
el("close-help").addEventListener("click", () => el("help-dialog").close());
el("help-dialog").addEventListener("click", (event) => {
  if (event.target === el("help-dialog")) {
    const rect = event.target.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) event.target.close();
  }
});
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  el("install").hidden = false;
});
el("install").addEventListener("click", async () => {
  if (!installPrompt) return;
  const prompt = installPrompt;
  installPrompt = null;
  el("install").hidden = true;
  await prompt.prompt();
});
window.addEventListener("appinstalled", () => { installPrompt = null; el("install").hidden = true; });
window.addEventListener("hashchange", () => showScreen(true));
window.addEventListener("online", sync);
window.addEventListener("conex-member-session-changed", () => {
  ++revision;
  signedOut();
  sync();
});
window.addEventListener("offline", () => { handleFailure(new Error("Offline"), "sync"); buttonState(); });
window.addEventListener("pageshow", sync);
window.addEventListener("focus", sync);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) revealKey(false);
  else { showPairing(); checkDeviceLinkExpiry(); sync(); }
});
setInterval(() => { if (member && !document.hidden) sync(); }, 3500);
setInterval(() => { if (!document.hidden) { if (pairing) showPairing(); checkDeviceLinkExpiry(); } }, 1000);
if ("serviceWorker" in navigator && window.isSecureContext) navigator.serviceWorker.register("/conex-station-visits/sw.js", {scope: "/conex-station-visits/"}).catch(() => {});
if (location.hash === "#link-device") showScreen();
sync();
