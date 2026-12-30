"use client";
import { useState, useEffect, useMemo, useRef, useId, createContext, useContext } from "react";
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

type Section = Item["sections"][number];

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

// 模块开关只在本机记忆，不需要登录。首次渲染用默认值，避免服务端与客户端不一致。
const MODULE_DEFAULTS: Record<string, boolean> = {
  attributes: true,
  acquisition: true,
  purposes: true,
  provenance: false,
  sources: false,
};
const MODULE_KEY = "atlas-modules";
function loadModules(): Record<string, boolean> {
  const out = { ...MODULE_DEFAULTS };
  try {
    const raw = JSON.parse(localStorage.getItem(MODULE_KEY) || "{}");
    for (const key of Object.keys(MODULE_DEFAULTS))
      if (typeof raw?.[key] === "boolean") out[key] = raw[key];
  } catch {}
  return out;
}

// 稳定来源标识：优先用来源自带的 sourceKey，否则用「类型|标题|来源链接」。
// 同名条目按数据顺序加序号，不使用筛选后的数组下标。
function sectionKeys(sections: Section[]) {
  const seen = new Map<string, number>();
  const map = new Map<Section, string>();
  for (const s of sections) {
    const base = s.sourceKey || [s.type, s.title, s.sourceUrl || ""].join("|");
    const n = seen.get(base) || 0;
    seen.set(base, n + 1);
    map.set(s, n ? base + "#" + n : base);
  }
  return map;
}

const PROFESSIONS = "采矿|草药学|钓鱼|剥皮|锻造|裁缝|制皮|炼金术|工程学|附魔|烹饪|急救|毒药|理解";
const NO_VALUE = /来源未提供|未提供可靠|待补充|待核验|未知/;
// 只读取明确写出的字段；值为「来源未提供」等占位时视为没有该字段，不推测。
function fieldValue(text: string, labels: string[]) {
  for (const label of labels) {
    const m = new RegExp("(?:^|[\\n；;])\\s*" + label + "[：:]\\s*([^\\n；;]+)").exec(text);
    const v = m?.[1]?.trim().replace(/[。.]$/, "");
    if (v && !NO_VALUE.test(v)) return v;
  }
  return "";
}
function statusTags(note: string) {
  if (/临时数据/.test(note)) return ["临时资料"];
  const tags: string[] = [];
  if (/玩家反馈|用户确认|玩家提供/.test(note)) tags.push("玩家反馈");
  if (/待核验|待核实|未确认|待实测|未独立核验/.test(note)) tags.push("待核实");
  if (/探索赛季|SoD/.test(note)) tags.push("探索赛季参考");
  if (/混合来源|混合数据库/.test(note)) tags.push("混合参考");
  if (/玩家拾取记录|玩家录制|玩家记录/.test(note)) tags.push("玩家记录");
  if (/QuestieDB|经典旧世/.test(note)) tags.push("经典参考");
  if (/临时/.test(note)) tags.unshift("临时资料");
  if (/未做(?:国服)?游戏内实测/.test(note)) tags.push("未实测");
  return tags;
}
function summarize(s: Section, item: Item) {
  const text = s.text || "";
  const zone = fieldValue(text, ["所在区域", "参考区域", "区域", "具体区域", "参考采集地图", "采集地图"]);
  const place = fieldValue(text, ["位置", "位置参考"]);
  const craftAt = fieldValue(text, ["制作地点"]);
  const where = place && zone ? zone + " · " + place : place || zone || craftAt;
  let skill = "";
  const m = new RegExp("(?:需要|学习方式：|职业熟练度：)(" + PROFESSIONS + ")\\s*(\\d{1,3})").exec(text);
  if (m) skill = m[1] + " " + m[2];
  else {
    const skin = /剥皮熟练度参考\s*(\d{1,3})\s*[–-]\s*(\d{1,3})/.exec(text);
    if (skin) skill = "剥皮 " + skin[1] + "–" + skin[2];
  }
  const count =
    (s.items?.length || 0) +
    (s.products || []).filter((p) => p.id !== item.id).length +
    (s.plans?.length || 0);
  return { where, skill, count, tags: statusTags(s.note || "") };
}
const LONG_NOTE = 36;

