const encoder = new TextEncoder();
export const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));
export async function hash(value) { return b64(await crypto.subtle.digest("SHA-256", encoder.encode(value))); }
// 公共站点不登录、不在线改资料；只有资料导入工具凭 IMPORT_TOKEN 写入公共库。
export async function requireImporter(request, env) {
  const token = request.headers.get("Authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (env.IMPORT_TOKEN && token && await hash(token) === await hash(env.IMPORT_TOKEN)) return { id: "import-token", login: "资料导入工具" };
  throw Object.assign(Error("需要资料导入权限"), { status: 403 });
}
