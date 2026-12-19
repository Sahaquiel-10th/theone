import {bodyFS, bodyVS, threadsFS, threadsVS} from './shaders';

interface Frame {
  width: number; height: number; dpr: number; radius: number;
  x: number; y: number; time: number; expand: number;
  convergence: number; open: number; gaze: number;
  pointerX: number; pointerY: number; presence: number;
}

const layers = [[36, 420], [29, 412], [17, 350], [1, 2100], [1, 370], [1, 90]];
function beads() {
  const data = new Float32Array(8 * layers.reduce((n, [rows, columns]) => n + rows * columns, 0));
  let seed = 901093;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  let i = 0;
  for (const [band, [rows, columns]] of layers.entries()) {
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < columns; x++) {
        data[i++] = (x + random() * .17) / columns;
        data[i++] = (y + random() * .12) / rows;
        data[i++] = band;
        data[i++] = random();
        data[i++] = random() - .5;
        data[i++] = random() - .5;
        data[i++] = random() - .5;
        data[i++] = random();
      }
    }
  }
  return data;
}

/** The wake canvas owns this context. A missing or incomplete context uses the CSS material. */
export function createWakeScene(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('webgl', {
    alpha: true, antialias: false, premultipliedAlpha: true, depth: false, stencil: false, powerPreference: 'low-power',
  });
  if (!context) return null;
  const gl = context;
  const programs: WebGLProgram[] = [];
  const buffers: WebGLBuffer[] = [];

  function dispose() {
    gl.useProgram(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    for (const buffer of buffers) gl.deleteBuffer(buffer);
    for (const program of programs) gl.deleteProgram(program);
    // StrictMode can immediately remount on the same DOM node.
    queueMicrotask(() => {
      if (!canvas.isConnected && !gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
    });
  }
  function link(vertex: string, fragment: string) {
    const program = gl.createProgram();
    if (!program) throw new Error('No WebGL program');
    programs.push(program);
    function attach(target: WebGLProgram, type: number, source: string) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('No WebGL shader');
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(target, shader);
      gl.deleteShader(shader);
    }
    attach(program, gl.VERTEX_SHADER, vertex);
    attach(program, gl.FRAGMENT_SHADER, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('WebGL link failed');
    const [view, orb, wake, hand] = ['view', 'orb', 'wake', 'hand'].map(k => gl.getUniformLocation(program, k));
    return {program, view, orb, wake, hand};
  }
  function buffer(data: Float32Array) {
    const result = gl.createBuffer();
    if (!result) throw new Error('No WebGL buffer');
    buffers.push(result);
    gl.bindBuffer(gl.ARRAY_BUFFER, result);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    return result;
  }
  function bind(p: ReturnType<typeof link>, frame: Frame) {
    gl.useProgram(p.program);
    gl.uniform4f(p.view, frame.width, frame.height, frame.dpr, frame.radius);
    gl.uniform4f(p.orb, frame.x, frame.y, frame.time, frame.expand);
    gl.uniform2f(p.wake, frame.convergence, frame.open);
    gl.uniform4f(p.hand, frame.pointerX, frame.pointerY, frame.presence, frame.gaze);
  }
  try {
    const points = link(threadsVS, threadsFS);
    const liquid = link(bodyVS, bodyFS);
    const data = beads();
    const count = data.length / 8;
    const field = buffer(data);
    const quad = buffer(new Float32Array([-1,-1, -1,1, 1,-1, 1,1]));
    const corner = gl.getAttribLocation(liquid.program, 'corner');
    const id1 = gl.getAttribLocation(points.program, 'sampleA');
    const id2 = gl.getAttribLocation(points.program, 'sampleB');
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    return {
      dispose,
      draw(frame: Frame) {
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        if (frame.convergence < .97 && frame.expand < .1) {
          bind(points, frame);
          gl.bindBuffer(gl.ARRAY_BUFFER, field);
          gl.enableVertexAttribArray(id1);
          gl.enableVertexAttribArray(id2);
          gl.vertexAttribPointer(id1, 4, gl.FLOAT, false, 32, 0);
          gl.vertexAttribPointer(id2, 4, gl.FLOAT, false, 32, 16);
          gl.drawArrays(gl.POINTS, 0, count);
          gl.disableVertexAttribArray(id1);
          gl.disableVertexAttribArray(id2);
        }
        bind(liquid, frame);
        gl.bindBuffer(gl.ARRAY_BUFFER, quad);
        gl.enableVertexAttribArray(corner);
        gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.disableVertexAttribArray(corner);
      },
    };
  } catch {
    dispose();
    return null;
  }
}