function SourceIcon({ type }: { type: string }) {
  return (
    <span className={"source-icon " + type}>
      {type === "craft" ? (
        <Hammer size={14} />
      ) : type === "quest" ? (
        <ScrollText size={14} />
      ) : type === "drop" ? (
        <Swords size={14} />
      ) : (
        <Package size={14} />
      )}
    </span>
  );
}

// 单条来源：标题整行可操作；链接点击只导航，不切换折叠。
function SourceEntry({
  section: s,
  item,
  open,
  onToggle,
}: {
  section: Section;
  item: Item;
  open: boolean;
  onToggle: () => void;
}) {
  const panelId = useId().replace(/:/g, "");
  const products = (s.products || []).filter((product) => product.id !== item.id);
  const sum = useMemo(() => summarize(s, item), [s, item]);
  const onHeadClick = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest("a, button")) return;
    onToggle();
  };
  return (
    <article className={"source-entry" + (open ? " open" : "")}>
      <div className="source-head" onClick={onHeadClick}>
        <button
          type="button"
          className="collapse-toggle"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          aria-label={(open ? "收起 " : "展开 ") + s.title}
          onClick={onToggle}
        >
          <ChevronRight size={15} className="collapse-arrow" />
        </button>
        <SourceIcon type={s.type} />
        {!s.title.includes(names[s.type] || "") && !s.title.includes("任务拾取") && (
          <span className="source-type">{names[s.type]}</span>
        )}
        <h3 className="source-title">
          <LinkedText text={s.title} refs={item.references} />
        </h3>
        {sum.skill && <span className="source-meta">{sum.skill}</span>}
        {sum.where && <span className="source-meta source-where"><LinkedText text={sum.where} refs={item.references} /></span>}
        {sum.count > 0 && <span className="source-count">{sum.count} 项</span>}
        {sum.tags.map((tag) => (
          <span className="source-tag" key={tag}>
            {tag}
          </span>
        ))}
      </div>
      {open && (
        <div className="source-body" id={panelId}>
          {s.text && (
            <p>
              <LinkedText text={s.text} refs={item.references} />
            </p>
          )}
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
          {s.note &&
            (s.note.length > LONG_NOTE ? (
              <details className="data-note">
                <summary>数据说明</summary>
                <div className="source-note">
                  <LinkedText text={s.note} refs={item.references} />
                </div>
              </details>
            ) : (
              <div className="source-note">
                <LinkedText text={s.note} refs={item.references} />
              </div>
            ))}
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
        </div>
      )}
    </article>
  );
}

// 可折叠模块：标题整行可操作，保留箭头、条目数与明确的展开状态。
function Module({
  title,
  icon,
  count,
  open,
  onToggle,
  className,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  count?: number;
  open: boolean;
  onToggle: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  const panelId = useId().replace(/:/g, "");
  const onHeadClick = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest("a, button")) return;
    onToggle();
  };
  return (
    <section className={"panel module" + (className ? " " + className : "") + (open ? " open" : "")}>
      <div className="module-head" onClick={onHeadClick}>
        <button
          type="button"
          className="collapse-toggle"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          aria-label={(open ? "收起" : "展开") + title}
          onClick={onToggle}
        >
          <ChevronRight size={16} className="collapse-arrow" />
        </button>
        <h2>
          {icon}
          {title}
        </h2>
        {count !== undefined && <span className="count-badge">{count}</span>}
      </div>
      {open && (
        <div className="module-body" id={panelId}>
          {children}
        </div>
      )}
    </section>
  );
}

