import type { Database } from './types.js';
import { activeMember, companyWorkspace, featureEntitled, featureRelease } from './enterprisePolicy.js';

export const DAY = 86400000;
export const reportingDay = (at: number) => Math.floor((at + 8 * 3600000) / DAY);
export type ProductActivity = {
  workspaceId: string;
  since: number;
  lastSeen: number;
  recent: string[];
  days: {
    workspaceId: string;
    day: number;
    visits: number;
    skills: { workspaceId: string; id: string; opens: number; selections: number }[];
  }[];
};
export type ActivityScope = {workspaceId: string; userId: string};
type Input = {eventId:string; kind:'visit'|'open'|'select'; featureId?: string};

export function validActivity(input: unknown): input is Input {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const item = input as Partial<Input>;
  return Object.keys(item).every(k=>['eventId','kind','featureId'].includes(k))
    && typeof item.eventId === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(item.eventId)
    && (item.kind==='visit' ? item.featureId===undefined : (item.kind==='open'||item.kind==='select')
      && typeof item.featureId==='string' && item.featureId.length>0 && item.featureId.length<=128);
}

export function storeActivity(db:Database, scope:ActivityScope, input:Input, now=Date.now()) {
  const user=db.users.find(u=>u.id===scope.userId && u.enabled && u.defaultWorkspaceId===scope.workspaceId);
  const {workspaceId}=scope;
  if (!user || !activeMember(db,scope) || companyWorkspace(db,workspaceId)
    || !db.workspaces.some(w=>w.id===workspaceId && w.status==='active')) return false;
  if (user.role==='admin'||user.analyticsExcluded) return true;
  if (input.featureId) {
    const f=db.settings.officialFeatures?.find(row=>row.id===input.featureId);
    if (!f || f.workspaceId || f.status!=='approved' || !featureEntitled(db,scope,f)
      || !f.history.some(h=>h.version===featureRelease(db,scope,f)?.version)) return false;
  }
  if(user.productActivity && user.productActivity.workspaceId!==workspaceId) return false;
  const data:ProductActivity=user.productActivity??={workspaceId,since:now,lastSeen:0,recent:[],days:[]};
  if (data.recent.includes(input.eventId)) return true;
  data.recent=[...data.recent.slice(-63),input.eventId];
  const day=reportingDay(now);
  data.days=data.days.filter(d=>d.day>=day-30);
  let row=data.days.find(d=>d.workspaceId===workspaceId && d.day===day);
  if (!row) { row={workspaceId,day,visits:0,skills:[]}; data.days.push(row); }
  // Use server time and one session boundary for all tabs. No browsing history or user-supplied timestamps.
  if (!data.lastSeen || now-data.lastSeen>=30*60000) row.visits++;
  data.lastSeen=now;
  if (input.featureId) {
    let skill=row.skills.find(s=>s.workspaceId===workspaceId && s.id===input.featureId);
    if (!skill && row.skills.length<100) {
      skill={workspaceId,id:input.featureId,opens:0,selections:0}; row.skills.push(skill);
    }
    if (skill) {
      if(input.kind==='open')skill.opens++;
      if(input.kind==='select')skill.selections++;
    }
  }
  return true;
}
