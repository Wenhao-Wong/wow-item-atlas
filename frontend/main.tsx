import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import Atlas from "@/app/ui";
import { apiBase } from "@/lib/client-runtime";
import { isClaudeAgent } from "@/lib/claude-agents.mjs";
import "@/app/globals.css";

function App() {
  const [route, setRoute] = useState(location.hash.slice(1) || "/");
  useEffect(() => {
    const update = () => { setRoute(location.hash.slice(1) || "/"); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  const path = route.split("?")[0];
  const match = /^\/item\/(\d+)$/.exec(path);
  return <>
    {!apiBase() && <div className="account-bar"><span role="alert">后台尚未连接，请管理员配置 ATLAS_API_BASE 后重新发布。</span></div>}
    <Atlas key={route} mode={match ? "item" : "home"} id={match?.[1]} />
  </>;
}
const root = document.getElementById("root")!;
if (isClaudeAgent(navigator.userAgent)) {
  root.textContent = "本站不允许 Claude 自动访问。";
} else {
  createRoot(root).render(<App />);
}
