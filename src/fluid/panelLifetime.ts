export type FluidPanelKind = 'activity' | 'local';

export const FLUID_PANEL_IDLE_MS = 180_000;
/** Let the last note finish its return flight before reclaiming reading space. */
export const FLUID_TASK_RETURN_MS = 1_200;
/** A short result stays readable before the lower notch returns to rest. */
export const FLUID_WORK_RETURN_MS = 3_500;

export interface FluidPanelSnapshot {
  activityOpen: boolean;
  localOpen: boolean;
}

export interface FluidPanelInputs {
  enabled: boolean;
  compact?: boolean;
  hasActivity?: boolean;
  /** Other conversations in progress or awaiting input. Unread results are not live. */
  activityLive?: boolean;
  activitySignal: string;
  localSignal: string;
  /** Independent of launcher updates and connection notices. */
  localWorkRound?: string;
  localWorkReveal?: boolean;
  /** True for a settled round only, never during an unknown or pending receipt. */
  localWorkFinished?: boolean;
  activityProtected: boolean;
  localProtected: boolean;
  activityReported?: boolean;
  quietActivity?: boolean;
  quietLocal?: boolean;
}

interface PanelState {
  open: boolean;
  signal: string;
  protected: boolean;
  editing: boolean;
  timer: unknown;
  generation: number;
}

export interface PanelLifetimeOptions {
  idleMs?: number;
  schedule?: (callback: () => void, delay: number) => unknown;
  cancel?: (handle: unknown) => void;
  onChange?: (snapshot: FluidPanelSnapshot) => void;
  /** Signal is supplied only for automatic reveals; explicit opens omit it. */
  onAttention?: (kind: FluidPanelKind, signal?: string) => void;
  onAutoCollapse?: (kind: FluidPanelKind) => void;
}

