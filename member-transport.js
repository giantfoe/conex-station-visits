/* The static builder replaces these settings with the exact adapter URL and a storage key scoped to this app. */
const MEMBER_URL = "https://hmhqgkdocetzoeowkito.supabase.co/functions/v1/conex-visits/member";
const STORAGE_KEY = "conex.visits.session.97d350e75fd5f8a0";
let temporarySession = null;

function currentSession() {
  if (temporarySession) return temporarySession;
  try { return localStorage.getItem(STORAGE_KEY); }
  catch { return null; }
}

function ensureWritableStorage() {
  const probe = STORAGE_KEY + ".check";
  try {
    localStorage.setItem(probe, "1");
    localStorage.removeItem(probe);
    return true;
  } catch { return false; }
}

export async function fetchMember(options, action) {
  const newSession = action === "join" || action === "restore";
  if (newSession && !ensureWritableStorage()) {
    return {response: {ok: false, status: 400}, data: {error: "Enable site storage in this browser to keep your membership on this device."}};
  }

  const sentSession = currentSession();
  const headers = new Headers(options.headers);
  if (sentSession) headers.set("Authorization", "Bearer " + sentSession);
  const response = await fetch(MEMBER_URL, {
    ...options, headers, credentials: "omit", mode: "cors", redirect: "error", referrerPolicy: "no-referrer"
  });
  const data = await response.json().catch(() => null);
  if (response.status === 401 && action !== "restore" && sentSession && currentSession() === sentSession) {
    temporarySession = null;
    try {
      if (localStorage.getItem(STORAGE_KEY) === sentSession) localStorage.removeItem(STORAGE_KEY);
    } catch { /* Storage may be unavailable when a session ends. */ }
  }
  if (data && typeof data === "object") {
    const session = data.memberSession;
    delete data.memberSession;
    if (response.ok && newSession && typeof session === "string" && /^[a-zA-Z0-9._~-]{16,1024}$/.test(session)) {
      try {
        localStorage.setItem(STORAGE_KEY, session);
        temporarySession = null;
      } catch {
        // A successful server response may have rotated the private recovery key already.
        // Keep this page usable and let the member save that fresh key.
        temporarySession = session;
        data.sessionPersistenceFailed = true;
      }
    } else if (response.ok && newSession && (!sentSession || action === "restore")) {
      data.sessionPersistenceFailed = true;
    }
  }
  return {response, data};
}
