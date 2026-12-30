import { ApiError, type api } from './oneApi';
import { sameWorkspaceSession } from './keySession';

type Owner = NonNullable<Parameters<typeof sameWorkspaceSession>[0]>;
export type KeyShield = 'checking' | 'missing' | 'offline' | 'updating' | 'upgrade' | null;
type Inputs = {
  owner: Owner;
  request: typeof api;
  display: (shield: KeyShield) => void;
  changed: () => void;
  updating: () => boolean;
  hidden: () => boolean;
  online: () => boolean;
};

// One outstanding request per visible tab. The long poll only reports loss.
// Only a fresh authenticated /me for the exact original session can unlock.
export function trackKey(input: Inputs) {
  let shield: KeyShield = null;
  let inFlight: AbortController | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  let misses = 0;
  const show = (next: KeyShield) => { shield = next; input.display(next); };
  function cancel() {
    clearTimeout(retry);
    inFlight?.abort();
    inFlight = undefined;
  }
  function missing() {
    if (disposed || shield === 'missing' || shield === 'updating' || shield === 'upgrade') return;
    cancel();
    show(input.updating() ? 'updating' : 'missing');
    retry = setTimeout(check, 900);
  }
  function resume() {
    if (disposed) return;
    misses = 0;
    cancel();
    if (!input.online()) { show('offline'); return; }
    if (input.hidden()) { show(shield || 'checking'); return; }
    void check();
  }
  function changeSession() {
    dispose();
    input.changed();
  }
  async function check() {
    if (disposed || inFlight || input.hidden() || !input.online()) return;
    const controller = inFlight = new AbortController();
    const verifying = shield !== null;
    const timeout = setTimeout(() => controller.abort(), verifying ? 12_000 : 33_000);
    const options = { signal: controller.signal, cache: 'no-store' as const };
    let delay = 0;
    try {
      if (verifying) {
        const next = await input.request<{ user: Owner; access?: unknown }>('/api/me', options);
        if (controller !== inFlight) return;
        if (controller.signal.aborted || !next?.user?.id) throw new Error('Missing identity');
        if (!sameWorkspaceSession(input.owner, next.user, next.access)) return changeSession();
        misses = 0;
        show(null);
      } else {
        const result = await input.request<{state: string}>('/api/me/key-presence', options);
        if (controller !== inFlight) return;
        if (result?.state === 'disconnected') { show(input.updating() ? 'updating' : 'missing'); delay = 900; }
        else if (result?.state !== 'renew') throw new Error('Invalid presence signal');
      }
    } catch (error) {
      if (controller !== inFlight) return;
      if (error instanceof ApiError && error.code === 'SESSION_CHANGED') return dispose(); // oneApi announced the switch
      if (error instanceof ApiError && (error.status === 401 || error.status === 403 || error.code === 'ONE_KEY_LOGIN_REQUIRED')) return changeSession();
      if (error instanceof ApiError && error.status === 428) {
        show(error.code === 'ONE_KEY_UPGRADE_REQUIRED' ? 'upgrade' : input.updating() ? 'updating' : 'missing');
      } else show('offline');
      delay = Math.min(8000,(shield === 'offline' ? 3000 : 1500)*2**Math.min(misses++,3));
    } finally {
      clearTimeout(timeout);
      if (controller === inFlight) {
        inFlight = undefined;
        retry = setTimeout(check, delay);
      }
    }
  }
  function dispose() { disposed = true; cancel(); }
  return { resume, missing, dispose };
}
