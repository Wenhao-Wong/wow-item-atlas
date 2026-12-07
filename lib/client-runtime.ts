declare const __ATLAS_PAGES__: boolean;
declare const __ATLAS_BASE_PATH__: string;
declare const __ATLAS_API_BASE__: string;
export const splitHosting = typeof __ATLAS_PAGES__ !== "undefined" && __ATLAS_PAGES__;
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
export async function requestApi(url: string, init?: RequestInit) {
  if (splitHosting && !apiBase()) throw Error("后台尚未连接，请管理员先完成部署配置。");
  const response = await fetch(apiBase() + url, { ...init, credentials: splitHosting ? "omit" : "same-origin" });
  const data: any = await response.json();
  if (!response.ok) throw Error(data.error || "操作失败");
  return data;
}
export type Suggestion = {
  kind: "修改建议" | "资料补充";
  itemId?: string;
  itemName?: string;
  content: string;
  contact?: string;
  pageUrl?: string;
};
export type SuggestionResult = {
  sent: boolean;
  fallback?: { to: string; subject: string; body: string };
};
// 公开站点不登录、不在线改资料：提交内容由后台转发到维护邮箱，
// 后台未配置发信服务时返回邮件草稿，由浏览器邮件客户端发出。
export async function submitSuggestion(payload: Suggestion) {
  return (await requestApi("/api/suggest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })) as SuggestionResult;
}
