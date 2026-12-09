const endpoint = "https://hmhqgkdocetzoeowkito.supabase.co/functions/v1/marula-quay-board";
const storageKey = "conex.marula-quay.sales.v2";
const get = id => document.getElementById(id);
const money = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const litres = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 3 });
const datetime = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  timeZone: "Africa/Freetown", hourCycle: "h23"
});
const integer = value => Number.isSafeInteger(value) && value >= 0;
const validDate = value => typeof value === "string" && Number.isFinite(Date.parse(value));
let snapshot;
let rowsSignature;
let inFlight = false;

function valid(board) {
  return board?.scope === "demo" && board.station?.id === "station-01"
    && board.station.name === "Marula Quay Station" && validDate(board.asOf)
    && [board.totals?.amountMinor, board.totals?.saleCount, board.totals?.volumeMl].every(integer)
    && Array.isArray(board.sales) && board.sales.length <= 25
    && board.sales.every(s => ["Petrol", "Diesel"].includes(s.fuel)
      && integer(s.amountMinor) && integer(s.volumeMl)
      && /^[0-9a-f]{8}$/i.test(s.referenceSuffix) && validDate(s.postedAt));
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function messageRow(message) {
  const row = document.createElement("tr");
  const cell = element("td", message, "empty");
  cell.colSpan = 5;
  row.append(cell);
  return row;
}

function saleRow(sale) {
  const row = document.createElement("tr");
  const fuel = document.createElement("td");
  const posted = datetime.format(new Date(sale.postedAt));
  const reference = "…" + sale.referenceSuffix;
  fuel.append(element("span", sale.fuel, "fuel " + sale.fuel.toLowerCase()),
    element("small", posted + " GMT", "compact"), element("small", reference, "compact"));
  const time = element("time", posted);
  time.dateTime = sale.postedAt;
  const timeCell = element("td", "", "wide");
  timeCell.append(time);
  row.append(fuel, timeCell, element("td", reference, "wide reference"),
    element("td", litres.format(sale.volumeMl / 1000), "numeric"),
    element("td", "NLe" + money.format(sale.amountMinor / 100), "numeric"));
  return row;
}

function display(board, live) {
  snapshot = board;
  get("revenue").textContent = money.format(board.totals.amountMinor / 100);
  get("litres").textContent = litres.format(board.totals.volumeMl / 1000);
  get("count").textContent = String(board.totals.saleCount);
  const signature = JSON.stringify(board.sales);
  if (rowsSignature !== signature) {
    rowsSignature = signature;
    const rows = board.sales.length ? board.sales.map(saleRow) : [messageRow("No demo sales have been posted yet.")];
    get("receipt-rows").replaceChildren(...rows);
  }
  const state = get("feed-state");
  const label = live ? "Live demo sales" : "Saved sales";
  if (state.textContent !== label) state.textContent = label;
  state.classList.toggle("live", live);
  get("updated").textContent = (live ? "Updated " : "Last available reading · ") + datetime.format(new Date(board.asOf)) + " GMT";
}

function disconnected() {
  if (snapshot) {
    display(snapshot, false);
  } else {
    get("feed-state").textContent = "Feed unavailable";
    get("updated").textContent = "Reconnecting automatically.";
    get("receipt-rows").replaceChildren(messageRow("Waiting for the sales ledger to reconnect."));
  }
}

async function refresh() {
  if (inFlight) return;
  inFlight = true;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const response = await fetch(endpoint, {signal: controller.signal, credentials: "omit", cache: "no-store"});
    if (!response.ok) throw new Error("Sales ledger unavailable");
    const board = await response.json();
    if (!valid(board)) throw new Error("Invalid station sales");
    display(board, true);
    try { localStorage.setItem(storageKey, JSON.stringify(board)); } catch { /* Storage is optional. */ }
  } catch {
    disconnected();
  } finally {
    clearTimeout(timer);
    inFlight = false;
  }
}

window.addEventListener("online", refresh);
window.addEventListener("offline", disconnected);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
try {
  localStorage.removeItem("conex.marula-quay.demo.v1");
  const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
  if (valid(saved)) display(saved, false);
} catch { /* The live feed also works when browser storage is unavailable. */ }
refresh();
setInterval(() => { if (!document.hidden) refresh(); }, 8000);
