import { useId, useState } from "react";
import {
  ArrowUpRight, Bot, Building2, ChartColumn, ChevronDown, ChevronRight, CircleDollarSign,
  Eye, FileText, Gauge, Menu, ReceiptText, Search, Settings2, Sparkles, Ticket, Usb, Users, Wallet
} from "lucide-react";

const directory = [
  { group: "", pages: [
    { id: "overview", label: "总览", Icon: Gauge, keywords: "统计 经营 健康 备份 系统" }
  ] },
  { group: "账号与设备", pages: [
    { id: "users", label: "账号", Icon: Users, keywords: "用户 登录名 昵称 ONE号 开通 个人电力 赠送额度 用量 流水 赠送记录" },
    { id: "keys", label: "ONE Key", Icon: Usb, keywords: "设备与制盘 供应商制盘码 批次 灌装 挂失 扫码 激活 U盘" },
    { id: "companies", label: "企业", Icon: Building2, keywords: "公司 权限 成员 对公" }
  ] },
  { group: "模型与功能", pages: [
    { id: "models", label: "模型", Icon: Bot, keywords: "接入 通道 默认模型 连接测试 API" },
    { id: "ai-tasks", label: "能力配置", Icon: Settings2, keywords: "分工 调度 交付" },
    { id: "official-features", label: "官方功能", Icon: Sparkles, keywords: "智能体 技能 Skills 上架 内置" }
  ] },
  { group: "电力与收费", pages: [
    { id: "membership", label: "会员与启动器", Icon: Ticket, keywords: "套餐 订单 交付 首购 购买" },
    { id: "accounts", label: "充值与赠送", Icon: Wallet, keywords: "汇率 账户额度 电力 核对 入账 批量 赠送记录" },
    { id: "billing", label: "模型与定价", Icon: CircleDollarSign, keywords: "价格 成本 倍率 售价" },
    { id: "sales", label: "销售与月结", Icon: ReceiptText, keywords: "分成 佣金 结算" }
  ] },
  { group: "记录与排查", pages: [
    { id: "usage", label: "用户用量", Icon: ChartColumn, keywords: "调用 电力消耗 预占 待核对 明细" },
    { id: "contexts", label: "上下文记录", Icon: Eye, keywords: "工具步骤 本人" },
    { id: "logs", label: "操作日志", Icon: FileText, keywords: "审计 事件 请求" }
  ] }
] as const;

export type AdminRoute = typeof directory[number]["pages"][number]["id"];
type Navigate = (route: AdminRoute) => void;

export function adminSections(query: string) {
  const terms = query.normalize("NFKC").toLowerCase().trim().split(/\s+/u);
  return directory.map(({ group, pages }) => ({
    group, pages: pages.filter(({ label, keywords }) => {
      const text = [label, keywords, group].join(" ").toLowerCase().replaceAll(" ", "");
      return terms.every(term => text.includes(term));
    })
  })).filter(({ pages }) => pages.length);
}

export function AdminDirectory({ current, onSelect }: { current: AdminRoute; onSelect: Navigate }) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const sections = adminSections(query);
  const route = directory.flatMap(section => [...section.pages]).find(page => page.id === current)!;
  function select(page: AdminRoute) {
    setOpen(false);
    setQuery("");
    setCollapsed(groups => groups.filter(group => !directory.some(section =>
      section.group === group && section.pages.some(item => item.id === page))));
    onSelect(page);
  }
  return <nav className="admin-directory" aria-label="管理栏目">
    <button className="admin-directory-toggle" type="button" aria-controls={id} aria-expanded={open} onClick={() => setOpen(!open)}>
      <Menu size={16}/><span>管理栏目</span><ChevronRight size={14}/><strong>{route.label}</strong><ChevronDown size={14}/>
    </button>
    <div id={id} className="admin-directory-items" data-expanded={open}>
      <label className="admin-directory-search"><Search size={15}/>
        <input type="search" placeholder="查找栏目" aria-label="查找管理栏目" value={query} onChange={e => setQuery(e.target.value)}
          onKeyDown={e => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter" && sections.length === 1 && sections[0].pages.length === 1) {
              e.preventDefault();
              select(sections[0].pages[0].id);
            }
            if (e.key === "Escape" && (query || open)) {
              e.preventDefault();
              if (query) setQuery(""); else setOpen(false);
            }
          }} />
      </label>
      {sections.map(({ group, pages }) => {
        const folded = !query.trim() && collapsed.includes(group);
        return <div className="admin-directory-group" key={group}>
          {group && (query.trim() ? <span>{group}</span> :
            <button type="button" className="admin-group-title" aria-expanded={!folded} onClick={() =>
              setCollapsed(previous => folded ? previous.filter(key => key !== group) : [...previous, group])}>
              {group}<ChevronDown size={13}/>
            </button>)}
          {!folded && pages.map(({ id: page, label, Icon }) =>
            <button type="button" className="admin-destination" key={page} aria-current={page === current ? "page" : undefined}
              onClick={() => select(page)}>
              <Icon size={16} aria-hidden="true"/>{label}{page === "keys" && <small>制盘</small>}
            </button>)}
        </div>;
      })}
      {!sections.length && <p role="status">没找到相关栏目。试试“制盘码”或“会员”。</p>}
    </div>
  </nav>;
}

export function AdminShortcuts({ onSelect, pending, reviews }: { onSelect: Navigate; pending?: number; reviews?: number }) {
  return <nav className="admin-shortcuts" aria-label="常用操作">
    <button type="button" onClick={() => onSelect("users")}><Users size={17}/>查账号与赠送<ArrowUpRight size={14}/></button>
    <button type="button" onClick={() => onSelect("keys")}><Usb size={17}/>设备与制盘<ArrowUpRight size={14}/></button>
    <button type="button" onClick={() => onSelect("accounts")}><Wallet size={17}/>待入账充值 <strong>{pending ?? "—"}</strong></button>
    <button type="button" onClick={() => onSelect("usage")}><ChartColumn size={17}/>待核对用量 <strong>{reviews ?? "—"}</strong></button>
  </nav>;
}
