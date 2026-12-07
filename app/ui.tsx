"use client";
import { useState, useEffect, useMemo, useRef, createContext, useContext } from "react";
import {
  Search,
  BookOpen,
  Layers,
  Link2,
  FileText,
  ChevronRight,
  ExternalLink,
  Menu,
  X,
  RefreshCw,
  Hammer,
  ScrollText,
  Swords,
  Package,
  CornerDownRight,
  ShieldCheck,
  AlertCircle,
  Send,
  MessageSquarePlus,
} from "lucide-react";
import type { Item, Ref } from "@/lib/types";
import { siteHref, pageSearch, requestApi, submitSuggestion } from "@/lib/client-runtime";

// Keep item navigation independent of client-side RSC prefetching so links
// work consistently in the deployed Worker and with browser back/forward.
function Link(props: React.AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a {...props} href={props.href ? siteHref(props.href) : props.href} />;
}

const fmt = (v: string) =>
  v
    ? new Date(v).toLocaleString("zh-CN", {
        timeZone: "Asia/Shanghai",
        hour12: false,
      })
    : "尚未核验";
const names: Record<string, string> = {
  craft: "专业制作",
  quest: "任务奖励",
  drop: "怪物掉落",
  gather: "采集 / 钓鱼",
  world: "探索 / 开容器",
  open: "开启容器",
  contains: "容器内容",
  unknown: "待补充",
  vendor: "商人 / 兑换",
  usage: "任务用途",
  learn: "教授配方",
};
const SUGGEST_EMAIL = "598449724@qq.com";
const CurrentItemId = createContext<string | null>(null);
export function ItemLink({ item }: { item: Ref }) {
  const currentId = useContext(CurrentItemId);
  if (item.id === currentId) return <span className="current-item" title="当前物品">{item.name}</span>;
  return (
    <Link className="item-link" href={"/item/" + item.id}>
      {item.name}
    </Link>
  );
}
function LinkedText({ text, refs = [] }: { text?: string; refs?: Ref[] }) {
  if (!text) return null;
  const byName = new Map(refs.map((x) => [x.name, x]));
  const all = [...byName.keys()]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  const escape = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(
    "\\[\\[(\\d+)\\|([^\\]]+)\\]\\]" +
      (all.length ? "|" + all.map(escape).join("|") : ""),
    "g",
  );
  const parts: React.ReactNode[] = [];
  let last = 0;
  let m;
  while ((m = regex.exec(text))) {
    parts.push(text.slice(last, m.index));
    const r = m[1] ? { id: m[1], name: m[2] } : byName.get(m[0]);
    parts.push(r ? <ItemLink key={m.index} item={r} /> : m[0]);
    last = regex.lastIndex;
  }
  parts.push(text.slice(last));
  return <span className="linked-text">{parts}</span>;
}
function ItemSourceBlock({ section: s, item }: { section: Item["sections"][number]; item: Item }) {
  const products = (s.products || []).filter((product) => product.id !== item.id);
  return (
    <article className="source-block">
      <h3>
        <span className={"source-icon " + s.type}>
          {s.type === "craft" ? (
            <Hammer size={18} />
          ) : s.type === "quest" ? (
            <ScrollText size={18} />
          ) : s.type === "drop" ? (
            <Swords size={18} />
          ) : (
            <Package size={18} />
          )}
        </span>
        <LinkedText
          text={s.title}
          refs={item.references}
        />
      </h3>
      <p>
        <LinkedText
          text={s.text}
          refs={item.references}
        />
      </p>
      {!!s.plans?.length && (
        <div className="reference-list">
          <h4>学习图纸</h4>
          {s.plans.map((r) => (
            <div key={r.id}>
              <ItemLink item={r} />
            </div>
          ))}
        </div>
      )}
      {!!s.items?.length && (
        <div className="reference-list">
          <h4>
            {s.type === "craft" || s.type === "learn"
              ? "制作材料"
              : s.type === "open" ? "来源容器"
              : s.type === "quest"
                ? "任务及关联环节所需物品"
                : "关联物品"}
          </h4>
          {s.items.map((r, j) => (
            <div key={r.id + "-" + j}>
              <ItemLink item={r} />
              {(s.type !== "open" || r.count !== undefined) && <span className="amount">
                × {r.count || 1}
              </span>}
            </div>
          ))}
        </div>
      )}
      {!!products.length && (
        <div className="reference-list">
          <h4>
            {s.type === "learn"
              ? "可制作物品"
              : s.type === "contains" ? "可开出物品"
              : s.type === "craft" ? "其他产出" : "其他奖励物品（含可选）"}
          </h4>
          {products.map((r, j) => (
            <div key={r.id + "-" + j}>
              <ItemLink item={r} />
              {(s.type !== "contains" || r.count !== undefined) && <span className="amount">
                × {r.count || 1}
              </span>}
            </div>
          ))}
        </div>
      )}
      {s.note && (
        <div className="source-note">
          <LinkedText
            text={s.note}
            refs={item.references}
          />
        </div>
      )}
      {s.sourceUrl && (
        <a
          className="source-original"
          href={s.sourceUrl}
          target="_blank"
          rel="noreferrer"
        >
          查看原始来源
          <ExternalLink size={13} />
        </a>
      )}
    </article>
  );
}
// 站点图标：金色边框 + 摊开的典籍与罗盘星芒，原创绘制，风格贴近游戏内物品图标。
function BrandIcon({ size = 40 }: { size?: number }) {
  return (
    <svg className="brand-icon" width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="无限物品志">
      <defs>
        <linearGradient id="atlas-frame" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f1d79a" />
          <stop offset="0.5" stopColor="#c9aa71" />
          <stop offset="1" stopColor="#7d6435" />
        </linearGradient>
        <radialGradient id="atlas-bg" cx="0.5" cy="0.4" r="0.75">
          <stop offset="0" stopColor="#2b3a67" />
          <stop offset="1" stopColor="#0b1022" />
        </radialGradient>
        <linearGradient id="atlas-page" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fbf3dd" />
          <stop offset="1" stopColor="#d9c9a3" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="12" fill="url(#atlas-frame)" />
      <rect x="6" y="6" width="52" height="52" rx="9" fill="url(#atlas-bg)" />
      <path d="M14 44c6-4 12-4 18 0 6-4 12-4 18 0V26c-6-4-12-4-18 0-6-4-12-4-18 0z" fill="url(#atlas-page)" stroke="#6b5326" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M32 26v18" stroke="#6b5326" strokeWidth="1.6" />
      <path d="M32 12l3.2 7.4 7.8.6-6 5 1.9 7.6L32 28.4l-6.9 4.2 1.9-7.6-6-5 7.8-.6z" fill="#ffd166" stroke="#8a6a1f" strokeWidth="1.2" strokeLinejoin="round" />
      <circle cx="32" cy="22" r="2.2" fill="#7fb3e0" />
    </svg>
  );
}
type SuggestPreset = { itemId?: string; itemName?: string; kind?: "修改建议" | "资料补充" };
function SuggestionPanel({
  open,
  preset,
  onClose,
  onDone,
}: {
  open: boolean;
  preset: SuggestPreset;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [kind, setKind] = useState<"修改建议" | "资料补充">(preset.kind || "修改建议"),
    [itemId, setItemId] = useState(preset.itemId || ""),
    [itemName, setItemName] = useState(preset.itemName || ""),
    [content, setContent] = useState(""),
    [contact, setContact] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    setKind(preset.kind || "修改建议");
    setItemId(preset.itemId || "");
    setItemName(preset.itemName || "");
    setError("");
  }, [preset, open]);
  if (!open) return null;
  async function send(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (content.trim().length < 5) {
      setError("请填写至少 5 个字的内容。");
      return;
    }
    setBusy(true);
    try {
      const result = await submitSuggestion({
        kind,
        itemId: itemId.trim() || undefined,
        itemName: itemName.trim() || undefined,
        content: content.trim(),
        contact: contact.trim() || undefined,
        pageUrl: location.href,
      });
      if (result.sent) {
        onDone("已发送到维护邮箱，感谢反馈。");
        onClose();
        return;
      }
      const fallback = result.fallback;
      if (fallback) {
        location.href =
          "mailto:" +
          fallback.to +
          "?subject=" +
          encodeURIComponent(fallback.subject) +
          "&body=" +
          encodeURIComponent(fallback.body);
        onDone("已打开邮件客户端，请确认发送（收件人 " + fallback.to + "）。");
        onClose();
        return;
      }
      setError("提交失败，请稍后重试。");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="提交修改建议或资料补充">
      <form className="modal-panel" onSubmit={send}>
        <div className="modal-head">
          <h2>
            <MessageSquarePlus size={20} />
            提交修改建议 / 资料补充
          </h2>
          <button type="button" className="icon-button" aria-label="关闭" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <p className="subtle">
          网站不再在线修改资料。填写后发送到维护邮箱 {SUGGEST_EMAIL}，核验后由我们更新。
        </p>
        <label>
          类型
          <select value={kind} onChange={(e) => setKind(e.target.value as "修改建议" | "资料补充")}>
            <option value="修改建议">修改建议</option>
            <option value="资料补充">资料补充</option>
          </select>
        </label>
        <div className="two-fields">
          <label>
            物品 ID（可选）
            <input value={itemId} onChange={(e) => setItemId(e.target.value)} placeholder="例如 2840" inputMode="numeric" />
          </label>
          <label>
            物品名称（可选）
            <input value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder="例如 铜锭" />
          </label>
        </div>
        <label>
          内容
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            maxLength={2000}
            placeholder="请写明要修改或补充的内容，以及依据的来源链接（如有）"
            required
          />
        </label>
        <label>
          联系方式（可选）
          <input value={contact} onChange={(e) => setContact(e.target.value)} maxLength={120} placeholder="便于我们回复核实" />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="primary-button" disabled={busy}>
            <Send size={15} />
            {busy ? "正在提交…" : "提交"}
          </button>
        </div>
      </form>
    </div>
  );
}
const api = requestApi;
export default function Atlas({
  mode,
  id,
}: {
  mode: "home" | "item";
  id?: string;
}) {
  const [q, setQ] = useState(""),
    [query, setQuery] = useState(""),
    [rows, setRows] = useState<any[]>([]),
    [busy, setBusy] = useState(!!id),
    [error, setError] = useState(""),
    [warning, setWarning] = useState(""),
    [filter, setFilter] = useState("all"),
    [page, setPage] = useState(1),
    [total, setTotal] = useState(0),
    [item, setItem] = useState<Item | null>(null),
    [mobile, setMobile] = useState(false),
    [tab, setTab] = useState("all"),
    [notice, setNotice] = useState(""),
    [reload, setReload] = useState(0),
    [usage, setUsage] = useState<Ref[] | null>(null),
    [usageBusy, setUsageBusy] = useState(false),
    [usageNext, setUsageNext] = useState<number | null>(0),
    [usageWarning, setUsageWarning] = useState(""),
    [recent, setRecent] = useState<Ref[]>([]),
    [suggest, setSuggest] = useState<{ open: boolean; preset: SuggestPreset }>({ open: false, preset: {} });
  const input = useRef<HTMLInputElement>(null);
  const openSuggest = (preset: SuggestPreset = {}) => setSuggest({ open: true, preset });
  useEffect(() => {
    try {
      setRecent(JSON.parse(localStorage.getItem("atlas-recent") || "[]"));
    } catch {}
  }, []);
  useEffect(() => {
    if (mode !== "home") return;
    const params = new URLSearchParams(pageSearch());
    const term = params.get("q") || "";
    setQ(term);
    setQuery(term);
  }, [mode]);
  useEffect(() => {
    if (mode !== "home") return;
    if (!query) {
      setRows([]);
      setTotal(0);
      setWarning("");
      setError("");
      setBusy(false);
      return;
    }
    const controller = new AbortController();
    setBusy(true);
    setError("");
    api("/api/items/search?q=" + encodeURIComponent(query) + "&page=" + page, {
      signal: controller.signal,
    })
      .then((d) => {
        setRows(d.items);
        setWarning(d.warning || "");
        setTotal(d.total);
      })
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [mode, query, page, reload]);
  useEffect(() => {
    if (!id || mode === "home") return;
    let active = true;
    setBusy(true);
    setError("");
    api("/api/items/" + id)
      .then((d) => {
        if (!active) return;
        setItem(d);
        try {
          const prior = JSON.parse(
            localStorage.getItem("atlas-recent") || "[]",
          );
          const next = [
            { id: d.id, name: d.name },
            ...prior.filter((x: Ref) => x.id !== d.id),
          ].slice(0, 6);
          localStorage.setItem("atlas-recent", JSON.stringify(next));
          setRecent(next);
        } catch {}
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [id, mode, reload]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLTextAreaElement)
      ) {
        e.preventDefault();
        if (mode === "home") input.current?.focus();
        else location.href = siteHref("/");
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [mode]);
  const acquisitionSections = (item?.sections || []).filter((section) => !["learn", "usage", "contains"].includes(section.type));
  const purposeSections = (item?.sections || []).filter((section) => ["learn", "usage", "contains"].includes(section.type));
  const visible = useMemo(
    () =>
      rows.filter(
        (x) =>
          filter === "all" ||
          (filter === "装备" && x.category === "装备") ||
          (filter === "材料" && x.category === "材料") ||
          (filter === "配方" &&
            (x.name.includes("设计图") || x.category === "配方")) ||
          x.sections?.some((s: any) => s.type === filter),
      ),
    [rows, filter],
  );
  useEffect(() => {
    setUsage(null);
    setUsageNext(0);
    setUsageWarning("");
    setTab("all");
  }, [id]);
  async function loadUsage() {
    setUsageBusy(true);
    try {
      const d = await api("/api/usage/" + id + "?offset=" + (usageNext || 0));
      setUsage((x) => [
        ...new Map([...(x || []), ...d.items].map((r) => [r.id, r])).values(),
      ]);
      setUsageNext(d.next);
      setUsageWarning(d.warning || "");
    } catch (e) {
      setUsageWarning((e as Error).message);
    } finally {
      setUsageBusy(false);
    }
  }
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode !== "home") {
      location.href = siteHref("/?q=" + encodeURIComponent(q));
      return;
    }
    setQuery(q.trim());
    setPage(1);
    setFilter("all");
    history.replaceState(null, "", siteHref("/?q=" + encodeURIComponent(q.trim())));
  };
  async function refresh() {
    if (!id) return;
    setBusy(true);
    try {
      setItem(await api("/api/items/" + id + "?refresh=1"));
      setNotice("已重新读取来源。");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <CurrentItemId.Provider value={mode === "home" ? null : id || null}>
    <div className="app-shell">
      <aside className={"sidebar " + (mobile ? "open" : "")}>
        <Link href="/" className="brand">
          <div className="brand-symbol">
            <BrandIcon />
          </div>
          <div>
            无限物品志<small>THE ITEM ATLAS</small>
          </div>
        </Link>
        <button
          className="mobile-close icon-button"
          onClick={() => setMobile(false)}
          aria-label="关闭菜单"
        >
          <X />
        </button>
        <div className="realm-label">
          魔兽世界：无限 <span>国服</span>
        </div>
        <div className="nav-label">探索资料</div>
        <nav>
          <a className={mode === "home" ? "active" : ""} href={siteHref("/")}>
            <Search size={18} />
            物品查询<span className="nav-key">/</span>
          </a>
        </nav>
        <div className="sidebar-divider" />
        <div className="nav-label">最近浏览</div>
        <div className="recent-list">
          {recent.length ? (
            recent.map((r) => (
              <Link key={r.id} href={"/item/" + r.id}>
                <span className="recent-dot" />
                {r.name}
              </Link>
            ))
          ) : (
            <p>打开物品后，足迹会留在这里。</p>
          )}
        </div>
        <div className="sidebar-bottom">
          <div className="scope">
            <ShieldCheck size={17} />
            <span>
              公开资料库<small>来源可查 · 建议可提交</small>
            </span>
          </div>
          <p>游戏内容以国服客户端为准</p>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumbs">
            <button
              className="icon-button mobile-menu"
              onClick={() => setMobile(true)}
              aria-label="打开菜单"
            >
              <Menu size={20} />
            </button>
            <BookOpen size={16} />
            <Link href="/">资料库</Link>
            <ChevronRight size={14} />
            <span>{mode === "home" ? "物品查询" : item?.name || "物品详情"}</span>
          </div>
          <div className="top-note">中文 · 中国国服</div>
        </header>
        <main>
          {notice && (
            <div className="notice" role="status">
              {notice}
              <button
                className="icon-button"
                aria-label="关闭提示"
                onClick={() => setNotice("")}
              >
                <X size={16} />
              </button>
            </div>
          )}
          {mode === "home" ? (
            <>
              <section className="hero">
                <div className="hero-copy">
                  <span className="eyebrow">
                    <span /> THE ITEM ATLAS / 无限物品志
                  </span>
                  <h1>深度物品查询</h1>
                  <p>
                    查询属性，追溯来源。
                    <br />
                    从成品到材料，让每一次点击都有答案。
                  </p>
                  <form className="search-box" onSubmit={submit}>
                    <Search size={23} />
                    <input
                      ref={input}
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                      placeholder="输入物品名称、部分名称或物品 ID"
                      aria-label="搜索物品"
                    />
                    <kbd>/</kbd>
                    <button type="submit">查询物品</button>
                  </form>
                </div>
                <div className="hero-map">
                  <div className="map-label">
                    <Link2 size={15} />
                    沿着物品，继续探索
                  </div>
                  <Link className="map-root" href="/item/250528">
                    <span className="quality-line" />
                    <div>
                      <small>专业制作 · 锻造</small>
                      <strong>老兵的镀银链甲头盔</strong>
                    </div>
                    <ChevronRight size={17} />
                  </Link>
                  <div className="map-branch">
                    <CornerDownRight size={18} />
                    <Link href="/item/2841">
                      青铜锭 <span>×15</span>
                    </Link>
                    <Link href="/item/3478">
                      粗制砂轮 <span>×6</span>
                    </Link>
                  </div>
                  <div className="map-branch deeper">
                    <CornerDownRight size={18} />
                    <Link href="/item/2840">铜锭</Link>
                    <span className="map-plus">+</span>
                    <Link href="/item/3576">锡锭</Link>
                  </div>
                  <div className="map-caption">
                    合成关系示意，仅展示部分材料；点击查看完整配方
                  </div>
                </div>
              </section>
              {query && (
                <section className="catalog">
                  <div className="section-top">
                    <div>
                      <h2>查询结果</h2>
                      <p>
                        搜索“{query}” · {busy ? "查询中" : total + " 条结果"}
                      </p>
                    </div>
                  </div>
                  <div className="filter-row">
                    {[
                      ["all", "全部物品"],
                      ["装备", "装备"],
                      ["材料", "材料"],
                      ["craft", "制作"],
                      ["quest", "任务"],
                      ["drop", "掉落"],
                    ].map(([v, n]) => (
                      <button
                        key={v}
                        className={filter === v ? "selected" : ""}
                        onClick={() => setFilter(v)}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                  {filter !== "all" && (
                    <p className="filter-note">
                      筛选当前已返回且具有分类信息的条目；在线结果请进入详情查看来源。
                    </p>
                  )}
                  {warning && (
                    <div className="warning">
                      <AlertCircle size={17} />
                      {warning}
                    </div>
                  )}
                  {error && (
                    <div className="error" role="alert">
                      {error}
                      <button onClick={() => setReload((x) => x + 1)}>
                        重试
                      </button>
                    </div>
                  )}
                  {busy ? (
                    <div className="loading">
                      <RefreshCw className="spinning" size={22} />
                      正在检索物品资料…
                    </div>
                  ) : visible.length ? (
                    <div className="item-table">
                      <div className="table-head">
                        <span>物品名称</span>
                        <span>类型 / 部位</span>
                        <span>物品等级</span>
                        <span>获取方式</span>
                        <span>资料状态</span>
                      </div>
                      {visible.map((x) => (
                        <Link
                          className="item-row"
                          key={x.id}
                          href={"/item/" + x.id}
                        >
                          <div className="name-cell">
                            <span
                              className={"item-monogram q" + (x.qualityId || 1)}
                            >
                              {x.name.slice(0, 1)}
                            </span>
                            <div>
                              <strong
                                className={"quality q" + (x.qualityId || 1)}
                              >
                                {x.name}
                              </strong>
                              <small>物品 #{x.id}</small>
                            </div>
                          </div>
                          <span>
                            {x.category || "物品"}
                            {x.attributes?.find(
                              (a: any) => a.label === "装备部位",
                            )?.value
                              ? " · " +
                                x.attributes.find(
                                  (a: any) => a.label === "装备部位",
                                ).value
                              : ""}
                          </span>
                          <span className="mono">{x.level || "—"}</span>
                          <span className="source-tags">
                            {[
                              ...new Set(
                                (x.sections || [])
                                  .map((s: any) => s.type)
                                  .filter((s: string) => s !== "usage"),
                              ),
                            ]
                              .slice(0, 2)
                              .map((s: any) => (
                                <span key={s}>{names[s] || "其他"}</span>
                              ))}
                            {!x.sections && "详情内查看"}
                          </span>
                          <span className="status-label">
                            <FileText size={13} />
                            {x.checkedAt ? "来源参考" : "在线来源"}
                            <ChevronRight size={15} />
                          </span>
                        </Link>
                      ))}
                    </div>
                  ) : (
                    <div className="empty-state">
                      <Package size={32} />
                      <h3>暂未找到匹配物品</h3>
                      <p>尝试缩短名称，或使用物品 ID 查询；进入物品页后可提交资料补充。</p>
                    </div>
                  )}
                  {visible.length > 0 && (
                    <div className="pagination">
                      <button
                        disabled={page === 1 || busy}
                        onClick={() => setPage((v) => v - 1)}
                      >
                        上一页
                      </button>
                      <span>第 {page} 页</span>
                      <button
                        disabled={busy || rows.length < 30}
                        onClick={() => setPage((v) => v + 1)}
                      >
                        下一页
                      </button>
                    </div>
                  )}
                  <div className="catalog-foot">
                    <span>
                      <Link2 size={14} />
                      物品名称均可点击，继续追查相关材料和来源
                    </span>
                    <span>有缺漏可在物品页提交修改建议</span>
                  </div>
                </section>
              )}
            </>
          ) : busy ? (
            <div className="loading tall">
              <RefreshCw className="spinning" size={24} />
              正在追溯物品资料…
            </div>
          ) : error ? (
            <div className="empty-state">
              <AlertCircle size={35} />
              <h1>资料暂未就绪</h1>
              <p>{error}</p>
              <button
                className="secondary-button"
                onClick={() => setReload((v) => v + 1)}
              >
                重试读取
              </button>
              <button
                className="primary-button"
                onClick={() => openSuggest({ kind: "资料补充", itemId: id })}
              >
                提交这件物品的资料补充
              </button>
            </div>
          ) : item ? (
            <>
              <div className="detail-title">
                <div>
                  <div className="eyebrow">
                    ITEM #{item.id}{" "}
                    <span className="edition">{item.region}</span>
                  </div>
                  <h1 className={"quality q" + item.qualityId}>{item.name}</h1>
                  <div className="detail-sub">
                    <span>{item.quality}</span>
                    <span>{item.category}</span>
                    {item.level && <span>物品等级 {item.level}</span>}
                    <span>{item.status}</span>
                  </div>
                </div>
                <div className="detail-actions">
                  <button
                    className="secondary-button"
                    onClick={() => openSuggest({ itemId: item.id, itemName: item.name })}
                  >
                    <MessageSquarePlus size={16} />
                    提交修改建议
                  </button>
                </div>
              </div>
              <div className="detail-grid">
                <div>
                  <section className="panel attributes-panel">
                    <h2>
                      <Layers size={20} />
                      物品属性
                    </h2>
                    {item.description && (
                      <p>
                        <LinkedText
                          text={item.description}
                          refs={item.references}
                        />
                      </p>
                    )}
                    <dl className="attribute-list">
                      {item.attributes.map((a, i) => (
                        <div key={i}>
                          <dt>{a.label}</dt>
                          <dd>
                            <LinkedText
                              text={a.value}
                              refs={item.references}
                            />
                          </dd>
                        </div>
                      ))}
                    </dl>
                    {!item.attributes.length && (
                      <p className="subtle">属性资料待补充。</p>
                    )}
                  </section>
                  <section className="panel acquisition">
                    <div className="section-top">
                      <h2><CornerDownRight size={20} />获取来源</h2>
                      <span className="count-badge">{acquisitionSections.length}</span>
                    </div>
                    {acquisitionSections.length > 0 ? <>
                      <div className="detail-tabs">
                        {[["all", "全部"], ["gather", "采集 / 钓鱼"], ["craft", "制作"], ["quest", "任务"], ["drop", "掉落"], ["open", "开启容器"], ["world", "探索 / 物件"], ["vendor", "购买 / 兑换"]]
                          .filter(([value]) => value === "all" || acquisitionSections.some((section) => section.type === value))
                          .map(([value, label]) => <button key={value} onClick={() => setTab(value)} className={tab === value ? "selected" : ""}>{label}</button>)}
                      </div>
                      {acquisitionSections.filter((section) => tab === "all" || section.type === tab)
                        .map((section, index) => <ItemSourceBlock key={index} section={section} item={item} />)}
                    </> : <p className="subtle">获取来源待补充。</p>}
                  </section>
                  <section className="panel purposes">
                    <h2><Link2 size={20} />用途</h2>
                    {purposeSections.map((section, index) => <ItemSourceBlock key={index} section={section} item={item} />)}
                    <div className={"reverse-usage" + (purposeSections.length ? " separated" : "")}>
                      <div className="section-top">
                        <h3>用于制作</h3>
                        {usageNext !== null && <button className="secondary-button" onClick={loadUsage} disabled={usageBusy}>
                          {usageBusy ? "查询中…" : usage === null ? "查询制作用途" : "加载更多"}
                        </button>}
                      </div>
                      {usage === null ? <p className="subtle">查看哪些成品会用到这件物品。</p>
                        : usage.some((ref) => ref.id !== item.id) ? <div className="usage-list">
                          {usage.filter((ref) => ref.id !== item.id).map((ref) => <ItemLink key={ref.id} item={ref} />)}
                        </div> : <p className="subtle">当前资料未列出使用这件物品的配方。</p>}
                      {usageWarning && <p className="warning">{usageWarning}</p>}
                    </div>
                  </section>
                </div>
                <aside className="detail-aside">
                  <section className="panel provenance">
                    <h2>
                      <ShieldCheck size={19} />
                      资料依据
                    </h2>
                    <div className="provenance-row">
                      <span>适用范围</span>
                      <strong>{item.region}</strong>
                    </div>
                    <div className="provenance-row">
                      <span>核验状态</span>
                      <strong>{item.status}</strong>
                    </div>
                    <div className="provenance-row">
                      <span>最后核验</span>
                      <strong>{fmt(item.checkedAt)}</strong>
                    </div>
                    <div className="provenance-row">
                      <span>最后修改</span>
                      <strong>{fmt(item.updatedAt)}</strong>
                    </div>
                    <p className="subtle">{item.version}</p>
                    <button
                      className="secondary-button full-width"
                      disabled={busy}
                      onClick={refresh}
                    >
                      <RefreshCw size={15} />
                      重新读取来源
                    </button>
                  </section>
                  <section className="panel">
                    <h2>来源链接</h2>
                    {item.sources.map((s, i) => (
                      <div className="source-citation" key={i}>
                        {s.url ? (
                          <a href={s.url} target="_blank" rel="noreferrer">
                            {s.name}
                            <ExternalLink size={13} />
                          </a>
                        ) : (
                          <strong>{s.name}</strong>
                        )}
                        <p>
                          <LinkedText text={s.note} refs={item.references} />
                        </p>
                      </div>
                    ))}
                  </section>
                  {item.warnings.map((w, i) => (
                    <p className="warning" key={i}>
                      {w}
                    </p>
                  ))}
                  <p className="price-placeholder">拍卖行行情尚未接入</p>
                </aside>
              </div>
            </>
          ) : null}
          <footer>
            <span>
              无限物品志 <span className="footer-separator">/</span>{" "}
              深度物品查询
            </span>
            <span>非官方个人资料工具 · 游戏内容版权归暴雪娱乐所有</span>
          </footer>
        </main>
      </div>
      <SuggestionPanel
        open={suggest.open}
        preset={suggest.preset}
        onClose={() => setSuggest((s) => ({ ...s, open: false }))}
        onDone={(message) => setNotice(message)}
      />
    </div>
    </CurrentItemId.Provider>
  );
}