function SetTip({ item }: { item: Item }) {
  const set = item.itemSet;
  if (!set) return null;
  // Crafted variants can use a different ID from the set's default piece.
  const variant = !set.pieces.some(p => p.id === item.id) &&
    set.pieces.filter(p => p.name === item.name).length === 1;
  const pieces = set.pieces.map(p => variant && p.name === item.name ? item : p);
  const refs = [...item.references, ...pieces];
  return <div className="tip-set">
    <div className="tip-set-title">{set.name} <span title="仅预览，未读取角色穿戴">(0/{set.total})</span></div>
    <div className="tip-set-pieces">
      {pieces.map(piece => <div key={piece.id}><ItemLink item={piece} /></div>)}
    </div>
    {set.bonuses.map(({ count, text }, i) => (
      <div key={i}>({count}) 套装：<LinkedText text={text} refs={refs} /></div>
    ))}
  </div>;
}

function TipItem({ item, preview = false }: { item: Item; preview?: boolean }) {
  const attrs = item.attributes;
  const slot = attrs.find(a => /^(装备部位|部位)$/.test(a.label));
  const kind = attrs.find(a => a.label === "物品类型");
  const learn = item.sections.find(s => s.type === "learn");
  const skill = learn?.text.match(/^需要([^；\n\d]+?)\s*(\d+)/);
  const products = item.sections.filter(s => s.type === "learn").flatMap(s => s.products || []);
  const taught = /^教你学会制作([^。！!，,；;\[\]\n]+)[。！!]?$/.exec(item.description);
  const refs = taught && products.length === 1 && !item.references.some(r => r.name === taught[1])
    ? [...item.references, { id: products[0].id, name: taught[1] }] : item.references;
  const linked = (text: string) => <LinkedText text={text} refs={refs} />;
  const basic = [], effects = [], requirements = [], level = [], price = [];
  for (const a of attrs) {
    const {label, value} = a;
    if (a === slot || a === kind || /绑定|唯一|依据/.test(label)) continue;
    if (label === "属性原文") basic.push(value);
    else if (/^(装备|使用|击中时可能|使用效果|装备效果)$/.test(label)) {
      const prefix = label.replace(/效果$/, "");
      effects.push(/^(装备|使用|击中时可能)[：:]/.test(value) ? value : prefix + "：" + value);
    }
    else if (/^(物品等级|装等)$/.test(label)) level.push("物品等级 " + value);
    else if (/需要|所需|限制|要求|学习／制作|使用／安装/.test(label)) requirements.push(label + " " + value);
    else if (/^(卖店价格|售价)$/.test(label)) price.push(value);
    else if (label === "护甲" && /^\d+$/.test(value)) basic.unshift(value + "点护甲");
    else if (/^(力量|敏捷|智力|耐力|精神|额外护甲)$|抗性$/.test(label)) basic.push(value + " " + label);
    else if (label === "武器伤害") basic.unshift(value.replace(" · 速度", " 点伤害　速度").replace(" · 每秒伤害 ", "\n（每秒伤害 ") + (value.includes(" · 每秒伤害 ") ? "）" : ""));
    else basic.push(label + " " + value);
  }
  if (skill && !requirements.some(t => t.includes(skill[1]))) requirements.push("需要" + skill[1] + " (" + skill[2] + ")");
  const teaches = learn && /^教你|^使你学会/.test(item.description);
  if (teaches && !effects.some(t => t.includes(item.description))) effects.push("使用：" + item.description);
  const lines = (rows: string[], cls?: string) => rows.map((text,i) => <div key={i} className={cls}>{linked(text)}</div>);
  return <div className="tip-item">
    <div className="tip-pair">
      <span className={"quality q" + item.qualityId}>{preview ? <ItemLink item={item} /> : item.name}</span>
      <span className="tip-id">ID: {item.id}</span>
    </div>
    {lines(attrs.filter(a => /绑定|唯一/.test(a.label)).map(a => a.value))}
    {slot ? <div className="tip-pair"><span>{linked(slot.value)}</span><span>{linked(kind?.value || "")}</span></div>
      : kind && !learn && <div>{linked(kind.value)}</div>}
    {lines(basic)}
    {lines(requirements)}
    {!learn && lines(level)}
    {lines(effects, "tip-effect")}
    <SetTip item={item} />
    {item.description && !teaches && <div className="tip-desc">{linked(item.description)}</div>}
    {price.map((v,i) => <div key={i}>{/^\d+[金银铜]/.test(v) ? <>售价：{v.split(/(\d+[金银铜])/).map((part,j) =>
      /^\d+[金银铜]$/.test(part) ? <span className="tip-money" key={j}>{part.slice(0,-1)}<span className="tip-coin" data-unit={part.slice(-1)}>{part.slice(-1)}</span></span> : part)}</> : linked(v)}</div>)}
  </div>;
}

