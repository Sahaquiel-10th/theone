import type {WorkspaceStartupMode} from './workspaceStartupState';

// A wake-up belongs to a successful launcher exchange. Never infer it from
// a cookie, profile age, browser focus, or the mere presence of a Key.
export function launcherEntry(redeemed:boolean, path:string, navigation?:string) {
  return redeemed && path==='/' && navigation!=='reload' && navigation!=='back_forward';
}

export function interruptWake(state:{
  startup: WorkspaceStartupMode; issue:boolean; recovery:boolean; otherDestination:boolean;
}){
  return state.issue || state.recovery || state.otherDestination ||
    state.startup==='retry' || state.startup==='legacy';
}
