import { useEffect, useRef, useState, type DragEvent } from 'react';

// Browsers hide the files until drop. Ignore regular text and link gestures.
export function hasDraggedFiles(data: DataTransfer | null) {
  return !!data && (Array.from(data.types).includes('Files') || !!data.files.length ||
    Array.from(data.items).some(item => item.kind === 'file'));
}

export function droppedAttachments(data: DataTransfer, extensions: string[]): { files: File[] } | { error: string } {
  const items = Array.from(data.items).filter(item => item.kind === 'file');
  // Never walk a directory, or silently upload just the other files in a batch.
  if (items.some(item => item.webkitGetAsEntry?.()?.isDirectory)) {
    return { error: '不能直接上传文件夹。请打开文件夹，选中需要的文件再拖入。' };
  }
  const files = data.files.length ? Array.from(data.files) :
    items.map(item => item.getAsFile()).filter((file): file is File => !!file);
  if (!files.length || items.length > files.length || files.some(file => !file.size)) {
    return { error: '有文件为空或无法读取。请确认拖入的是文件，或点「附件」重新选择。' };
  }
  const unsupported = extensions.length && files.find(file =>
    !extensions.some(ext => file.name.toLowerCase().endsWith('.' + ext.toLowerCase())));
  if (unsupported) return { error: '暂不支持「' + unsupported.name + '」的格式，本次未上传。' };
  return { files };
}

export function useAttachmentDrop(scope: string, disabled: string, extensions: string[],
  upload: (files: File[]) => void, report: (message: string) => void) {
  const [hover, setHover] = useState('');
  const expiry = useRef<number | undefined>(undefined);
  function clear() {
    window.clearTimeout(expiry.current);
    setHover('');
  }
  useEffect(() => {
    // Dropping outside a chat must not navigate away and lose the draft.
    const preventOpen = (event: globalThis.DragEvent) => {
      if (!event.defaultPrevented && hasDraggedFiles(event.dataTransfer)) {
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
      }
      if (event.type === 'drop') clear();
    };
    window.addEventListener('dragover', preventOpen);
    window.addEventListener('drop', preventOpen);
    window.addEventListener('dragend', clear);
    window.addEventListener('blur', clear);
    return () => {
      window.clearTimeout(expiry.current);
      window.removeEventListener('dragover', preventOpen);
      window.removeEventListener('drop', preventOpen);
      window.removeEventListener('dragend', clear);
      window.removeEventListener('blur', clear);
    };
  }, []);

  const reason = hover && hover !== scope ? '对话已切换，请重新拖入。' : disabled;
  function over(event: DragEvent<HTMLElement>) {
    if (!hasDraggedFiles(event.dataTransfer) || !event.currentTarget.contains(event.target as Node)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = reason ? 'none' : 'copy';
    // OS drags can be cancelled without dragleave or dragend. While a file is
    // still over this chat the browser sends dragover every few hundred ms.
    window.clearTimeout(expiry.current);
    expiry.current = window.setTimeout(clear, 1600);
    setHover(previous => previous || scope);
  }
  return {
    hint: hover && (reason || '松开即可添加到当前对话的草稿'),
    handlers: {
      onDragEnter: over,
      onDragOver: over,
      onDragLeave(event: DragEvent<HTMLElement>) {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) clear();
      },
      onDrop(event: DragEvent<HTMLElement>) {
        if (!hasDraggedFiles(event.dataTransfer) || !event.currentTarget.contains(event.target as Node)) return;
        event.preventDefault();
        setHover('');
        if (reason) return report(reason);
        const drop = droppedAttachments(event.dataTransfer, extensions);
        if ('error' in drop) report(drop.error);
        else upload(drop.files);
      }
    }
  };
}
