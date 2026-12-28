import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, ChevronRight, Search, X } from "lucide-react";
export function Pagination({ page, total, size = 10, onChange }: { page: number; total: number; size?: number; onChange: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size));
  useEffect(() => { if (page > pages) onChange(pages); }, [page, pages, onChange]);
  if(pages===1)return null;
  return <div className="settings-pagination"><button type="button" disabled={page <= 1} onClick={() => onChange(page - 1)}>上一页</button><span>{Math.min(page, pages)} / {pages} · {total} 项</span><button type="button" disabled={page >= pages} onClick={() => onChange(page + 1)}>下一页</button></div>;
}
export function SettingsDialog({ title, children, onClose, className='', headerActions, eyebrow, open=true, closeLabel, closeDisabled=false }: { title: string; children: ReactNode; onClose: () => void; className?:string; headerActions?:ReactNode; eyebrow?:string; open?:boolean; closeLabel?:string; closeDisabled?:boolean }) {
  const ref = useRef<HTMLDialogElement>(null), titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || !open) return;
    const opener = document.activeElement;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-dialog-focus],input[type="search"]')?.focus();
    return () => { dialog.close(); if (opener instanceof HTMLElement && opener.isConnected) opener.focus(); };
  }, [open]);
  const closeButton = <button type="button" disabled={closeDisabled} aria-label="关闭" title={closeLabel ? `${closeLabel}（Esc）` : undefined} className={`settings-icon-button${closeLabel ? ' settings-close-button' : ''}`} onClick={onClose}><X size={20} />{closeLabel ? <><span>{closeLabel}</span><kbd aria-hidden="true">Esc</kbd></> : null}</button>;
  return <dialog ref={ref} className={`one-settings-dialog ${className}`} aria-labelledby={titleId} onCancel={e => { e.preventDefault(); e.stopPropagation(); onClose(); }} onClick={e => { if (e.target === e.currentTarget) { const r = e.currentTarget.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose(); } }}>
    <header>{eyebrow?<div className="settings-dialog-heading"><p className="settings-dialog-eyebrow">{eyebrow}</p><h2 id={titleId}>{title}</h2></div>:<h2 id={titleId}>{title}</h2>}{headerActions?<div className="settings-dialog-header-actions">{headerActions}{closeButton}</div>:closeButton}</header><div className="settings-dialog-body">{children}</div>
  </dialog>;
}
export function SearchPicker({ label, value, options, onChange, compact = false }: { compact?: boolean; label: string; value: string; options: { value: string; label: string; hint?: string; matches?: (query: string) => boolean }[]; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false), [query, setQuery] = useState(""), [page, setPage] = useState(1);
  const selected = options.find(o => o.value === value);
  const simple = compact && options.length <= 8;
  const filtered = simple ? options : options.filter(o => o.matches ? o.matches(query) : `${o.label} ${o.hint || ""}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const pages = Math.max(1, Math.ceil(filtered.length / 8)), current = Math.min(page, pages);
  return <div className="settings-picker"><button type="button" className="settings-picker-trigger" aria-label={`${label}：${selected?.label || "请选择"}`} onClick={() => { setQuery(""); setPage(1); setOpen(true); }}><span>{selected?.label || `选择${label}`}</span><ChevronRight size={16} /></button>
    {open ? <SettingsDialog title={`选择${label}`} onClose={() => setOpen(false)}>
      {!simple && <div className="settings-search"><Search size={17} /><input autoFocus type="search" aria-label={`搜索${label}`} placeholder={`搜索${label}`} value={query} onChange={e => { setQuery(e.target.value); setPage(1); }} /></div>}
      <div className="settings-choice-list">{filtered.slice((current - 1) * 8, current * 8).map(o => <button type="button" key={o.value} data-dialog-focus={simple && o.value === value || undefined} aria-pressed={o.value === value} onClick={() => { onChange(o.value); setOpen(false); }}><span><strong>{o.label}</strong>{o.hint ? <small>{o.hint}</small> : null}</span>{o.value === value ? <Check size={18} /> : null}</button>)}{!filtered.length ? <p className="settings-empty">没有匹配结果，换个关键词试试</p> : null}</div>
      {!simple && <div className="settings-pagination"><button type="button" disabled={current <= 1} onClick={() => setPage(current - 1)}>上一页</button><span>{current} / {pages} · {filtered.length} 项</span><button type="button" disabled={current >= pages} onClick={() => setPage(current + 1)}>下一页</button></div>}
    </SettingsDialog> : null}
  </div>;
}
