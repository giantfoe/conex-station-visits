(() => {
  const ticket = location.hash.slice(1);
  history.replaceState(null, "", location.pathname);
  if (!/^[A-Fa-f0-9]{18}$/.test(ticket)) return;
  const open = document.querySelector("#open");
  open.href = "intent://activate?ticket=" + ticket.toUpperCase() +
    "#Intent;scheme=flottap-qa;package=app.flot.tap.poc;end";
  document.querySelector("#message").textContent =
    "Open Flot Tap on the Android phone that will hold your virtual card. Enrollment links this phone to your existing prepaid demo wallet.";
  open.hidden = false;
  document.querySelector("#hint").hidden = false;
})();
