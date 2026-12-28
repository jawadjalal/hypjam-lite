// Draws one frame with the graphics card: the footage, moved and graded, and one shot turning into the next.
export interface Grade {
  exposure?: number;
  temp?: number;
  tint?: number;
  contrast?: number;
  saturation?: number;
  shadows?: number;
  highlights?: number;
  lift?: number | number[];
  gamma?: number | number[];
  gain?: number | number[];
}
export interface Place {
  x: number;
  y: number;
  scale: number;
  rotate: number;
  opacity: number;
}

const VERTEX = `#version 300 es
in vec2 p; out vec2 at; void main() { at = p; gl_Position = vec4(p, 0., 1.); }`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 at; out vec4 ink;
uniform sampler2D film; uniform vec2 canvas, size; uniform vec3 move; uniform vec2 turn;
uniform vec3 lift, gam, gain; uniform float exposure, temp, tint, contrast, saturation, shadows, highlights, opacity;
void main() {
  vec2 q = at * canvas * .5 - vec2(move.x, -move.y) * canvas;
  q = mat2(turn.x, turn.y, -turn.y, turn.x) * q / move.z;
  float fit = max(canvas.x / size.x, canvas.y / size.y);
  vec2 uv = q / (size * fit); uv = vec2(uv.x + .5, .5 - uv.y);
  if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) { ink = vec4(0.); return; }
  vec3 c = texture(film, uv).rgb;
  vec3 l = pow(c, vec3(2.2)) * exp2(exposure);
  l *= vec3(1. + temp * .0032, 1. - tint * .0022, 1. - temp * .0036);
  l = .18 * pow(max(l, 0.) / .18, vec3(contrast));
  c = pow(l, vec3(1. / 2.2));
  float y = dot(c, vec3(.2126, .7152, .0722));
  c += (1. - smoothstep(0., .55, y)) * shadows * .0022 * (.25 + y) ;
  c += smoothstep(.45, 1., y) * highlights * .0022;
  c = c * gain + lift * (1. - c);
  c = pow(max(c, 0.), 1. / max(gam, vec3(.05)));
  y = dot(c, vec3(.2126, .7152, .0722));
  c = mix(vec3(y), c, saturation);
  ink = vec4(clamp(c, 0., 1.), opacity);
}`;
/** A transition from the pack: its shader draws one picture turning into the next. `swap` is how far along it is at the cut itself. */
export interface Move {
  id: string;
  name: string;
  use: string;
  ms: number;
  swap: number;
  params: Record<string, { type: string; default: unknown; min?: number; max?: number }>;
  glsl: string;
  sounds: { sound: string; offset_ms: number; gain_db?: number }[];
}
const BETWEEN = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
in vec2 at; out vec4 o_color; uniform sampler2D tFrom, tTo; uniform float progress, ratio;
vec4 getFromColor(vec2 p) { return vec4(textureLod(tFrom, p, 0.).rgb, 1.); }
vec4 getToColor(vec2 p) { return vec4(textureLod(tTo, p, 0.).rgb, 1.); }
`;
/** A setting as the shader language writes it. */
const literal = (type: string, v: unknown): string => {
  const f = (n: unknown) => {
    const s = String(Number(n) || 0);
    return /[.e]/.test(s) ? s : `${s}.`;
  };
  return type === "float"
    ? f(v)
    : type === "int"
      ? String(Math.round(Number(v)))
      : type === "bool"
        ? String(!!v)
        : `${type}(${(v as unknown[]).map(f).join(", ")})`;
};
const NAMES = [
  "film",
  "canvas",
  "size",
  "move",
  "turn",
  "lift",
  "gam",
  "gain",
  "exposure",
  "temp",
  "tint",
  "contrast",
  "saturation",
  "shadows",
  "highlights",
  "opacity",
] as const;
const three = (v: number | number[] | undefined, rest: number): [number, number, number] =>
  Array.isArray(v) ? [v[0] ?? rest, v[1] ?? rest, v[2] ?? rest] : [v ?? rest, v ?? rest, v ?? rest];

