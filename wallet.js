const currency = new Intl.NumberFormat("en-SL", {minimumFractionDigits: 2, maximumFractionDigits: 2});
const litres = new Intl.NumberFormat("en-SL", {maximumFractionDigits: 3});
const dateTime = new Intl.DateTimeFormat(undefined, {dateStyle:"medium",timeStyle:"short"});
const price = minor => "NLe " + currency.format(minor / 100);
const at = value => dateTime.format(new Date(value));
const el = key => document.getElementById(key);

function node(type, text, style) {
  const result = document.createElement(type);
  if (text !== undefined) result.textContent = text;
  if (style) result.className = style;
  return result;
}

function toMinor(text) {
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(text.trim());
  return match ? Number(match[1]) * 100 + Number((match[2] || "").padEnd(2, "0")) : 0;
}

export function createWallet(request, sync) {
  let model = null, scope = "pilot", busy = false, signature = "";
  let expiryTimer, approvingId = null;
  const finishedPayments = new Set();
  const demoNote = node("p", "", "updated");
  demoNote.id = "demo-station-note";
  demoNote.hidden = true;
  el("scope-field").after(demoNote);
  let uncertainIntent = null;
  const storageKey = "conex.fuel.unconfirmedTap." + location.pathname;
  try { uncertainIntent = JSON.parse(sessionStorage.getItem(storageKey)); } catch {}
  function remember(intent) {
    uncertainIntent = intent;
    try {
      if (intent) sessionStorage.setItem(storageKey, JSON.stringify(intent));
      else sessionStorage.removeItem(storageKey);
    } catch {}
  }
  function clear() {
    model = null; scope = "pilot"; busy = false; signature = "";
    clearTimeout(expiryTimer); approvingId = null; finishedPayments.clear();
    el("wallet-message").textContent = ""; el("wallet-balance").textContent = "—";
    for (const id of ["pay-requests","tap-permits","wallet-entries","tap-fuel","tap-site"]) el(id).replaceChildren();
    el("tap-form-panel").open = false; el("tap-form-panel").hidden = true; el("scope-field").hidden = true;
    demoNote.hidden = true;
    el("tap-amount").value = "";
  }
  function button(label, className, handler) {
    const b = node("button", label, className);
    b.type = "button"; b.disabled = busy || !navigator.onLine; b.addEventListener("click", handler); return b;
  }
  async function act(action, fields) {
    if (busy || !model || !navigator.onLine) return;
    const startedFor = model.memberLabel;
    busy = true;
    approvingId = action === "approvePayment" ? fields.paymentId : null;
    el("wallet-message").textContent = approvingId ? "Checking your payment with CONEX…" : "Contacting CONEX…";
    draw(true);
    try {
      const result = await request(action, fields);
      if (model?.memberLabel !== startedFor) return;
      if (fields.paymentId && result.paymentId !== fields.paymentId) throw new Error("Unconfirmed payment");
      if (fields.paymentId && result.status !== "pending") finishedPayments.add(fields.paymentId);
      const messages = {
        approvePayment: result.status === "approved" && result.receipt?.reference ? "Paid. Receipt " + result.receipt.reference + " is in Activity." : result.reason || "Check Activity for the payment result.",
        declinePayment: result.reason || "Check Activity for the payment result.", authorizeNextTap: "Ready for one matching tap.", cancelNextTap: "Tap authorisation cancelled."
      };
      el("wallet-message").textContent = messages[action];
      if (action === "authorizeNextTap") {
        remember(null);
        el("tap-form-panel").open = false; el("tap-amount").value = "";
      }
    } catch (err) {
      if (action === "authorizeNextTap" && err.status >= 400 && err.status < 500 && err.status !== 429) remember(null);
      if (model?.memberLabel === startedFor) el("wallet-message").textContent = err.status ? err.message : "Could not confirm the result. Check Activity for a receipt. If the same request is still pending, you can retry it.";
    } finally {
      busy = false; approvingId = null; draw(true); await sync();
    }
  }
  function renderPending(row) {
    const box = node("article", undefined, "payment-request");
    const designated = Boolean(model.demoFuelStations?.length);
    box.append(node("h3", "Pay " + price(row.amountMinor) + " for " + row.fuel.toLowerCase() + "?"),
      node("p", row.station + " · " + litres.format(row.volumeMl / 1000) + " L at " + price(row.priceMinor) + "/L" + (row.scope === "qa" ? " · Verification payment" : "")));
    const balance = model.wallets?.[row.scope]?.balanceMinor;
    const balanceName = row.scope === "pilot" ? "Pilot balance" : designated ? "Demo fuel balance" : "Verification balance";
    if (Number.isSafeInteger(balance)) box.append(node("p", balanceName + " " + price(balance) + (balance >= row.amountMinor ? " · After payment " + price(balance - row.amountMinor) : " · Insufficient funds.")));
    if (row.scope === "pilot" && designated) {
      box.append(node("p", "To use demo fuel credit, start a new sale and tap again at " + model.demoFuelStations[0].station + "."));
    }
    const approve = button(approvingId === row.paymentId ? "Checking payment…" : "Pay " + price(row.amountMinor), "primary", () => act("approvePayment", {paymentId:row.paymentId}));
    if (!Number.isSafeInteger(balance) || balance < row.amountMinor || Date.parse(row.expiresAt) <= Date.now()) approve.disabled = true;
    box.append(approve, button("Decline", "text-button", () => act("declinePayment", {paymentId:row.paymentId})));
    return box;
  }
  function refreshGrades() {
    const selected = el("tap-fuel").value;
    const site = model?.paymentSites?.find(s => s.scope === scope && s.stationId === el("tap-site").value);
    el("tap-fuel").replaceChildren(...(site?.products || []).map(p => new Option(p.fuel + " · " + price(p.priceMinor) + "/L", p.fuel)));
    if ([...el("tap-fuel").options].some(o=>o.value===selected)) el("tap-fuel").value=selected;
  }
  function draw(force=false) {
    if (!model) return;
    const wallets = model.wallets || {};
    const pending = (model.pendingPayments || []).filter(p=>p.status === "pending" && !finishedPayments.has(p.paymentId) && Date.parse(p.expiresAt)>Date.now());
    const permits = (model.nextTapAuthorizations || []).filter(p=>Date.parse(p.expiresAt)>Date.now());
    const demoStations = model.demoFuelStations || [];
    const qa = Boolean(demoStations.length || wallets.qa?.entries?.length || wallets.qa?.balanceMinor || pending.some(p=>p.scope==="qa") || permits.some(p=>p.scope==="qa"));
    if (!qa) scope = "pilot";
    const key=JSON.stringify([model.memberLabel, model.linked, wallets, pending, permits, model.paymentSites, demoStations, busy, scope, navigator.onLine]);
    if (!force && key===signature) return; signature=key;
    clearTimeout(expiryTimer);
    const expiresNext = [...pending,...permits].sort((a,b)=>Date.parse(a.expiresAt)-Date.parse(b.expiresAt))[0];
    if (expiresNext) {
      expiryTimer = setTimeout(()=>{
        if (expiresNext.paymentId && !busy) el("wallet-message").textContent = "The payment window ended. Check Activity for a receipt before starting a new tap.";
        draw(true); void sync();
      }, Math.max(0,Date.parse(expiresNext.expiresAt)-Date.now()+1));
    }
    el("scope-field").hidden = !qa; el("wallet-scope").value = scope;
    el("wallet-scope").querySelector('option[value="qa"]').textContent = demoStations.length ? "Demo fuel wallet" : "Verification wallet";
    const stationNames = [...new Set(demoStations.map(site=>site.station))];
    demoNote.hidden = !stationNames.length;
    demoNote.textContent = stationNames.length ? "This card uses demo fuel credit at " + stationNames.join(", ") + "." : "";
    const account = wallets[scope];
    const demo = scope === "qa" && demoStations.length > 0;
    el("balance-label").textContent = demo ? "Demo fuel balance" : scope === "qa" ? "Verification prepaid balance" : "Prepaid balance";
    el("add-funds").querySelector("p").textContent = scope === "qa"
      ? "Give the operator your funding ID to add test fuel credit to this wallet."
      : "Give CONEX your funding ID when you top up. The operator credits your wallet after confirming the funds received.";
    el("wallet-balance").textContent = Number.isSafeInteger(account?.balanceMinor) ? price(account.balanceMinor) : "—";
    el("pay-requests").replaceChildren(...pending.map(renderPending));
    el("tap-permits").replaceChildren(...permits.map(p=>{
      const box = node("article",undefined,"payment-request");
      box.append(node("h3","Ready to tap · " + price(p.amountMinor)),
        node("p",p.station+" · "+p.fuel+" · Until "+new Date(p.expiresAt).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit",second:"2-digit"})+(p.scope==="qa"?" · Verification":"")),
        button("Cancel authorisation","text-button",()=>act("cancelNextTap",{id:p.id})));
      return box;
    }));
    const sites = (model.paymentSites || []).filter(s=>s.scope===scope);
    const savedSite = el("tap-site").value;
    el("tap-site").replaceChildren(...sites.map(s=>new Option(s.station,s.stationId)));
    if (sites.some(s=>s.stationId===savedSite)) el("tap-site").value=savedSite;
    refreshGrades();
    el("tap-form-panel").hidden = !model.linked || !sites.length || !account || permits.some(p=>p.scope===scope);
    el("tap-authorise").disabled = busy || !navigator.onLine || !account?.balanceMinor;
    const items=(account?.entries || []).map(e=>{
      const line=node("div",undefined,"wallet-entry");
      const description=e.virtualCard ? "Virtual card payment" : e.kind==="credit" ? (demo ? "Demo fuel credit" : "Top-up") : (demo ? "Demo fuel payment" : "Fuel payment");
      const label=node("span",description);
      label.append(node("small",(e.station || "CONEX") + " · " + at(e.postedAt)));
      if(e.virtualCard && e.reference) label.append(node("small",e.reference));
      line.append(label,node("strong",(e.kind==="credit"?"+":"−")+price(Math.abs(e.amountMinor))));return line;
    });
    el("wallet-entries").replaceChildren(...(items.length ? items : [node("p",account ? "No wallet activity yet." : "Wallet activity is unavailable.")]));
  }
  el("wallet-scope").addEventListener("change",()=>{ scope=el("wallet-scope").value;draw(true); });
  el("tap-site").addEventListener("change",refreshGrades);
  el("tap-form").addEventListener("submit",event=>{
    event.preventDefault();
    const amountMinor=toMinor(el("tap-amount").value);
    if(!amountMinor || amountMinor > (model?.wallets?.[scope]?.balanceMinor || 0)) {
      el("wallet-message").textContent="Enter a positive amount within your prepaid balance, using up to two decimal places.";return;
    }
    const fields = {scope,stationId:el("tap-site").value,fuel:el("tap-fuel").value,amountMinor};
    const match = JSON.stringify([model.memberLabel, fields]);
    if (uncertainIntent?.match !== match) remember({match, requestId:crypto.randomUUID()});
    act("authorizeNextTap",{...fields,requestId:uncertainIntent.requestId});
  });
  return {clear,render(next){
    if(model && model.memberLabel!==next.memberLabel) clear();
    for (const id of finishedPayments) {
      if (!(next.pendingPayments || []).some(item=>item.paymentId === id)) finishedPayments.delete(id);
    }
    const hadDemo = Boolean(model?.demoFuelStations?.length);
    const hasDemo = Boolean(next.demoFuelStations?.length);
    if (hasDemo !== hadDemo) {
      scope = hasDemo ? "qa" : "pilot";
      el("tap-form-panel").open = false;
      el("tap-amount").value = "";
    }
    model=next;draw();
  }};
}
