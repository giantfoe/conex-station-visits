const endpoint = "https://hmhqgkdocetzoeowkito.supabase.co/functions/v1/marula-quay-board";
const storageKey = "conex.marula-quay.demo.v1";
const get = id => document.getElementById(id);
const money = new Intl.NumberFormat("en-GB", {minimumFractionDigits:2, maximumFractionDigits:2});
const quantity = new Intl.NumberFormat("en-GB", {maximumFractionDigits:3});
const preciseLitres = new Intl.NumberFormat("en-GB", {minimumFractionDigits:3, maximumFractionDigits:3});
const datetime = new Intl.DateTimeFormat("en-GB", {day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",timeZone:"Africa/Freetown",hourCycle:"h23"});
const gradeButtons = [...document.querySelectorAll("[data-fuel]")];
const supportedFuel = grade => ["Petrol","Diesel"].includes(grade);
const integer = value => Number.isSafeInteger(value) && value >= 0;
const validDate = value => typeof value === "string" && Number.isFinite(Date.parse(value));
let snapshot = null;
let grade = "Petrol";
let inFlight = false;
let lastRecords = "";

function valid(board) {
  return board?.scope === "demo" && board.station?.id === "station-01" && board.station.name === "Marula Quay Station"
    && validDate(board.asOf) && [board.totals?.amountMinor, board.totals?.saleCount, board.totals?.volumeMl].every(integer)
    && Array.isArray(board.products) && board.products.length === 2 && new Set(board.products.map(p => p.fuel)).size === 2
    && board.products.every(p => supportedFuel(p.fuel) && /^pump-\d+$/.test(p.pumpId) && integer(p.priceMinor) && p.priceMinor > 0 && integer(p.stockMl))
    && Array.isArray(board.sales) && board.sales.length <= 4
    && board.sales.every(s => supportedFuel(s.fuel) && integer(s.amountMinor) && integer(s.volumeMl)
      && /^[0-9A-F]{8}$/i.test(s.referenceSuffix) && validDate(s.postedAt));
}

function renderEstimate() {
  const value = get("budget").value.trim();
  const [whole, decimal = ""] = value.split(".");
  const p = snapshot?.products.find(product => product.fuel === grade);
  const minor = Number(whole) * 100 + Number(decimal.padEnd(2, "0"));
  const amountValid = /^\d{1,8}(?:\.\d{0,2})?$/.test(value) && minor > 0 && minor <= 1_000_000_000;
  get("budget").setAttribute("aria-invalid", String(Boolean(value) && !amountValid));
  const ml = p && amountValid ? Math.floor((minor * 1000 + Math.floor(p.priceMinor / 2)) / p.priceMinor) : 0;
  get("estimate-output").textContent = ml > 0 && ml <= 1_000_000_000 ? preciseLitres.format(ml / 1000) + " L" : "—";
  let note = "Estimate only. Purchases are made on the station POS.";
  if (!value) note = "Enter a budget in new leones.";
  else if (!amountValid) note = "Enter NLe0.01 to NLe10,000,000.00, with up to two decimals.";
  else if (!p) note = "Waiting for a station price.";
  else if (ml === 0 || ml > 1_000_000_000) note = "This amount is outside the supported volume range.";
  else if (ml > p.stockMl) note = "This estimate exceeds the station’s modelled " + grade.toLowerCase() + " stock.";
  get("calc-note").textContent = note;
}

function renderGrades() {
  for (const button of gradeButtons) {
    const p = snapshot.products.find(product => product.fuel === button.dataset.fuel);
    button.disabled = false;
    button.setAttribute("aria-pressed", String(p.fuel === grade));
    button.querySelector(".grade-price").textContent = money.format(p.priceMinor / 100);
    button.querySelector(".pump-label").textContent = "Pump " + p.pumpId.slice(5);
    button.querySelector(".stock").textContent = quantity.format(p.stockMl / 1000) + " L model stock";
  }
  renderEstimate();
}

function cell(tag, text, className) {
  const el = document.createElement(tag);
  el.textContent = text;
  if (className) el.className = className;
  return el;
}

function renderReceipts(sales) {
  const signature = JSON.stringify(sales);
  if (signature === lastRecords) return;
  lastRecords = signature;
  const body = get("receipt-rows");
  if (!sales.length) {
    const row = document.createElement("tr");
    const empty = cell("td", "This station has no posted demo receipts yet.");
    empty.colSpan = 3;
    row.append(empty);
    body.replaceChildren(row);
    return;
  }
  const rows = sales.map(s => {
    const row = document.createElement("tr");
    const detail = document.createElement("td");
    const meta = document.createElement("small");
    meta.className = "receipt-meta";
    const time = cell("time", datetime.format(new Date(s.postedAt)) + " GMT");
    time.dateTime = s.postedAt;
    meta.append(cell("span", "…" + s.referenceSuffix), time);
    detail.append(cell("span", s.fuel, "receipt-product"), meta);
    row.append(detail, cell("td", quantity.format(s.volumeMl / 1000)), cell("td", "NLe" + money.format(s.amountMinor / 100)));
    return row;
  });
  body.replaceChildren(...rows);
}

function showBoard(board, live) {
  snapshot = board;
  get("revenue").lastElementChild.textContent = money.format(board.totals.amountMinor / 100);
  get("litres").firstElementChild.textContent = quantity.format(board.totals.volumeMl / 1000);
  get("count").textContent = quantity.format(board.totals.saleCount);
  renderGrades();
  renderReceipts(board.sales);
  const time = datetime.format(new Date(board.asOf)) + " GMT";
  get("updated").textContent = live ? "All demo sales · Updated " + time : "Showing the last available reading from " + time + ".";
  const state = get("feed-state");
  const label = live ? "Live demo ledger" : "Saved reading";
  if (state.textContent !== label) state.textContent = label;
  state.classList.toggle("live", live);
}

function disconnected() {
  if (snapshot) {
    showBoard(snapshot, false);
  } else {
    get("feed-state").textContent = "Unavailable";
    get("feed-state").classList.remove("live");
    get("updated").textContent = "Station data is unavailable. Reconnect and refresh.";
    get("receipt-rows").rows[0].cells[0].textContent = "Receipts will appear when the station ledger reconnects.";
  }
}

async function refresh() {
  if (inFlight) return;
  inFlight = true;
  get("refresh").setAttribute("aria-busy","true");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const response = await fetch(endpoint, {signal:controller.signal, credentials:"omit", cache:"no-store"});
    if (!response.ok) throw new Error("Ledger unavailable");
    const board = await response.json();
    if (!valid(board)) throw new Error("Invalid station response");
    showBoard(board, true);
    try { localStorage.setItem(storageKey, JSON.stringify(board)); } catch { /* Storage is optional. */ }
  } catch {
    disconnected();
  } finally {
    clearTimeout(timer);
    inFlight = false;
    get("refresh").removeAttribute("aria-busy");
  }
}

for (const button of gradeButtons) button.addEventListener("click", () => { grade = button.dataset.fuel; renderGrades(); });
get("budget").addEventListener("input", renderEstimate);
get("refresh").addEventListener("click", refresh);
window.addEventListener("online", refresh);
window.addEventListener("offline", disconnected);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
try {
  const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
  if (valid(saved)) showBoard(saved, false);
} catch { /* An empty or outdated snapshot can be replaced by the next response. */ }
refresh();
setInterval(() => { if (!document.hidden) refresh(); }, 12000);
