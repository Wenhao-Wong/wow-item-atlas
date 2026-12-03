"use client";
import { useState, useEffect, useMemo, useRef } from "react";
import {
  Search,
  BookOpen,
  Layers,
  Plus,
  Database,
  Link2,
  FileText,
  Clock,
  Download,
  Upload,
  ChevronRight,
  Check,
  ExternalLink,
  Menu,
  X,
  PenLine,
  RefreshCw,
  Hammer,
  ScrollText,
  Swords,
  Package,
  CornerDownRight,
  ShieldCheck,
  Save,
  Trash2,
  AlertCircle,
} from "lucide-react";
import type { Item, Ref } from "@/lib/types";
import { validateItem, linkKnownItems } from "@/lib/catalog.mjs";

// Keep item navigation independent of client-side RSC prefetching so links
// work consistently in the deployed Worker and with browser back/forward.
function Link(props: React.AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a {...props} />;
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
  unknown: "待补充",
  vendor: "商人 / 兑换",
  usage: "任务用途",
  learn: "教授配方",
};
const blank = (id = ""): Item => ({
  id,
  name: "",
  aliases: [],
  quality: "普通",
  qualityId: 1,
  category: "物品",
  level: null,
  description: "",
  attributes: [],
  sections: [],
  references: [],
  sources: [{ name: "手动核验", url: "", note: "" }],
  version: "待确认",
  region: "中国国服 · 魔兽世界：无限",
  status: "待核验",
  checkedAt: "",
  updatedAt: "",
  warnings: [],
  revision: 0,
});
export function ItemLink({ item }: { item: Ref }) {
  return (
    <Link className="item-link" href={"/item/" + item.id}>
      {item.name}
      <span className="link-mark">
        <Link2 size={10} />
      </span>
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
async function api(url: string, init?: RequestInit) {
  const r = await fetch(url, init);
  const d: any = await r.json();
  if (!r.ok) throw Error(d.error || "操作失败");
  return d;
}
export default function Atlas({
  mode,
  id,
}: {
  mode: "home" | "item" | "edit" | "history";
  id?: string;
}) {
  const [q, setQ] = useState(""),
    [query, setQuery] = useState(""),
    [rows, setRows] = useState<any[]>([]),
    [busy, setBusy] = useState(mode === "home" || !!id),
    [error, setError] = useState(""),
    [warning, setWarning] = useState(""),
    [filter, setFilter] = useState("all"),
    [page, setPage] = useState(1),
    [total, setTotal] = useState(0),
    [item, setItem] = useState<Item | null>(null),
    [hist, setHist] = useState<any[]>([]),
    [mobile, setMobile] = useState(false),
    [tab, setTab] = useState("all"),
    [notice, setNotice] = useState(""),
    [reload, setReload] = useState(0),
    [usage, setUsage] = useState<Ref[] | null>(null),
    [usageBusy, setUsageBusy] = useState(false),
    [usageNext, setUsageNext] = useState<number | null>(0),
    [usageWarning, setUsageWarning] = useState(""),
    [backup, setBackup] = useState(false),
    [recent, setRecent] = useState<Ref[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const imported = useRef<HTMLInputElement>(null);
  useEffect(() => {
    try {
      setRecent(JSON.parse(localStorage.getItem("atlas-recent") || "[]"));
    } catch {}
  }, []);
  useEffect(() => {
    if (mode !== "home") return;
    const params = new URLSearchParams(location.search);
    const term = params.get("q") || "";
    setQ(term);
    setQuery(term);
  }, [mode]);
  useEffect(() => {
    if (mode !== "home") return;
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
    if (mode === "history")
      api("/api/history/" + id)
        .then(setHist)
        .catch((e) => setError(e.message));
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
        else location.href = "/";
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [mode]);
  const visible = useMemo(
    () =>
      rows.filter(
        (x) =>
          filter === "all" ||
          (filter === "manual" && x.manual) ||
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
      location.href = "/?q=" + encodeURIComponent(q);
      return;
    }
    setQuery(q.trim());
    setPage(1);
    setFilter("all");
    history.replaceState(null, "", "/?q=" + encodeURIComponent(q.trim()));
  };
  async function refresh() {
    if (!id) return;
    setBusy(true);
    try {
      setItem(await api("/api/items/" + id + "?refresh=1"));
      setNotice("已重新读取来源；人工修正始终保留。");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function restore(h: any) {
    try {
      const data = JSON.parse(h.payload);
      await api("/api/items/" + id, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          item: data,
          expected: item?.revision || 0,
          note: "恢复至修订 #" + h.revision,
        }),
      });
      location.href = "/item/" + id;
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function importBackup(file?: File) {
    if (!file) return;
    try {
      const d = await api("/api/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: await file.text(),
      });
      setNotice(
        "已恢复 " + d.imported + " 件，保留现有 " + d.skipped + " 件。",
      );
      setReload((v) => v + 1);
    } catch (e) {
      setNotice((e as Error).message);
    }
    if (imported.current) imported.current.value = "";
  }
  return (
    <div className="app-shell">
      <aside className={"sidebar " + (mobile ? "open" : "")}>
        <Link href="/" className="brand">
          <div className="brand-symbol">
            <BookOpen size={23} />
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
          <a className={mode === "home" && !backup ? "active" : ""} href="/">
            <Search size={18} />
            物品查询<span className="nav-key">/</span>
          </a>
          <a href="/edit" className={mode === "edit" ? "active" : ""}>
            <Plus size={18} />
            新增物品
          </a>
          <button
            onClick={() => {
              setBackup(!backup);
              setMobile(false);
            }}
            className={backup ? "active" : ""}
          >
            <Database size={18} />
            数据维护
          </button>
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
              个人资料库<small>资料可追溯 · 修正可恢复</small>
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
            <span>
              {backup
                ? "数据维护"
                : mode === "home"
                  ? "物品查询"
                  : mode === "edit"
                    ? "编辑资料"
                    : mode === "history"
                      ? "修改记录"
                      : item?.name || "物品详情"}
            </span>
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
          {backup ? (
            <>
              <div className="page-heading">
                <span className="eyebrow">YOUR KNOWLEDGE, KEPT SAFE</span>
                <h1>数据维护</h1>
                <p>保存你的修正，也保留每一次判断的依据。</p>
              </div>
              <div className="two-columns">
                <section className="panel">
                  <h2>
                    <Download size={20} />
                    导出个人资料
                  </h2>
                  <p>
                    导出所有手动维护的物品及修改记录。在线查询数据与首批资料无需重复备份。
                  </p>
                  <a className="primary-button" href="/api/export" download>
                    下载 JSON 备份
                  </a>
                </section>
                <section className="panel">
                  <h2>
                    <Upload size={20} />
                    恢复备份
                  </h2>
                  <p>
                    恢复缺失物品，保留现有同 ID
                    条目。历史记录保留在备份内供查阅；恢复操作另记一条新修订。
                  </p>
                  <input
                    type="file"
                    ref={imported}
                    hidden
                    accept=".json,application/json"
                    onChange={(e) => importBackup(e.target.files?.[0])}
                  />
                  <button
                    className="secondary-button"
                    onClick={() => imported.current?.click()}
                  >
                    选择备份文件
                  </button>
                </section>
              </div>
              <section className="panel source-explainer">
                <h2>资料从哪里来</h2>
                <p>
                  在线查询接入{" "}
                  <a
                    href="https://wuxianwow.com/about"
                    target="_blank"
                    rel="noreferrer"
                  >
                    无限图鉴 wuxianwow.com
                  </a>{" "}
                  的公开只读接口，显示物品、配方和任务的原始来源链接。属性推算、临时掉落记录与待核验信息分别标注。
                </p>
                <p>
                  人工修正保存在你的账号下，不会被外部资料自动覆盖。当前网站仅向站点所有者开放。
                </p>
                <p>
                  拍卖行行情尚未接入；未来会按市场、阵营、价格类型和采集时间独立记录。
                </p>
              </section>
            </>
          ) : mode === "home" ? (
            <>
              <section className="hero">
                <div className="hero-copy">
                  <span className="eyebrow">
                    <span /> THE ITEM ATLAS / 无限物品志
                  </span>
                  <h1>
                    每一件物品，
                    <br />
                    都有<span>来处。</span>
                  </h1>
                  <p>
                    查询属性，追溯来源。
                    <br />
                    从成品到材料，让每一次点击都有答案。
                  </p>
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
                    物品、图纸、材料，均可点击查阅
                  </div>
                </div>
              </section>
              <section className="search-section">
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
                <div className="search-suggestions">
                  <span>试试搜索</span>
                  {["镀银", "维里甘之拳", "青铜锭", "缚骨者"].map((s) => (
                    <button
                      key={s}
                      onClick={() => {
                        setQ(s);
                        setQuery(s);
                        setPage(1);
                        setFilter("all");
                      }}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </section>
              <section className="catalog">
                <div className="section-top">
                  <div>
                    <h2>{query ? "查询结果" : "从这里开始探索"}</h2>
                    <p>
                      {query
                        ? "搜索“" +
                          query +
                          "” · " +
                          (busy ? "查询中" : total + " 条结果")
                        : "按中文名称或物品 ID 查询，也可维护自己的资料"}
                    </p>
                  </div>
                  <Link href="/edit" className="quiet-button">
                    <Plus size={16} />
                    补充物品
                  </Link>
                </div>
                <div className="filter-row">
                  {[
                    ["all", "全部物品"],
                    ["装备", "装备"],
                    ["材料", "材料"],
                    ["craft", "制作"],
                    ["quest", "任务"],
                    ["drop", "掉落"],
                    ["manual", "我的修正"],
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
                {query && filter !== "all" && (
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
                          {x.manual ? (
                            <>
                              <PenLine size={13} />
                              人工修正
                            </>
                          ) : (
                            <>
                              <FileText size={13} />
                              {x.checkedAt ? "来源参考" : "在线来源"}
                            </>
                          )}
                          <ChevronRight size={15} />
                        </span>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <div className="empty-state">
                    <Package size={32} />
                    <h3>
                      {rows.length ? "此分类暂无匹配物品" : "暂未找到匹配物品"}
                    </h3>
                    <p>尝试缩短名称，或使用物品 ID 查询。</p>
                    <Link href="/edit" className="secondary-button">
                      手动补充物品
                    </Link>
                  </div>
                )}
                {query && (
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
                  <span>有缺漏？随时补充修正</span>
                </div>
              </section>
              <div className="bottom-info">
                <span>
                  <ShieldCheck size={18} />
                  <strong>来源可查</strong>每条资料保留出处
                </span>
                <span>
                  <PenLine size={18} />
                  <strong>随时修正</strong>你的核验不会被覆盖
                </span>
                <span>
                  <Clock size={18} />
                  <strong>修改留痕</strong>保留每一次修订
                </span>
              </div>
            </>
          ) : mode === "edit" ? (
            <Editor
              initial={item || blank(id)}
              loading={busy}
              failure={error}
            />
          ) : busy ? (
            <div className="loading tall">
              <RefreshCw size={24} className="spinning" />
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
              <Link className="primary-button" href={"/edit/" + id}>
                补充这件物品
              </Link>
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
                  <Link className="secondary-button" href={"/edit/" + id}>
                    <PenLine size={16} />
                    修正资料
                  </Link>
                  <Link className="quiet-button" href={"/history/" + id}>
                    <Clock size={16} />
                    修改记录
                  </Link>
                </div>
              </div>
              {mode === "history" ? (
                <section className="panel">
                  <div className="section-top">
                    <h2>修改记录</h2>
                    <Link href={"/item/" + id}>返回物品</Link>
                  </div>
                  <p className="subtle">
                    恢复历史版本会生成一次新的修订，已有记录继续保留。
                  </p>
                  {error && <p className="error">{error}</p>}
                  {hist.length ? (
                    hist.map((h, i) => {
                      const before = hist[i + 1]
                        ? JSON.parse(hist[i + 1].payload)
                        : null;
                      const after = JSON.parse(h.payload);
                      const changed = before
                        ? [
                            "name",
                            "description",
                            "attributes",
                            "sections",
                            "sources",
                            "references",
                            "status",
                            "checkedAt",
                          ].filter(
                            (k) =>
                              JSON.stringify(before[k]) !==
                              JSON.stringify(after[k]),
                          )
                        : ["初次保存"];
                      return (
                        <article className="history-entry" key={h.id}>
                          <div className="section-top">
                            <h3>修订 #{h.revision}</h3>
                            <button
                              className="secondary-button"
                              disabled={h.revision === item.revision}
                              onClick={() => restore(h)}
                            >
                              {h.revision === item.revision
                                ? "当前版本"
                                : "恢复此版本"}
                            </button>
                          </div>
                          <p>
                            <LinkedText text={h.note} refs={after.references} />
                          </p>
                          <small>
                            {fmt(h.created_at)} · {h.actor}
                          </small>
                          <p className="subtle">
                            变更字段：{changed.join("、") || "无字段变化"}
                          </p>
                          <details>
                            <summary>查看版本与前后差异</summary>
                            <div className="diff-grid">
                              {before && (
                                <div>
                                  <h4>修改前</h4>
                                  <pre>{JSON.stringify(before, null, 2)}</pre>
                                </div>
                              )}
                              <div>
                                <h4>此版本</h4>
                                <pre>{JSON.stringify(after, null, 2)}</pre>
                              </div>
                            </div>
                          </details>
                        </article>
                      );
                    })
                  ) : (
                    <div className="empty-state">
                      <Clock size={28} />
                      <h3>还没有人工修订</h3>
                      <p>首次修正后，记录会出现在这里。</p>
                    </div>
                  )}
                </section>
              ) : (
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
                        <h2>
                          <CornerDownRight size={20} />
                          获取来源与用途
                        </h2>
                        <span className="count-badge">
                          {item.sections.length}
                        </span>
                      </div>
                      <div className="detail-tabs">
                        {[
                          ["all", "全部"],
                          ["craft", "制作"],
                          ["quest", "任务"],
                          ["drop", "掉落"],
                        ]
                          .filter(
                            ([v]) =>
                              v === "all" ||
                              item.sections.some((s) => s.type === v),
                          )
                          .map(([v, n]) => (
                            <button
                              key={v}
                              onClick={() => setTab(v)}
                              className={tab === v ? "selected" : ""}
                            >
                              {n}
                            </button>
                          ))}
                      </div>
                      {item.sections
                        .filter((s) => tab === "all" || s.type === tab)
                        .map((s, i) => (
                          <article className="source-block" key={i}>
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
                                    : s.type === "quest"
                                      ? "任务及关联环节所需物品"
                                      : "关联物品"}
                                </h4>
                                {s.items.map((r, j) => (
                                  <div key={r.id + "-" + j}>
                                    <ItemLink item={r} />
                                    <span className="amount">
                                      × {r.count || 1}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                            {!!s.products?.length && (
                              <div className="reference-list">
                                <h4>
                                  {s.type === "craft" || s.type === "learn"
                                    ? "制作产出"
                                    : "奖励物品（含可选）"}
                                </h4>
                                {s.products.map((r, j) => (
                                  <div key={r.id + "-" + j}>
                                    <ItemLink item={r} />
                                    <span className="amount">
                                      × {r.count || 1}
                                    </span>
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
                        ))}
                    </section>
                    <section className="panel">
                      <div className="section-top">
                        <h2>
                          <Link2 size={20} />
                          用于制作
                        </h2>
                        {usageNext !== null && (
                          <button
                            className="secondary-button"
                            onClick={loadUsage}
                            disabled={usageBusy}
                          >
                            {usageBusy
                              ? "查询中…"
                              : usage === null
                                ? "查询用途"
                                : "加载更多"}
                          </button>
                        )}
                      </div>
                      {usage === null ? (
                        <p className="subtle">
                          反向查找哪些成品使用这件物品，继续探索它的用途。
                        </p>
                      ) : usage.length ? (
                        <div className="usage-list">
                          {usage.map((r) => (
                            <ItemLink key={r.id} item={r} />
                          ))}
                        </div>
                      ) : (
                        <p className="subtle">来源未提供可展示的制作产出。</p>
                      )}
                      {usageWarning && (
                        <p className="warning">{usageWarning}</p>
                      )}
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
                      {item.manual && (
                        <div className="provenance-row">
                          <span>人工修订</span>
                          <strong>#{item.revision}</strong>
                        </div>
                      )}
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
                    {!!item.references.length && (
                      <section className="panel">
                        <h2>
                          <Link2 size={18} />
                          关联物品
                        </h2>
                        <p className="subtle">继续探索这条获取链</p>
                        <div className="related-items">
                          {item.references
                            .filter((x) => x.id !== id)
                            .map((r) => (
                              <ItemLink key={r.id} item={r} />
                            ))}
                        </div>
                      </section>
                    )}
                    {item.warnings.map((w, i) => (
                      <p className="warning" key={i}>
                        {w}
                      </p>
                    ))}
                    <p className="price-placeholder">拍卖行行情尚未接入</p>
                  </aside>
                </div>
              )}
            </>
          ) : null}
          <footer>
            <span>
              无限物品志 <span className="footer-separator">/</span>{" "}
              每一件物品，都有来处。
            </span>
            <span>非官方个人资料工具 · 游戏内容版权归暴雪娱乐所有</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
function Editor({
  initial,
  loading,
  failure,
}: {
  initial: Item;
  loading: boolean;
  failure: string;
}) {
  const [value, setValue] = useState<Item>(initial),
    [known, setKnown] = useState<Item[]>([]),
    [note, setNote] = useState(""),
    [saving, setSaving] = useState(false),
    [error, setError] = useState(""),
    [confirmed, setConfirmed] = useState(false),
    [refQuery, setRefQuery] = useState(""),
    [refRows, setRefRows] = useState<Ref[]>([]),
    [refBusy, setRefBusy] = useState(false),
    [target, setTarget] = useState("description"),
    [advanced, setAdvanced] = useState(false),
    [json, setJson] = useState("");
  useEffect(() => {
    api("/api/items/search?q=")
      .then((d) => setKnown(d.items))
      .catch(() => {});
  }, []);
  useEffect(() => {
    setValue(initial);
    setJson(JSON.stringify(initial, null, 2));
  }, [initial]);
  const patch = (key: keyof Item, v: any) =>
    setValue((x) => ({ ...x, [key]: v }));
  const allRefs = useMemo(
    () => [
      ...new Map(
        [
          ...linkKnownItems(value, known).references,
          ...value.sections.flatMap((s) => [
            ...(s.items || []),
            ...(s.plans || []),
            ...(s.products || []),
          ]),
        ].map((x) => [x.id, x]),
      ).values(),
    ],
    [value, known],
  );
  async function searchRef(e: React.FormEvent) {
    e.preventDefault();
    setRefBusy(true);
    try {
      const d = await api(
        "/api/items/search?q=" + encodeURIComponent(refQuery),
      );
      setRefRows(d.items.slice(0, 8));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRefBusy(false);
    }
  }
  function insertRef(r: Ref) {
    setValue((x) => {
      const token = "[[" + r.id + "|" + r.name + "]]";
      const refs = [...x.references.filter((v) => v.id !== r.id), r];
      if (target === "description")
        return { ...x, references: refs, description: x.description + token };
      const index = Number(target.replace("section-", ""));
      return {
        ...x,
        references: refs,
        sections: x.sections.map((s, i) =>
          i === index ? { ...s, text: s.text + token } : s,
        ),
      };
    });
    setRefRows([]);
    setRefQuery("");
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!confirmed) {
      setError("请先检查并确认描述中的物品均已关联。");
      return;
    }
    setSaving(true);
    try {
      const result = await api("/api/items/" + value.id, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          item: { ...value, references: allRefs },
          note,
          expected: initial.revision || 0,
        }),
      });
      location.href = "/item/" + result.id;
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  if (loading)
    return (
      <div className="loading tall">
        <RefreshCw className="spinning" />
        正在载入编辑资料…
      </div>
    );
  return (
    <>
      <div className="page-heading">
        <span className="eyebrow">CONTRIBUTE TO THE ATLAS</span>
        <h1>{initial.name ? "修正物品资料" : "补充一件物品"}</h1>
        <p>让信息更准确，让下一个点击有据可查。</p>
      </div>
      {failure && <div className="warning">{failure} 你可以先建立条目。</div>}
      <form className="editor-grid" onSubmit={save}>
        <div>
          <section className="panel">
            <h2>基本信息</h2>
            <div className="form-grid">
              <label>
                物品 ID
                <input
                  required
                  pattern="[0-9]+"
                  readOnly={!!initial.name}
                  value={value.id}
                  onChange={(e) => patch("id", e.target.value)}
                  placeholder="游戏内物品 ID"
                />
              </label>
              <label>
                物品名称
                <input
                  required
                  value={value.name}
                  onChange={(e) => patch("name", e.target.value)}
                />
              </label>
              <label>
                物品分类
                <select
                  value={value.category}
                  onChange={(e) => patch("category", e.target.value)}
                >
                  {[
                    "物品",
                    "装备",
                    "材料",
                    "消耗品",
                    "配方",
                    "容器",
                    "任务物品",
                  ].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              <label>
                品质
                <select
                  value={value.qualityId}
                  onChange={(e) =>
                    setValue((x) => ({
                      ...x,
                      qualityId: Number(e.target.value),
                      quality: ["粗糙", "普通", "优秀", "精良", "史诗", "传说"][
                        Number(e.target.value)
                      ],
                    }))
                  }
                >
                  {["粗糙", "普通", "优秀", "精良", "史诗", "传说"].map(
                    (x, i) => (
                      <option value={i} key={x}>
                        {x}
                      </option>
                    ),
                  )}
                </select>
              </label>
              <label>
                物品等级
                <input
                  type="number"
                  min="0"
                  value={value.level ?? ""}
                  onChange={(e) =>
                    patch(
                      "level",
                      e.target.value ? Number(e.target.value) : null,
                    )
                  }
                />
              </label>
              <label>
                别名（用逗号分隔）
                <input
                  value={value.aliases.join(",")}
                  onChange={(e) =>
                    patch(
                      "aliases",
                      e.target.value
                        .split(/[,，]/)
                        .map((x) => x.trim())
                        .filter(Boolean),
                    )
                  }
                />
              </label>
            </div>
            <label>
              物品描述
              <textarea
                value={value.description}
                onFocus={() => setTarget("description")}
                onChange={(e) => patch("description", e.target.value)}
                placeholder="使用右侧物品选择器插入可点击的物品引用"
              />
            </label>
            <div className="preview-text">
              <small>描述预览</small>
              <LinkedText text={value.description} refs={allRefs} />
            </div>
          </section>
          <section className="panel">
            <div className="section-top">
              <h2>属性</h2>
              <button
                type="button"
                className="quiet-button"
                onClick={() =>
                  patch("attributes", [
                    ...value.attributes,
                    { label: "", value: "" },
                  ])
                }
              >
                <Plus size={15} />
                添加属性
              </button>
            </div>
            {value.attributes.map((a, i) => (
              <div className="editable-row" key={i}>
                <input
                  aria-label={"属性名称 " + (i + 1)}
                  value={a.label}
                  placeholder="属性名称"
                  onChange={(e) =>
                    patch(
                      "attributes",
                      value.attributes.map((x, j) =>
                        j === i ? { ...x, label: e.target.value } : x,
                      ),
                    )
                  }
                />
                <input
                  aria-label={"属性值 " + (i + 1)}
                  value={a.value}
                  placeholder="数值或效果"
                  onChange={(e) =>
                    patch(
                      "attributes",
                      value.attributes.map((x, j) =>
                        j === i ? { ...x, value: e.target.value } : x,
                      ),
                    )
                  }
                />
                <button
                  type="button"
                  className="icon-button"
                  aria-label="删除属性"
                  onClick={() =>
                    patch(
                      "attributes",
                      value.attributes.filter((_, j) => j !== i),
                    )
                  }
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </section>
          <section className="panel">
            <div className="section-top">
              <h2>获取来源与用途</h2>
              <button
                type="button"
                className="quiet-button"
                onClick={() =>
                  patch("sections", [
                    ...value.sections,
                    { type: "unknown", title: "", text: "", items: [] },
                  ])
                }
              >
                <Plus size={15} />
                添加来源
              </button>
            </div>
            {value.sections.map((s, i) => (
              <div className="edit-section" key={i}>
                <div className="section-top">
                  <select
                    aria-label="来源类型"
                    value={s.type}
                    onChange={(e) =>
                      patch(
                        "sections",
                        value.sections.map((x, j) =>
                          j === i ? { ...x, type: e.target.value } : x,
                        ),
                      )
                    }
                  >
                    {Object.entries(names).map(([v, n]) => (
                      <option key={v} value={v}>
                        {n}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="删除来源"
                    onClick={() =>
                      patch(
                        "sections",
                        value.sections.filter((_, j) => j !== i),
                      )
                    }
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
                <label>
                  来源标题
                  <input
                    required
                    value={s.title}
                    onChange={(e) =>
                      patch(
                        "sections",
                        value.sections.map((x, j) =>
                          j === i ? { ...x, title: e.target.value } : x,
                        ),
                      )
                    }
                  />
                </label>
                <label>
                  说明（含任务、怪物、材料数量等）
                  <textarea
                    value={s.text}
                    onFocus={() => setTarget("section-" + i)}
                    onChange={(e) =>
                      patch(
                        "sections",
                        value.sections.map((x, j) =>
                          j === i ? { ...x, text: e.target.value } : x,
                        ),
                      )
                    }
                  />
                </label>
                <div className="preview-text">
                  <small>预览</small>
                  <LinkedText text={s.text} refs={allRefs} />
                </div>
                {["plans", "items", "products"].map((k) => (
                  <div key={k}>
                    <h4>
                      {
                        {
                          plans: "图纸",
                          items: "所需物品",
                          products: "产出 / 奖励",
                        }[k]
                      }
                    </h4>
                    {((s as any)[k] || []).map((r: Ref, j: number) => (
                      <div className="editable-row" key={j}>
                        <span>
                          <ItemLink item={r} />
                        </span>
                        <input
                          type="number"
                          min="1"
                          aria-label="物品数量"
                          value={r.count || 1}
                          onChange={(e) =>
                            patch(
                              "sections",
                              value.sections.map((x, z) =>
                                z === i
                                  ? {
                                      ...x,
                                      [k]: ((x as any)[k] || []).map(
                                        (v: Ref, y: number) =>
                                          y === j
                                            ? {
                                                ...v,
                                                count: Math.max(
                                                  1,
                                                  Number(e.target.value),
                                                ),
                                              }
                                            : v,
                                      ),
                                    }
                                  : x,
                              ),
                            )
                          }
                        />
                        <button
                          type="button"
                          className="icon-button"
                          aria-label="移除物品"
                          onClick={() =>
                            patch(
                              "sections",
                              value.sections.map((x, z) =>
                                z === i
                                  ? {
                                      ...x,
                                      [k]: ((x as any)[k] || []).filter(
                                        (_: Ref, y: number) => y !== j,
                                      ),
                                    }
                                  : x,
                              ),
                            )
                          }
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ))}
                    <select
                      aria-label={"添加" + k}
                      value=""
                      onChange={(e) => {
                        const ref = allRefs.find(
                          (x) => x.id === e.target.value,
                        );
                        if (ref)
                          patch(
                            "sections",
                            value.sections.map((x, j) =>
                              j === i
                                ? {
                                    ...x,
                                    [k]: [
                                      ...((x as any)[k] || []),
                                      { ...ref, count: 1 },
                                    ],
                                  }
                                : x,
                            ),
                          );
                      }}
                    >
                      <option value="">从已关联物品添加…</option>
                      {allRefs.map((r) => (
                        <option value={r.id} key={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
                <label>
                  来源链接
                  <input
                    type="url"
                    value={s.sourceUrl || ""}
                    onChange={(e) =>
                      patch(
                        "sections",
                        value.sections.map((x, j) =>
                          j === i ? { ...x, sourceUrl: e.target.value } : x,
                        ),
                      )
                    }
                  />
                </label>
                <label>
                  核验备注
                  <input
                    value={s.note || ""}
                    onChange={(e) =>
                      patch(
                        "sections",
                        value.sections.map((x, j) =>
                          j === i ? { ...x, note: e.target.value } : x,
                        ),
                      )
                    }
                  />
                </label>
              </div>
            ))}
          </section>
          <section className="panel">
            <div className="section-top">
              <h2>数据出处</h2>
              <button
                type="button"
                className="quiet-button"
                onClick={() =>
                  patch("sources", [
                    ...value.sources,
                    { name: "", url: "", note: "" },
                  ])
                }
              >
                <Plus size={15} />
                添加出处
              </button>
            </div>
            {value.sources.map((s, i) => (
              <div className="edit-section" key={i}>
                <div className="section-top">
                  <label>
                    来源名称
                    <input
                      required
                      value={s.name}
                      onChange={(e) =>
                        patch(
                          "sources",
                          value.sources.map((x, j) =>
                            j === i ? { ...x, name: e.target.value } : x,
                          ),
                        )
                      }
                    />
                  </label>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="删除出处"
                    onClick={() =>
                      patch(
                        "sources",
                        value.sources.filter((_, j) => j !== i),
                      )
                    }
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
                <label>
                  链接
                  <input
                    type="url"
                    value={s.url || ""}
                    onChange={(e) =>
                      patch(
                        "sources",
                        value.sources.map((x, j) =>
                          j === i ? { ...x, url: e.target.value } : x,
                        ),
                      )
                    }
                  />
                </label>
                <label>
                  依据说明
                  <input
                    value={s.note || ""}
                    onChange={(e) =>
                      patch(
                        "sources",
                        value.sources.map((x, j) =>
                          j === i ? { ...x, note: e.target.value } : x,
                        ),
                      )
                    }
                    placeholder="实测、客户端数据或社区参考；不确定性"
                  />
                </label>
              </div>
            ))}
            <div className="form-grid">
              <label>
                核验状态
                <select
                  value={value.status}
                  onChange={(e) => patch("status", e.target.value)}
                >
                  {["待核验", "来源参考", "游戏内已核验", "存在冲突"].map(
                    (x) => (
                      <option key={x}>{x}</option>
                    ),
                  )}
                </select>
              </label>
              <label>
                客户端版本
                <input
                  value={value.version}
                  onChange={(e) => patch("version", e.target.value)}
                />
              </label>
            </div>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={
                  !!value.checkedAt && value.checkedAt !== initial.checkedAt
                }
                onChange={(e) =>
                  patch(
                    "checkedAt",
                    e.target.checked
                      ? new Date().toISOString()
                      : initial.checkedAt,
                  )
                }
              />
              本次已核验内容，更新核验时间
            </label>
          </section>
          <section className="panel">
            <h2>本次修改说明</h2>
            <textarea
              required
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="修改了什么、为什么修改，以及核验依据"
            />
            <label className="checkbox-label">
              <input
                required
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              已检查所有描述中出现的物品，均已建立物品引用。
            </label>
            {error && (
              <div className="error" role="alert">
                {error}
                {error.includes("登录") && (
                  <a
                    href={
                      "/signin-with-chatgpt?return_to=" +
                      encodeURIComponent(location.pathname)
                    }
                    target="_top"
                  >
                    登录后继续
                  </a>
                )}
              </div>
            )}
            <div className="editor-actions">
              <button
                className="primary-button"
                disabled={saving}
                type="submit"
              >
                <Save size={17} />
                {saving ? "正在保存…" : "保存资料与修改记录"}
              </button>
              <Link
                className="quiet-button"
                href={initial.name ? "/item/" + initial.id : "/"}
              >
                取消
              </Link>
            </div>
          </section>
        </div>
        <aside className="editor-aside">
          <section className="panel ref-picker">
            <h2>
              <Link2 size={20} />
              插入物品引用
            </h2>
            <p>先点击要编辑的描述框，再选择物品。名称会变成可跳转的引用。</p>
            <label>
              插入位置
              <select
                value={target}
                onChange={(e) => setTarget(e.target.value)}
              >
                <option value="description">物品描述</option>
                {value.sections.map((s, i) => (
                  <option value={"section-" + i} key={i}>
                    {s.title || "来源 " + (i + 1)}
                  </option>
                ))}
              </select>
            </label>
            <div className="ref-search">
              <input
                value={refQuery}
                onChange={(e) => setRefQuery(e.target.value)}
                placeholder="搜索名称或 ID"
                aria-label="搜索关联物品"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    searchRef(e);
                  }
                }}
              />
              <button
                type="button"
                className="icon-button"
                onClick={searchRef}
                aria-label="搜索引用"
              >
                <Search size={18} />
              </button>
            </div>
            {refBusy && <p>正在查询…</p>}
            {refRows.map((r) => (
              <button
                type="button"
                className="ref-result"
                key={r.id}
                onClick={() => insertRef(r)}
              >
                <span>
                  {r.name}
                  <small>#{r.id}</small>
                </span>
                <Plus size={16} />
              </button>
            ))}
            <details className="manual-ref">
              <summary>找不到？按 ID 建立引用</summary>
              <ManualRef onAdd={insertRef} />
            </details>
            <div className="linked-ref-list">
              <h4>本页已关联 {allRefs.length} 件物品</h4>
              {allRefs.map((r) => (
                <button type="button" key={r.id} onClick={() => insertRef(r)}>
                  {r.name}
                  <Plus size={13} />
                </button>
              ))}
            </div>
          </section>
          <section className="panel">
            <h3>引用格式</h3>
            <p className="subtle">
              也可直接输入 <code>[[物品ID|物品名]]</code>
              。尚无详情的物品会进入可补充的页面。
            </p>
            <p className="subtle">
              同名物品请核对 ID。任务与怪物直接描述即可。
            </p>
          </section>
          <section className="panel">
            <button
              type="button"
              className="quiet-button"
              onClick={() => {
                setAdvanced(!advanced);
                setJson(JSON.stringify(value, null, 2));
              }}
            >
              高级数据编辑
            </button>
            {advanced && (
              <>
                <p className="subtle">
                  适合批量修改材料和属性；应用后仍需保存。
                </p>
                <textarea
                  className="json-editor"
                  value={json}
                  onChange={(e) => setJson(e.target.value)}
                />
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    try {
                      const d = JSON.parse(json);
                      if (d.id !== value.id) throw Error("不能更改物品 ID");
                      validateItem(d);
                      setValue(d);
                      setAdvanced(false);
                    } catch (e) {
                      setError((e as Error).message);
                    }
                  }}
                >
                  应用 JSON
                </button>
              </>
            )}
          </section>
        </aside>
      </form>
    </>
  );
}
function ManualRef({ onAdd }: { onAdd: (r: Ref) => void }) {
  const [id, setId] = useState(""),
    [name, setName] = useState("");
  return (
    <div className="manual-ref-fields">
      <input
        aria-label="关联物品 ID"
        placeholder="物品 ID"
        value={id}
        onChange={(e) => setId(e.target.value)}
      />
      <input
        aria-label="关联物品名称"
        placeholder="准确名称"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <button
        type="button"
        className="secondary-button"
        disabled={!/^\d+$/.test(id) || !name.trim()}
        onClick={() => {
          onAdd({ id, name });
          setId("");
          setName("");
        }}
      >
        建立并插入引用
      </button>
    </div>
  );
}
