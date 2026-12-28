import { createHash } from 'node:crypto';
import { CoordinatorLocalError } from './coordinatorLocalPolicy.js';
import { activeMember } from './enterprisePolicy.js';
import { validInstallationId } from './oneKeyInstallation.js';
import { FeatureConfigError } from './officialFeatures.js';
import type { Database, ExecutionTask } from './types.js';

type Scope = Pick<ExecutionTask, 'workspaceId' | 'userId' | 'deviceId' | 'installationId' | 'projectId'>;
export const projectFolderCapability = 'project_folder_v1';
function mismatch(): never { throw new CoordinatorLocalError('local_binding_changed',409); }

export class ProjectFolderError extends FeatureConfigError {
  constructor(message: string, readonly code = 'PROJECT_FOLDER_UNCONFIRMED') {
    super(message, 409);
  }
}

const invalidText = /[\x00-\x1f\x7f-\x9f\u2028\u2029\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u;

/** The browser may suggest only a display name. Neither a path nor a project
 * identifier can be supplied to the native picker. */
export function folderProjectName(body: unknown): string | undefined {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => key !== 'name'))
    throw new FeatureConfigError('请只填写项目名称，在电脑上选择文件夹。');
  if (!Object.hasOwn(body, 'name')) return;
  const name = (body as {name: unknown}).name;
  if (typeof name !== 'string' || invalidText.test(name) || /[\\/]/.test(name) ||
      Array.from(name.trim()).length > 48 || /^\.{1,2}$/.test(name.trim()))
    throw new FeatureConfigError('项目名称最多 48 个字，请不要填写路径。');
  return name.trim() || undefined;
}

/** Handle native paths even when the server runs on a different OS. Never
 * include the path or its parents in a stored project or a validation error. */
export function selectedFolderName(target: unknown, platform: 'macos' | 'windows'): string {
  const invalid = () => new ProjectFolderError('未确认有效的项目文件夹，请在电脑上选择一个具体文件夹。');
  if (typeof target !== 'string' || !target || target.length > 4096 || invalidText.test(target)) throw invalid();
  let parts: string[];
  if (platform === 'macos') {
    if (!target.startsWith('/')) throw invalid();
    parts = target.slice(1).split('/');
  } else {
    const unc = target.startsWith('\\\\');
    if (!unc && !/^[A-Za-z]:\\/.test(target)) throw invalid();
    parts = target.slice(unc ? 2 : 3).split('\\');
    if ((unc && parts.length < 3) || parts.some(p => /[<>:"/|?*]/.test(p))) throw invalid();
  }
  if (parts.some(p => !p.trim() || /^\.{1,2}$/.test(p.trim()))) throw invalid();
  return Array.from(parts.at(-1)!.trim()).slice(0, 48).join('').trim();
}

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
