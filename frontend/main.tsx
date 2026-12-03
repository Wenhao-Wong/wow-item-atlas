import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import Atlas from "@/app/ui";
import { finishLogin, isSignedIn, logout, beginLogin, apiBase } from "@/lib/client-runtime";
import "@/app/globals.css";

function App() {
  const [route, setRoute] = useState(location.hash.slice(1) || "/");
  const [authError, setAuthError] = useState("");
  useEffect(() => {
    const update = () => { setRoute(location.hash.slice(1) || "/"); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  useEffect(() => {
    if (!route.startsWith("/auth?")) return;
    finishLogin(route).catch((e) => { setAuthError(e.message); location.hash = "/"; });
  }, [route]);
  const path = route.split("?")[0];
  const match = /^\/(item|edit|history)\/(\d+)$/.exec(path);
  const mode = match ? match[1] as "item" | "edit" | "history" : path === "/edit" ? "edit" : "home";
  return <>
    <div className="account-bar">
      {!apiBase() ? <span role="alert">后台尚未连接，请管理员配置 ATLAS_API_BASE 后重新发布。</span>
        : <span>公开查询 · 修正按账号保存</span>}
      {authError && <span role="alert">{authError}</span>}
      {isSignedIn() ? <button onClick={logout}>退出登录</button>
        : <button onClick={() => beginLogin().catch((e) => setAuthError(e.message))}>使用 GitHub 登录</button>}
    </div>
    <Atlas key={route} mode={mode} id={match?.[2]} />
  </>;
}
createRoot(document.getElementById("root")!).render(<App />);