/** What `draw` takes. */
export type Drawn = Parameters<Picture["draw"]>;
export class Picture {
  private main!: WebGLProgram;
  private film!: WebGLTexture;
  private moves = new Map<string, WebGLProgram>();
  private sides?: { texture: WebGLTexture; frame: WebGLFramebuffer }[];
  private paged = "";
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private at = {} as Record<(typeof NAMES)[number], WebGLUniformLocation | null>;
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl2", { preserveDrawingBuffer: true, alpha: false });
    if (!gl) throw new Error("This computer can't draw the preview: WebGL 2 is off.");
    this.gl = gl;
    const program = (this.main = this.program(FRAGMENT));
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    for (const n of NAMES) this.at[n] = gl.getUniformLocation(program, n);
    this.film = this.texture();
  }
  private program(fragment: string): WebGLProgram {
    const { gl } = this,
      program = gl.createProgram();
    for (const [kind, text] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const s = gl.createShader(kind)!;
      gl.shaderSource(s, text);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
      gl.attachShader(program, s);
    }
    gl.bindAttribLocation(program, 0, "p");
    gl.linkProgram(program);
    return program;
  }
  private texture(): WebGLTexture {
    const { gl } = this,
      t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ] as const)
      gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }
  /** Two pictures to draw into, for a transition to read. */
  private pages(): { texture: WebGLTexture; frame: WebGLFramebuffer }[] {
    const { gl } = this,
      { width: w, height: h } = this.canvas;
    this.sides ??= [0, 1].map(() => ({ texture: this.texture(), frame: gl.createFramebuffer() }));
    if (this.paged !== `${w} ${h}`) {
      this.paged = `${w} ${h}`;
      for (const s of this.sides) {
        gl.bindTexture(gl.TEXTURE_2D, s.texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, s.frame);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, s.texture, 0);
      }
    }
    return this.sides;
  }
  /** One picture on its way into another. Either side may be missing, and is then black. */
  cross(move: Move, params: Record<string, unknown>, progress: number, from: Drawn | undefined, to: Drawn | undefined) {
    const { gl } = this,
      sides = this.pages(),
      key = `${move.id} ${JSON.stringify(params)}`;
    let program = this.moves.get(key);
    if (!program) {
      program = this.program(
        `${BETWEEN}${Object.entries(move.params)
          .map(([k, p]) => `const ${p.type} ${k} = ${literal(p.type, params[k] ?? p.default)};\n`)
          .join("")}${move.glsl}\nvoid main() { o_color = vec4(clamp(transition(at * .5 + .5).rgb, 0., 1.), 1.); }`,
      );
      this.moves.set(key, program);
    }
    [from, to].forEach((side, i) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, sides[i]!.frame);
      this.clear();
      if (side) this.draw(...side);
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(program);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    sides.forEach((s, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, s.texture);
      gl.uniform1i(gl.getUniformLocation(program, i ? "tTo" : "tFrom"), i);
    });
    gl.uniform1f(gl.getUniformLocation(program, "progress"), progress);
    gl.uniform1f(gl.getUniformLocation(program, "ratio"), this.canvas.width / this.canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
  }
  resize(w: number, h: number) {
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }
  clear() {
    this.gl.clearColor(0, 0, 0, 1);
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);
  }
  /** Lays a picture over what is there. Where it is see-through or doesn't reach, what was there stays. */
  draw(film: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement, size: [number, number], place: Place, g: Grade) {
    const { gl, at } = this,
      r = (place.rotate * Math.PI) / 180;
    gl.useProgram(this.main);
    gl.bindTexture(gl.TEXTURE_2D, this.film);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, film);
    gl.uniform2f(at.canvas, this.canvas.width, this.canvas.height);
    gl.uniform2f(at.size, ...size);
    gl.uniform3f(at.move, place.x, place.y, place.scale);
    gl.uniform2f(at.turn, Math.cos(r), Math.sin(r));
    gl.uniform3f(at.lift, ...three(g.lift, 0));
    gl.uniform3f(at.gam, ...three(g.gamma, 1));
    gl.uniform3f(at.gain, ...three(g.gain, 1));
    for (const [k, rest] of [
      ["exposure", 0],
      ["temp", 0],
      ["tint", 0],
      ["contrast", 1],
      ["saturation", 1],
      ["shadows", 0],
      ["highlights", 0],
    ] as const)
      gl.uniform1f(at[k], g[k] ?? rest);
    gl.uniform1f(at.opacity, Math.max(0, Math.min(1, place.opacity)));
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
  }
}
