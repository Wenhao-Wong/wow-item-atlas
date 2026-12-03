declare const __ATLAS_PAGES__: boolean;
declare const __ATLAS_BASE_PATH__: string;
declare const __ATLAS_API_BASE__: string;
export const splitHosting = typeof __ATLAS_PAGES__ !== "undefined" && __ATLAS_PAGES__;
const sessionKey = "atlas-github-session";
const loginKey = "atlas-github-login";
export function apiBase() {
  return splitHosting ? __ATLAS_API_BASE__.replace(/\/$/, "") : "";
}
export function siteHref(path: string) {
  if (!splitHosting || !path.startsWith("/") || path.startsWith("//")) return path;
  return __ATLAS_BASE_PATH__ + "#" + path;
}
export function pageSearch() {
  return splitHosting ? location.hash.slice(location.hash.indexOf("?")).replace(/^[^?].*$/, "") : location.search;
}
function session() {
  try { return JSON.parse(sessionStorage.getItem(sessionKey) || "null"); } catch { return null; }
}
export function isSignedIn() { return !!session()?.token; }
export async function requestApi(url: string, init?: RequestInit) {
  if (splitHosting && !apiBase()) throw Error("后台尚未连接，请管理员先完成部署配置。");
  const headers = new Headers(init?.headers);
  if (splitHosting && session()?.token) headers.set("Authorization", "Bearer " + session().token);
  const response = await fetch(apiBase() + url, { ...init, headers, credentials: splitHosting ? "omit" : "same-origin" });
  if (response.status === 401 && splitHosting) sessionStorage.removeItem(sessionKey);
  const data: any = await response.json();
  if (!response.ok) throw Error(data.error || "操作失败");
  return data;
}
export async function downloadBackup() {
  const data = await requestApi("/api/export");
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const link = document.createElement("a"); link.href = url; link.download = "item-atlas-backup.json"; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export async function beginLogin() {
  if (!splitHosting) { location.href = "/signin-with-chatgpt?return_to=" + encodeURIComponent(location.pathname); return; }
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const state = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  sessionStorage.setItem(loginKey, JSON.stringify({ verifier, state, returnTo: location.hash || "#/" }));
  const data = await requestApi("/auth/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ challenge, state }) });
  location.href = data.url;
}
export async function finishLogin(route: string) {
  const params = new URLSearchParams(route.split("?")[1]);
  const pending = JSON.parse(sessionStorage.getItem(loginKey) || "null");
  history.replaceState(null, "", siteHref("/"));
  if (!pending || pending.state !== params.get("state")) throw Error("登录验证失败，请重新登录。");
  sessionStorage.removeItem(loginKey);
  const data = await requestApi("/auth/exchange", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: params.get("code"), verifier: pending.verifier }) });
  sessionStorage.setItem(sessionKey, JSON.stringify(data));
  location.href = __ATLAS_BASE_PATH__ + pending.returnTo;
  location.reload();
}
export function logout() { sessionStorage.removeItem(sessionKey); location.reload(); }
