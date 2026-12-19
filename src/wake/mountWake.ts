import {wakeMotion} from './wakeMotion';

const waitMs = 5000;
const playMs = 2830;

export function mountWake(root: HTMLElement, onDone: () => void) {
  const controller = new AbortController();
  const {signal} = controller;
  const button = (name: string) => root.querySelector<HTMLButtonElement>('.one-wake-' + name)!;
  const run = button('run'), lens = button('lens'), direct = button('direct');
  const pause = button('pause'), skip = button('skip');
  const count = root.querySelector<HTMLElement>('.one-wake-count')!;
  const line = root.querySelector<HTMLElement>('.one-wake-line')!;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const duration = reduced.matches ? 360 : playMs;
  const visual = wakeMotion(root, reduced.matches, signal);
  let playing = false, paused = false;
  let timer = 0, frame = 0, last = 0;
  let remaining = waitMs, deadline = 0;
  let lineMotion: Animation | undefined;

  function stop() {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    lineMotion?.cancel();
    last = deadline = 0;
  }
  function dispose() {
    stop();
    controller.abort();
  }
  function finish() {
    if (signal.aborted) return;
    dispose();
    onDone();
  }
  function draw(now: number) {
    if (document.hidden || paused || signal.aborted) return;
    if (playing && now >= deadline) { finish(); return; }
    if (playing || !last || now - last >= visual.idleDelay()) {
      const dt = last ? Math.min(125, Math.max(0, now - last)) : 0;
      const progress = playing ? Math.max(0, 1 - (deadline - now) / duration) : 0;
      visual.render(dt, progress);
      last = now;
    }
    if (playing || !reduced.matches) frame = requestAnimationFrame(draw);
  }
  function syncPause() {
    root.toggleAttribute('data-paused', paused);
    const label = playing ? (paused ? '继续' : '暂停') : (paused ? '恢复自动唤醒' : '暂停自动唤醒');
    pause.setAttribute('aria-label', label);
    pause.title = label;
    if (paused && !playing) count.textContent = '已暂停自动唤醒';
  }
  function start() {
    if (playing || signal.aborted) return;
    stop();
    visual.start();
    playing = true;
    paused = false;
    remaining = duration;
    root.dataset.phase = 'playing';
    syncPause();
    root.focus({preventScroll: true});
    resume();
  }
  function countdown() {
    const left = deadline - performance.now();
    if (left < 1) { start(); return; }
    const seconds = Math.ceil(left / 1000);
    count.textContent = seconds + ' 秒后自动唤醒';
    timer = window.setTimeout(countdown, left - (seconds - 1) * 1000 + 1);
  }
  function resume() {
    if (paused || document.hidden || signal.aborted) return;
    deadline = performance.now() + remaining;
    if (playing) {
      // Keep an independent exit if a throttled renderer stops delivering frames.
      timer = window.setTimeout(finish, remaining + 100);
    } else {
      if (!reduced.matches) {
        lineMotion = line.animate?.(
          [{transform: `scaleX(${remaining / waitMs})`}, {transform: 'scaleX(0)'}],
          {duration: remaining, fill: 'forwards'},
        );
      }
      countdown();
      if (playing) return;
    }
    draw(performance.now());
  }
  function suspend() {
    if (deadline) remaining = Math.max(0, deadline - performance.now());
    stop();
    visual.hand.over = false;
  }
  function togglePause() {
    paused = !paused;
    syncPause();
    if (paused) suspend();
    else resume();
  }

  run.addEventListener('click', start, {signal});
  lens.addEventListener('click', start, {signal});
  direct.addEventListener('click', finish, {signal});
  skip.addEventListener('click', finish, {signal});
  pause.addEventListener('click', togglePause, {signal});
  window.addEventListener('keydown', event => {
    if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.target !== document.body && !root.contains(event.target as Node)) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      finish();
    } else if (event.key === 'Tab') {
      const list = playing ? [pause, skip] : [run, direct, pause];
      const first = event.shiftKey ? list[list.length - 1] : list[0];
      const last = event.shiftKey ? list[0] : list[list.length - 1];
      if (event.target === last || !list.includes(event.target as HTMLButtonElement)) {
        event.preventDefault();
        first.focus({preventScroll: true});
      }
    } else if (!(event.target instanceof HTMLButtonElement) && !event.repeat &&
        (event.code === 'Space' || (!playing && event.key === 'Enter'))) {
      event.preventDefault();
      if (playing) togglePause();
      else start();
    }
  }, {capture: true, signal});

  if (!reduced.matches) {
    root.addEventListener('pointermove', e => {
      if (paused) return;
      visual.hand.x = e.clientX;
      visual.hand.y = e.clientY;
      visual.hand.over = true;
    }, {signal, passive: true});
    const leave = () => { visual.hand.over = false; };
    root.addEventListener('pointerleave', leave, {signal});
    root.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') leave(); }, {signal});
    window.addEventListener('blur', leave, {signal});
    run.addEventListener('pointermove', e => {
      const b = run.getBoundingClientRect();
      const x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height;
      run.style.setProperty('--beam', x * 100 + '%');
      run.style.setProperty('--sx', (2 * x - 1) * 2 + 'px');
      run.style.setProperty('--sy', (2 * y - 1) * 1.8 + 'px');
    }, {signal, passive: true});
  }
  reduced.addEventListener('change', finish, {signal});
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) suspend();
    else if (!deadline) resume();
  }, {signal});
  window.addEventListener('resize', () => {
    visual.resize();
    const left = deadline ? deadline - performance.now() : remaining;
    visual.render(0, playing ? Math.max(0, Math.min(1, 1 - left / duration)) : 0);
  }, {signal});

  root.dataset.phase = 'ready';
  syncPause();
  root.focus({preventScroll: true});
  visual.resize();
  resume();
  return dispose;
}
