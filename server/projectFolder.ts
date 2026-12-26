import { createHash } from 'node:crypto';
import { CoordinatorLocalError } from './coordinatorLocalPolicy.js';
import { activeMember } from './enterprisePolicy.js';
import { validInstallationId } from './oneKeyInstallation.js';
import type { Database, ExecutionTask } from './types.js';

type Scope = Pick<ExecutionTask, 'workspaceId' | 'userId' | 'deviceId' | 'installationId' | 'projectId'>;
export const projectFolderCapability = 'project_folder_v1';
function mismatch(): never { throw new CoordinatorLocalError('local_binding_changed',409); }

// A supplied expectation only narrows the independently authorized server binding.
export function checkExpectedProject(folderId:string|undefined,expected:unknown) {
  if(expected!==undefined&&expected!==(folderId??null))mismatch();
}

// An opaque local preferences key, never a path or a grant. Only the launcher's
// native folder picker can create the grant. Do not share even across two
// installations with the same Key or between memberships of one account.
export function projectStorageKey(scope: Scope) {
  if (scope.projectId === undefined) return;
  if (!validInstallationId(scope.installationId) || !scope.workspaceId || !scope.userId || !scope.deviceId ||
      typeof scope.projectId !== 'string' || !/^[a-zA-Z0-9_-]{1,96}$/.test(scope.projectId)) mismatch();
  return createHash('sha256').update(JSON.stringify([scope.workspaceId,scope.userId,scope.deviceId,scope.installationId,scope.projectId])).digest('hex');
}

export function projectFolderKey(db:Database, scope:Scope) {
  const key = projectStorageKey(scope);
  if (key && (!activeMember(db,scope) || !db.users.some(u=>u.id===scope.userId && u.enabled) ||
      !db.workspaces.some(w=>w.id===scope.workspaceId && w.status==='active') ||
      !db.oneKeyDevices.some(d=>d.id===scope.deviceId && d.status==='active' && d.workspaceId===scope.workspaceId && d.userId===scope.userId) ||
      !db.conversationFolders.some(f => f.id === scope.projectId && f.workspaceId === scope.workspaceId && f.userId === scope.userId))) mismatch();
  return key;
}

// A task never follows a conversation to a new authorization implicitly.
export function executionProjectKey(db: Database, task: Scope & {conversationId:string}) {
  const key = projectFolderKey(db,task);
  const conversation = db.conversations?.find(c => c.id === task.conversationId && c.workspaceId === task.workspaceId && c.userId === task.userId);
  if (conversation?.folderId !== task.projectId) mismatch();
  return key;
}

// Older conversations could already have a folderId before tasks stored one.
// Such a task may be previewed or resumed only against a project grant for
// the exact original path. The read-only projection never creates a grant or
// changes the task. A continuation commits it only after both paths match.
export function originalProjectTask(db: Database, task: ExecutionTask) {
  const legacy = task.projectId === undefined && task.targetName && db.conversations?.find(c =>
    c.id === task.conversationId && c.workspaceId === task.workspaceId && c.userId === task.userId)?.folderId;
  const original = legacy ? {...task,projectId:legacy} : task;
  executionProjectKey(db,original);
  return original;
}