function AttributeTip({ item }: { item: Item }) {
  const products = item.sections.filter(s => s.type === "learn").flatMap(s => s.products || []);
  const id = products.length === 1 && products[0].id !== item.id ? products[0].id : undefined;
  const [product, setProduct] = useState<Item | null>(null);
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    requestApi("/api/items/" + id, { signal: controller.signal })
      .then(data => { if (data.id === id && Array.isArray(data.attributes)) setProduct(data); })
      .catch(() => { /* 主物品仍可查询，成品链接保留在用途区。 */ });
    return () => controller.abort();
  }, [id]);
  const preview = id && product?.id === id ? product : null;
  return <>
    <div className="tip">
      <TipItem item={item} />
      {preview && <TipItem item={preview} preview />}
    </div>
    {[item, ...(preview ? [preview] : [])].map(entry =>
      entry.attributes.filter(a => /依据/.test(a.label) || (entry === item && products.length && /^(物品等级|装等|物品类型)$/.test(a.label)))
        .map((a,i) => <span className="tip-foot" key={entry.id + "-" + i}>
          {entry === preview && "成品"}{a.label}：<LinkedText text={a.value} refs={entry.references} />
        </span>))}
  </>;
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
            <MessageSquarePlus size={18} />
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
    [suggest, setSuggest] = useState<{ open: boolean; preset: SuggestPreset }>({ open: false, preset: {} }),
    [modules, setModules] = useState<Record<string, boolean>>(MODULE_DEFAULTS),
    // 条目展开状态按物品 ID 保存：切换物品即重置，模块偏好继续生效。
    [entryState, setEntryState] = useState<{ id: string; map: Record<string, boolean> }>({ id: "", map: {} });
  const input = useRef<HTMLInputElement>(null);
  const openSuggest = (preset: SuggestPreset = {}) => setSuggest({ open: true, preset });
  useEffect(() => {
    setModules(loadModules());
  }, []);
  const toggleModule = (key: string) =>
    setModules((current) => {
      const next = { ...current, [key]: !current[key] };
      try {
        localStorage.setItem(MODULE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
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
  const keys = useMemo(() => sectionKeys(item?.sections || []), [item]);
  const acquisitionSections = useMemo(
    () => (item?.sections || []).filter((section) => !["learn", "usage", "contains"].includes(section.type)),
    [item],
  );
  const purposeSections = useMemo(
    () => (item?.sections || []).filter((section) => ["learn", "usage", "contains"].includes(section.type)),
    [item],
  );
  const shownSources = useMemo(
    () => acquisitionSections.filter((section) => tab === "all" || section.type === tab),
    [acquisitionSections, tab],
  );
  const entryMap = entryState.id === item?.id ? entryState.map : {};
  // 多来源时首条展开，其余收起；只有一条则展开。用户手动切换过的条目按稳定标识记住。
  const isEntryOpen = (s: Section, index: number, list: Section[]) => {
    const key = keys.get(s) || s.title;
    return key in entryMap ? entryMap[key] : list.length === 1 || index === 0;
  };
  const setEntries = (list: Section[], value: boolean) => {
    if (!item) return;
    const next = { ...entryMap };
    for (const s of list) next[keys.get(s) || s.title] = value;
    setEntryState({ id: item.id, map: next });
  };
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
                    <Search size={21} />
                    <input
                      ref={input}
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                      placeholder="输入名称、关键词或物品 ID"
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
                    <span /> ITEM #{item.id}
                    <span className="edition">{item.region}</span>
                  </div>
                  <h1 className={"quality q" + item.qualityId}>{item.name}</h1>
                </div>
                <div className="detail-actions">
                  <span className="status-chip">{item.status}</span>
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
                  <Module
                    title="物品属性"
                    icon={<Layers size={17} />}
                    count={item.attributes.length + (item.itemSet?.bonuses.length ?? 0)}
                    open={!!modules.attributes}
                    onToggle={() => toggleModule("attributes")}
                    className="attributes-panel"
                  >
                    {item.attributes.length || item.description || item.itemSet ? (
                      <AttributeTip item={item} />
                    ) : (
                      <p className="subtle">属性资料待补充。</p>
                    )}
                  </Module>
                  <Module
                    title="获取来源"
                    icon={<CornerDownRight size={17} />}
                    count={acquisitionSections.length}
                    open={!!modules.acquisition}
                    onToggle={() => toggleModule("acquisition")}
                    className="acquisition"
                  >
                    {acquisitionSections.length > 0 ? (
                      <>
                        <div className="detail-tabs">
                          {[["all", "全部"], ["gather", "采集 / 钓鱼"], ["craft", "制作"], ["quest", "任务"], ["drop", "掉落"], ["open", "开启容器"], ["world", "探索 / 物件"], ["vendor", "购买 / 兑换"]]
                            .filter(([value]) => value === "all" || acquisitionSections.some((section) => section.type === value))
                            .map(([value, label]) => <button key={value} onClick={() => setTab(value)} className={tab === value ? "selected" : ""}>{label}</button>)}
                        </div>
                        {shownSources.length > 1 && (
                          <div className="entry-toolbar">
                            <span className="toolbar-count">当前显示 {shownSources.length} 条</span>
                            <button type="button" className="toolbar-button" onClick={() => setEntries(shownSources, true)}>全部展开</button>
                            <button type="button" className="toolbar-button" onClick={() => setEntries(shownSources, false)}>全部收起</button>
                          </div>
                        )}
                        {shownSources.map((section, index) => (
                          <SourceEntry
                            key={keys.get(section) || section.title}
                            section={section}
                            item={item}
                            open={isEntryOpen(section, index, shownSources)}
                            onToggle={() => setEntries([section], !isEntryOpen(section, index, shownSources))}
                          />
                        ))}
                      </>
                    ) : (
                      <p className="subtle">获取来源待补充。</p>
                    )}
                  </Module>
                  <Module
                    title="用途"
                    icon={<Link2 size={17} />}
                    count={purposeSections.length || undefined}
                    open={!!modules.purposes}
                    onToggle={() => toggleModule("purposes")}
                    className="purposes"
                  >
                    {purposeSections.length > 1 && (
                      <div className="entry-toolbar">
                        <span className="toolbar-count">共 {purposeSections.length} 条</span>
                        <button type="button" className="toolbar-button" onClick={() => setEntries(purposeSections, true)}>全部展开</button>
                        <button type="button" className="toolbar-button" onClick={() => setEntries(purposeSections, false)}>全部收起</button>
                      </div>
                    )}
                    {purposeSections.map((section, index) => (
                      <SourceEntry
                        key={keys.get(section) || section.title}
                        section={section}
                        item={item}
                        open={isEntryOpen(section, index, purposeSections)}
                        onToggle={() => setEntries([section], !isEntryOpen(section, index, purposeSections))}
                      />
                    ))}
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
                  </Module>
                </div>
                <aside className="detail-aside">
                  <Module
                    title="资料依据"
                    icon={<ShieldCheck size={17} />}
                    open={!!modules.provenance}
                    onToggle={() => toggleModule("provenance")}
                    className="provenance"
                  >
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
                  </Module>
                  <Module
                    title="来源链接"
                    icon={<ExternalLink size={17} />}
                    count={item.sources.length}
                    open={!!modules.sources}
                    onToggle={() => toggleModule("sources")}
                  >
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
                  </Module>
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
