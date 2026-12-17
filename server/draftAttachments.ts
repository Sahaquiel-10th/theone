import { industryAttachmentReferenced } from './industryState.js';
import { publicAttachmentSummary } from './conversationAttachments.js';
import type { Attachment, Database } from './types.js';

type Owner = {workspaceId: string; userId: string};
export const ATTACHMENT_TOTAL_BYTES = 5 * 1024 ** 3;

function belongsTo(item: Owner, owner: Owner) {
  return item.workspaceId === owner.workspaceId && item.userId === owner.userId;
}

// Some older conversation records only have embedded attachments. The absence
// of a messageId on a file alone isn't proof that it is safe to dispose of.
function usedFiles(db: Database, owner: Owner) {
  const used = new Set<string>();
  for (const row of db.messages ?? []) {
    if (!belongsTo(row, owner)) continue;
    for (const id of row.attachmentIds ?? []) used.add(id);
  }
  for (const thread of db.conversations ?? []) {
    if (!belongsTo(thread, owner)) continue;
    for (const message of thread.messages ?? []) {
      for (const file of message.attachments ?? []) used.add(file.id);
    }
  }
  return used;
}

function unbound(db: Database, owner: Owner, file: Attachment, used: Set<string>) {
  return !file.conversationId && !file.messageId && !file.sharedConversationIds?.length
    && !file.officeArtifact && !file.welcomeGuide && !file.welcomeShare && !file.visualDocument
    && !used.has(file.id) && !industryAttachmentReferenced(db, owner, file.id);
}

export function draftAttachmentSpace(db: Database, owner: Owner) {
  const mine = db.attachments.filter(file => belongsTo(file, owner));
  const used = usedFiles(db, owner);
  const available = mine.filter(file => unbound(db, owner, file, used));
  const bytes = (files: Attachment[]) => files.reduce((sum, file) => sum + file.size, 0);
  const files = available.filter(file => file.status === 'ready' || file.status === 'failed')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(file => ({...publicAttachmentSummary(file), createdAt:file.createdAt}));
  return {limitBytes: ATTACHMENT_TOTAL_BYTES, usedBytes: bytes(mine), draftBytes: bytes(available),
    processing: available.length - files.length, files};
}

/** Re-check ownership and references inside the same mutation that releases quota. */
export function detachDraftAttachment(db: Database, owner: Owner, id: string, mode: 'draft'|'incomplete'|'legacy') {
  const index = db.attachments.findIndex(file => file.id === id && belongsTo(file, owner));
  const file = db.attachments[index];
  if (!file) throw new Error('附件不存在或已移除，请刷新文件列表');
  if (!unbound(db, owner, file, usedFiles(db, owner))) throw new Error('附件已被使用，请保留原件并刷新文件列表');
  if ((mode === 'draft' && file.status !== 'ready' && file.status !== 'failed')
    || (mode === 'incomplete' && file.status !== 'uploading')) throw new Error('文件状态已变化，请刷新后再查看');
  db.attachments.splice(index, 1);
  return {path: db.attachments.some(other => other.storagePath === file.storagePath) ? null : file.storagePath, bytes:file.size};
}
