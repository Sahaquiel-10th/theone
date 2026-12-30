import type {LocalDeviceReadiness} from './localDeviceReadiness';

// New projects don't have a launcher snapshot yet. The browser can suggest
// wording only. The native picker remains the sole source of a folder grant.
export function windowsFolderHint(platform?:LocalDeviceReadiness['platform']) {
  const windows = platform==='windows'||(!platform||platform==='unknown')&&
    typeof navigator!=='undefined'&&/\bWindows\b/i.test(navigator.userAgent);
  return windows?'展开「此电脑」，进入 D 盘、E 盘等可用磁盘，选择或新建一个文件夹。请勿选择整个磁盘。':'';
}
