import type {WorkspaceStartupMode} from './workspaceStartupState';

// A wake-up belongs to a successful launcher exchange. Never infer it from
// a cookie, profile age, browser focus, or the mere presence of a Key.
export function launcherEntry(redeemed:boolean, path:string, navigation?:string) {
  return redeemed && path==='/' && navigation!=='reload' && navigation!=='back_forward';
}

export function interruptWake(state:{
  startup: WorkspaceStartupMode; issue:boolean; otherDestination:boolean;
  update:{busy:boolean;issue:string;waiting?:{version:string};installError?:string};
}){
  // A connected launcher may keep returning an old confirmation for 24 hours.
  // An unread success notice can wait until the workspace is visible.
  const {busy,issue,waiting,installError}=state.update;
  return state.issue || Boolean(busy||issue||waiting||installError) || state.otherDestination ||
    state.startup==='retry' || state.startup==='legacy';
}
