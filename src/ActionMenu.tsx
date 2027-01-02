import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MoreHorizontal } from 'lucide-react';

/** A normal disclosure: keyboard accessible, closes on Escape or an outside click. */
export function ActionMenu({ children, label = '更多操作', closeOnAction=false }: { children: ReactNode; label?: string; closeOnAction?: boolean }) {
  const root = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (event.target instanceof Node && !root.current?.contains(event.target) && root.current) root.current.open = false; };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  return <details ref={root} className="one-action-more" onToggle={event => setOpen(event.currentTarget.open)} onKeyDown={event => {
    if (event.key === 'Escape') { event.currentTarget.open = false; event.currentTarget.querySelector('summary')?.focus(); }
  }}>
    <summary aria-label={label}><MoreHorizontal size={16} aria-hidden="true"/>更多</summary>
    <div className="one-action-menu" onClick={event=>{
      if(closeOnAction&&root.current&&event.target instanceof Element&&event.target.closest('button:not(:disabled),a[href]'))root.current.open=false;
    }}>{children}</div>
  </details>;
}
