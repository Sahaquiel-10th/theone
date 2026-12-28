import type { Conversation } from './types.js';

export function projectTeaser(value: string, length = 36) {
  return Array.from(value.trim().replace(/\s+/g, ' ')).slice(0, length).join('');
}

/** Called before appending the first accepted user message in a project chat. */
export function nameNewProjectChat(chat: Conversation, text: string) {
  if (!chat.projectChat || chat.projectSubmissionTitle !== undefined || chat.title !== '新对话' || chat.messages.some(m => m.role === 'user')) return;
  const title = projectTeaser(text);
  if (!title || title === chat.title) return;
  chat.title = title;
  // The original placeholder is part of direct()'s immutable submission
  // fingerprint. A lost first response must not turn a retry into a conflict.
  chat.projectAutoTitle = true;
}
