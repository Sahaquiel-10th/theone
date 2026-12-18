export type RuntimeUpdateStatus = {
  configured: boolean;
  supported: boolean;
  current?: { platform: "macos" | "windows"; architecture: string; version: string; updateProtocol: number };
  latestVersion?: string;
  available: boolean;
  connectionState?: 'connected' | 'reconnecting';
  confirmation?: { requestId: string; version: string };
  progress?: { requestId: string; status: "requested" | "downloading" | "verifying" | "installing" | "completed" | "failed"; version: string; message?: string; updatedAt: string; recoveryRequired?: boolean };
};

export function runtimeUpdateConfirmed(result: RuntimeUpdateStatus) {
  return Boolean(result.configured && result.supported && !result.available && result.connectionState === 'connected' && result.current
    && result.confirmation?.requestId && result.confirmation.version === result.current.version);
}

// The status endpoint remains authenticated during a runtime handoff. A failed
// /me check must not erase the installation result or masquerade as a lost Key.
export function runtimeRecoveryMessage(result: RuntimeUpdateStatus): string {
  if (!result.configured || !result.supported || !result.progress || runtimeUpdateConfirmed(result)) return '';
  if (result.progress.status === 'completed' && result.current?.platform === 'macos'
    && (result.available || result.connectionState === 'reconnecting')) {
    return `更新文件已安装（${result.progress.version}）。旧启动器已退出，请重新双击同一枚 U 盘中的 ONE。无需拔插、重装或重启电脑；新版连接后本页会自动恢复。`;
  }
  if (result.connectionState === 'reconnecting' && result.progress.status !== 'failed') {
    return '更新连接尚未恢复。若正在安装，请保持 Key 插入；若安装已结束，请重新打开同一枚 U 盘中的 ONE。不要重复安装，本页会自动检查连接。';
  }
  return '';
}

export function runtimeUpdateView(result: RuntimeUpdateStatus, wasUpdating: boolean, now = Date.now()) {
  if (result.progress?.status === 'completed' && result.connectionState === 'connected' && result.latestVersion
    && result.available && result.latestVersion !== result.progress.version && result.current?.version===result.progress.version)
    return { busy: false, issue: '' };
  if (result.current?.platform === 'macos' && result.progress?.status === 'completed'
    && !runtimeUpdateConfirmed(result) && (result.available || result.connectionState === 'reconnecting')) {
    return { busy: false, issue: '请重新双击同一枚 U 盘中的「ONE for Mac」。连接后本页自动刷新，无需再次安装。' };
  }
  // A Mac install may exit before its completed receipt reaches the server.
  // Explain the fresh-launch handoff without treating missing evidence as success.
  if (result.current?.platform === 'macos' && result.progress && result.progress.status !== 'failed' && !runtimeUpdateConfirmed(result)
    && (result.connectionState === 'reconnecting' || result.progress.recoveryRequired)) {
    return { busy: false, issue: '更新结果尚未确认。若仍在安装，请保持 Key 插入；若安装已结束，请重新双击同一枚 U 盘中的 ONE，无需拔插或重复安装。新版连接后网页会自动确认结果。' };
  }
  if (result.connectionState === 'reconnecting') {
    const age = now - Date.parse(result.progress?.updatedAt || '');
    return { busy: false, issue: Number.isFinite(age) && age <= 90_000
      ? '正在等待新版连接。如果中途拔出了 Key，请插回同一枚；网页会自动确认结果。'
      : '新版仍未连接。如果拔出了 Key，请插回同一枚，再打开盘中的 ONE。请勿重复安装；若仍打不开，需要修复启动器。' };
  }
  if (!result.available) return { busy: false, issue: "" };
  if (!result.progress) return { busy: false, issue: wasUpdating ? "连接已恢复，请检查更新状态" : "" };
  if (result.progress.status === "failed") return { busy: false, issue: "" };
  if (result.progress.status === 'completed' && result.latestVersion && result.latestVersion !== result.progress.version) return { busy: false, issue: "" };
  const age = now - Date.parse(result.progress.updatedAt);
  if (result.progress.recoveryRequired) return { busy: false, issue: Number.isFinite(age)&&age<=90_000
    ? '正在等待新版连接。如果中途拔出了 Key，请插回同一枚；网页会自动确认结果。请勿重复安装。'
    : '新版启动尚未确认。请重新打开同一枚 Key 中的 ONE；如果仍无法打开，需要修复启动器，不用重新灌装。请勿重复安装。' };
  const limit = result.progress.status === "requested" || result.progress.status === "completed" ? 30_000 : 30 * 60_000;
  if (!Number.isFinite(age) || age > limit) {
    return { busy: false, issue: result.progress.status === "completed" ? "安装已完成，但新版尚未连接。请重新双击 U 盘中的 ONE，网页会自动确认，无需再次安装。" : "更新结果尚未确认。请重新双击 U 盘中的 ONE，网页会自动检查；请勿重复安装。" };
  }
  return { busy: true, issue: "" };
}


export type RuntimeWait={ version:string; requestId?:string; previousFailure?:string };
export const runtimeUnconfirmed='还没收到这次更新的确认。请保持 ONE Key 插入，本页会自动核对，不会重复安装。';

/** A lost POST or a missing catalog entry is never an acknowledgement. */
export function reconcileRuntime(result:RuntimeUpdateStatus, waiting?:RuntimeWait){
  const progress=result.progress;
  const receipt=result.confirmation;
  const confirmed=runtimeUpdateConfirmed(result)&&(!waiting||
    (waiting.version===receipt!.version&&(!waiting.requestId||waiting.requestId===receipt!.requestId)
      &&waiting.previousFailure!==receipt!.requestId));
  if(confirmed)return {confirmed:true,busy:false,issue:'',waiting:undefined};
  if(waiting&&(!progress||progress.version!==waiting.version||progress.requestId===waiting.previousFailure
      ||waiting.requestId&&waiting.requestId!==progress.requestId)){
    return {confirmed:false,busy:false,issue:runtimeUnconfirmed,waiting};
  }
  const view=runtimeUpdateView(result,Boolean(waiting));
  const failed=progress?.status==='failed'&&result.connectionState!=='reconnecting';
  const active=progress&&!failed&&(view.busy||view.issue||waiting);
  const pending=active?{version:progress.version,requestId:progress.requestId}:undefined;
  return {confirmed:false,busy:view.busy,issue:view.issue||(pending&&!view.busy?runtimeUnconfirmed:''),waiting:pending};
}

export function runtimeHeadline(status:RuntimeUpdateStatus, busy:boolean, issue:string){
  const step=status.progress?.status;
  if(busy)return '正在更新 ONE';
  if(issue){
    if(step==='completed'&&status.current?.platform==='macos'&&status.current.version!==status.progress?.version)
      return '已安装，等你打开新版';
    return '正在确认更新结果';
  }
  if(step==='failed')return '更新没有完成';
  return 'ONE 可以更新';
}
