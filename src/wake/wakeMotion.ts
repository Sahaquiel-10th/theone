import {createWakeScene} from './wakeScene';

const {sin, cos} = Math;
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
function ease(a: number, b: number, x: number) {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

function landingTarget() {
  const target = document.querySelector(
    'main[data-fluid-desktop="true"] .one-fluid-eye-art, main[data-fluid-desktop="false"] .studio-presence .companion-art',
  )?.getBoundingClientRect();
  if (!target?.width || !target.height) return null;
  return {x: target.left + target.width / 2, y: target.top + target.height / 2, size: Math.min(target.width, target.height)};
}

export function wakeMotion(root: HTMLElement, reduced: boolean, signal: AbortSignal) {
  const part = <T extends HTMLElement | SVGElement = HTMLElement>(name: string) =>
    root.querySelector<T>('.one-wake-' + name)!;
  const canvas = part<HTMLCanvasElement>('world');
  const matte = part('matte'), metal = part('metal'), eye = part('friend'), lens = part('lens');
  const aperture = part<SVGPathElement>('aperture'), slit = part<SVGPathElement>('slit');
  const glass = part<SVGGElement>('glass'), pupil = part<SVGGElement>('pupil');
  const shine = part<SVGPathElement>('shine'), warm = part<SVGEllipseElement>('warm');
  const hand = {x: 0, y: 0, amount: 0, over: false};
  const mouse = {x: 0, y: 0};
  let width = 0, height = 0, dpr = 1, base = 0, eyeSize = 0, cx = 0, cy = 0;
  let time = 0, nearby = 0, peek = 0, opening = 0;
  let scene: ReturnType<typeof createWakeScene> = null;
  try {
    if (!reduced) scene = createWakeScene(canvas);
  } catch {
    // Some embedded views reject getContext outright. Keep the CSS material.
  }
  function fallback() {
    scene?.dispose();
    scene = null;
    canvas.hidden = true;
    metal.hidden = false;
  }
  canvas.hidden = !scene;
  metal.hidden = !!scene;
  canvas.addEventListener('webglcontextlost', fallback, {signal});
  signal.addEventListener('abort', () => scene?.dispose(), {once: true});

  function resize() {
    width = Math.max(1, root.clientWidth);
    height = Math.max(1, root.clientHeight);
    cx = width * .5;
    cy = height * (height < 505 ? .455 : .449);
    dpr = Math.min(devicePixelRatio || 1, 2, Math.sqrt(4_220_000 / (width * height)));
    if (scene) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    base = height < 480 ? Math.min(height * .126, width * .122)
      : clamp(Math.min(height * .119, width * .135), 37, 127);
    eyeSize = Math.round(Math.max(128, 1.68 * base));
    eye.style.width = eye.style.height = eyeSize + 'px';
    lens.style.width = lens.style.height = Math.max(100, 2.1 * base) + 'px';
    lens.style.transform = `translate(${cx}px,${cy}px) translate(-50%,-50%)`;
    if (!hand.over) { hand.x = cx; hand.y = cy; }
  }

  // Smooth the gaze separately from the beads so the eye first notices a nearby hand.
  function track(dt: number) {
    time += dt * .001;
    const dx = (hand.x - cx) / base, dy = (hand.y - cy) / base;
    const d = Math.hypot(dx, dy), want = Number(hand.over);
    const a = 1 - Math.exp(-.013 * dt);
    const range = (1 - ease(.68, 2.6, d)) * want, watch = (1 - ease(1.5, 5.9, d)) * want;
    hand.amount += a * (want - hand.amount);
    mouse.x += a * (Math.tanh(dx / 1.4) * watch - mouse.x);
    mouse.y += a * (Math.tanh(dy / 1.62) * watch - mouse.y);
    nearby += a * (range - nearby);
    peek += (1 - Math.exp(-.009 * dt)) * ((.48 + .09 * clamp(d)) * range - peek);
  }

  function drawEye(amount: number, px: number, py: number, settle: number) {
    const fade = ease(.01, .20, amount);
    const left = 12 + 11 * (1 - fade), right = 100 - left;
    const lift = 37 * amount, drop = (37 - 3.5 * nearby * (1 - settle)) * amount;
    const rest = (1 - fade) * 5.8;
    const top = 50 - lift + rest, bottom = 50 + drop + rest;
    const a = 50 - lift * .568 + rest * .48, b = 50 + drop * .568 + rest * .48;
    aperture.setAttribute('d',
      `M${left} 50C${left} ${a} 29 ${top} 50 ${top}C71 ${top} ${right} ${a} ${right} 50` +
      `C${right} ${b} 71 ${bottom} 50 ${bottom}C29 ${bottom} ${left} ${b} ${left} 50Z`,
    );
    slit.style.opacity = String((1 - ease(0, .094, amount)) * .94);
    warm.style.opacity = String((1 - ease(.06, .28, amount)) * .87);
    pupil.setAttribute('transform', `translate(${px} ${py})`);
    glass.style.opacity = shine.style.opacity = String(1 - settle);
  }

  function render(dt: number, p: number) {
    if (!reduced) track(dt);
    // Query only during landing, when the actual workspace layout and eye are available.
    const flow = .635;
    const target = p >= flow && !reduced ? landingTarget() : null;
    const strip = clamp((p - flow) / (1 - flow));
    const spread = reduced ? 0 : .3 * strip + .7 * ease(0, 1, strip);
    const land = target ? ease(flow, .946, p) : 0;
    const unsettled = 1 - ease(.12, .7, spread);
    const rise = reduced ? 0 : ease(.151, .325, p);
    const press = reduced ? 0 : ease(0, .104, p) * (1 - ease(.105, .22, p));
    const inhale = rise * (1 - ease(.355, .615, p));
    const breathe = reduced ? 0 : sin(time * 1.64 + .49) * .016;
    const radius = base * (1 + breathe - .081 * press + .109 * inhale + .04 * rise);
    const x = cx + (sin(time * .99) * 1.5 + mouse.x * radius * .055) * unsettled;
    const y = cy + (reduced ? 0 : cos(time * 1.53) * 2.5 + mouse.y * radius * .042 - radius * inhale * .037) * unsettled;

    const sight = p === 0 ? peek : opening * (1 - rise);
    const blink = 1 - ease(.472, .504, p) + ease(.516, .593, p);
    const open = reduced ? 1 : clamp((sight + rise * (1 + .025 * inhale)) * blink, 0, 1.025);
    const sweep = reduced ? 0 : (ease(.26, .37, p) - ease(.388, .486, p)) * .76
      - (ease(.573, .645, p) - ease(.66, .796, p)) * .57;
    const interested = (sight * .79 + rise * (1 - ease(.48, .87, spread))) * unsettled;
    const px = mouse.x * 7 * interested + sweep * 6.2 * (1 - hand.amount * .71);
    const py = mouse.y * 3.8 * interested + 1.3 * inhale;
    const lean = reduced ? 0 : (-.78 + sin(time * .86) * 1.1 + 5.3 * inhale + mouse.x * 3.5 * interested - 2 * press) * (1 - spread);

    if (scene) {
      try {
        scene.draw({
          width, height, dpr, radius, x: mix(x, cx, spread), y: mix(y, height * .5, spread),
          time, expand: spread, convergence: ease(.018, .733, p), open, gaze: mouse.x,
          pointerX: hand.x, pointerY: hand.y, presence: hand.amount,
        });
      } catch {
        fallback();
      }
    }
    const fade = reduced ? ease(0, 1, p) : ease(.50, scene ? .706 : 1, spread);
    if (!scene) {
      const diameter = 2 * radius + Math.hypot(width, height) * spread;
      metal.style.width = metal.style.height = diameter + 'px';
      metal.style.left = (x - diameter * .5) + 'px';
      metal.style.top = (y - diameter * .5) + 'px';
      metal.style.opacity = String(1 - (reduced ? fade : ease(.03, .77, spread)));
    }
    matte.style.opacity = String(1 - fade);

    const size = radius * (1.025 + .041 * rise + .10 * nearby * (1 - rise));
    let eyeX = x, eyeY = y, scale = size / eyeSize, shift = 0;
    if (target) {
      const arc = sin(land * Math.PI);
      eyeX = mix(x, target.x, land);
      eyeY = mix(y, target.y, land) - Math.min(height * .077, 52) * arc * clamp(Math.abs(target.x - x) / width * 2) * .65;
      scale = mix(size, target.size, land) / eyeSize;
      shift = arc * clamp((target.x - x) / 230, -1, 1) * 5;
    }
    drawEye(open, px + shift, py, land);
    eye.style.opacity = String(target ? 1 : 1 - fade);
    eye.style.transform = `translate3d(${eyeX}px,${eyeY}px,0) rotate(${lean}deg) scale(${scale}) translate(-50%,-50%)`;
  }

  return {
    resize, render, hand,
    start() { opening = peek; },
    idleDelay: () => nearby > .04 || hand.over ? 15 : 30,
  };
}