/** Visibility only. Closing a panel never changes or cancels its underlying task. */
export function createPanelLifetime(options: PanelLifetimeOptions = {}) {
  const schedule = options.schedule ?? ((callback, delay) => setTimeout(callback, delay));
  const cancel = options.cancel ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  const idleMs = options.idleMs ?? FLUID_PANEL_IDLE_MS;
  const createState = (): PanelState => ({
    open: false, signal: '', protected: false, editing: false, timer: null, generation: 0,
  });
  const panels: Record<FluidPanelKind, PanelState> = {
    activity: createState(), local: createState(),
  };
  let enabled = false;
  let compact = false;
  let hasActivity = true;
  let activityLive = false;
  let localRound = '';
  let localFinished = false;
  // A manual open or interaction hands the reading deadline back to the user.
  let autoWorkRound = '';
  const seenRounds = new Set<string>();
  function rememberRound() {
    if (!localRound) return;
    seenRounds.add(localRound);
    if (seenRounds.size > 128) seenRounds.delete(seenRounds.values().next().value!);
  }
  let disposed = false;
  let lastSnapshot: FluidPanelSnapshot = { activityOpen: false, localOpen: false };

  const snapshot = (): FluidPanelSnapshot => ({
    activityOpen: panels.activity.open,
    localOpen: panels.local.open,
  });

  function notify() {
    const next = snapshot();
    if (next.activityOpen === lastSnapshot.activityOpen && next.localOpen === lastSnapshot.localOpen) return;
    lastSnapshot = next;
    options.onChange?.(next);
  }

  function clearTimer(panel: PanelState) {
    panel.generation += 1;
    if (panel.timer !== null) cancel(panel.timer);
    panel.timer = null;
  }

  function arm(kind: FluidPanelKind, delay = idleMs) {
    const panel = panels[kind];
    clearTimer(panel);
    if (disposed || !enabled || !panel.open || panel.protected || panel.editing) return;
    const generation = panel.generation;
    panel.timer = schedule(() => {
      if (disposed || !enabled || generation !== panel.generation || !panel.open || panel.protected || panel.editing) return;
      panel.timer = null;
      // Move focus before its current control disappears. Reentrant activity can
      // renew the timer, in which case this old deadline must not hide the panel.
      options.onAutoCollapse?.(kind);
      if (disposed || !enabled || generation !== panel.generation || !panel.open || panel.protected || panel.editing) return;
      clearTimer(panel);
      panel.open = false;
      notify();
    }, delay);
  }

  function collapse(kind: FluidPanelKind) {
    const panel = panels[kind];
    if (!panel.open) return;
    options.onAutoCollapse?.(kind);
    clearTimer(panel);
    panel.open = false;
    panel.editing = false;
  }

  function reveal(kind: FluidPanelKind, signal?: string) {
    if (disposed || !enabled) return;
    if (compact) {
      if (kind === 'activity' && !hasActivity) return;
      const other = kind === 'activity' ? 'local' : 'activity';
      // New progress should not replace the panel someone is already reading.
      if (signal && panels[other].open) return;
      collapse(other);
    }
    if (kind === 'local') autoWorkRound = '';
    panels[kind].open = true;
    arm(kind);
    notify();
    options.onAttention?.(kind, signal);
  }

  function setInputs(inputs: FluidPanelInputs) {
    if (disposed) return;
    if (!inputs.enabled) {
      enabled = false;
      activityLive = false;
      localFinished = false;
      autoWorkRound = '';
      for (const kind of ['activity', 'local'] as const) {
        const panel = panels[kind];
        clearTimer(panel);
        panel.open = false;
        panel.signal = '';
        panel.editing = false;
        panel.protected = inputs[`${kind}Protected`];
      }
      notify();
      return;
    }

    const wasPopulated = enabled && hasActivity;
    const wasLive = activityLive;
    const wasFinished = localFinished;
    enabled = true;
    compact = Boolean(inputs.compact);
    hasActivity = inputs.hasActivity !== false;
    activityLive = Boolean(hasActivity && inputs.activityLive);
    localRound = inputs.localWorkRound || '';
    localFinished = Boolean(inputs.localWorkFinished);
    // Consume even on a narrow screen. Widening the window, re-entering a
    // conversation or receiving a delayed snapshot must not replay a start.
    const firstStart = Boolean(localRound && inputs.localWorkReveal && !seenRounds.has(localRound));
    if (firstStart) rememberRound();
    if (compact) {
      if (!hasActivity) collapse('activity');
      else if (panels.activity.open && panels.local.open)
        collapse(panels.local.editing || inputs.localProtected ? 'activity' : 'local');
      notify();
    }
    for (const kind of ['activity', 'local'] as const) {
      const panel = panels[kind];
      const protection = inputs[`${kind}Protected`];
      const protectionChanged = protection !== panel.protected;
      panel.protected = protection;
      const signal = inputs[`${kind}Signal`];
      const signalChanged = signal !== panel.signal;
      panel.signal = signal;
      // Remember a quiet update without reopening a panel over the user's
      // conversation, including after the user leaves an editor.
      const quiet = kind === 'activity' ? inputs.quietActivity :
        inputs.quietLocal || (compact && inputs.localWorkFinished !== undefined);
      if (kind === 'activity' && inputs.activityLive !== undefined) {
        // A work list may change on every poll. Only the first live entry
        // deserves an automatic reveal. A local start in the same frame wins.
        const localOpening = firstStart || (inputs.localSignal && inputs.localSignal !== panels.local.signal);
        if (activityLive && !wasLive && !panel.open && !compact && !quiet &&
            !panels.local.open && !inputs.localProtected && !localOpening)
          reveal(kind, signal || 'activity:live');
        else if ((wasLive && !activityLive) || (wasPopulated && !hasActivity))
          arm(kind, FLUID_TASK_RETURN_MS);
        else if (protectionChanged || activityLive !== wasLive) arm(kind);
        continue;
      }
      if (signalChanged && signal !== '' && !quiet) reveal(kind, signal);
      else if (kind === 'activity' && signalChanged && !signal && inputs.activityReported)
        arm(kind, FLUID_TASK_RETURN_MS);
      else if (kind === 'local' && firstStart && !compact && !quiet && !localFinished && (!panel.open || autoWorkRound)) {
        reveal(kind, 'work:' + localRound);
        autoWorkRound = localRound;
      } else if (kind === 'local' && autoWorkRound && (wasFinished !== localFinished || protectionChanged)) {
        // A fresh round or an unresolved result cancels the previous deadline.
        const returned = localFinished && localRound === autoWorkRound && !signal;
        arm(kind, returned ? FLUID_WORK_RETURN_MS : idleMs);
      } else if (protectionChanged) arm(kind);
    }
  }

  function toggle(kind: FluidPanelKind) {
    if (disposed || !enabled) return;
    const panel = panels[kind];
    if (!panel.open) {
      reveal(kind);
      return;
    }
    if (kind === 'local') rememberRound();
    clearTimer(panel);
    panel.editing = false;
    panel.open = false;
    notify();
  }

  function interact(kind: FluidPanelKind) {
    if (disposed || !enabled || !panels[kind].open) return;
    if (kind === 'local') autoWorkRound = '';
    arm(kind);
  }

  function protectEditing(kind: FluidPanelKind, editing: boolean) {
    if (disposed || panels[kind].editing === editing) return;
    if (kind === 'local' && editing) autoWorkRound = '';
    panels[kind].editing = editing;
    arm(kind);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const panel of Object.values(panels)) clearTimer(panel);
  }

  return { snapshot, setInputs, toggle, open: reveal, interact, protectEditing, dispose };
}
