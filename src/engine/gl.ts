/**
 * Zero-dependency native WebGL2 / WebGL1 micro-engine helper (~6 KB minified).
 * Replaces Three.js (~605 KB) for our 2D Navier-Stokes FBO passes, GPU particle
 * draw calls, and flat 2D GPGPU discs with zero visual change.
 */

export type GLContext = WebGL2RenderingContext | WebGLRenderingContext;

export interface GLFormatSpec {
  internalFormat: number;
  format: number;
  type: number;
  isHalfFloat: boolean;
  isFloat: boolean;
}

export interface GLRenderTarget {
  fbo: WebGLFramebuffer;
  texture: WebGLTexture;
  width: number;
  height: number;
  dispose(): void;
}

export interface GLDoubleFBO {
  readonly read: GLRenderTarget;
  readonly write: GLRenderTarget;
  swap(): void;
  dispose(): void;
}

export interface Vec2 {
  x: number;
  y: number;
}

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/**
 * Creates a WebGL2 (preferred) or WebGL1 context optimized for 2D shader passes.
 */
export function createGLContext(canvas: HTMLCanvasElement): {
  gl: GLContext;
  isWebGL2: boolean;
} | null {
  const attrs: WebGLContextAttributes = {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "high-performance",
    preserveDrawingBuffer: false,
  };

  const gl2 = canvas.getContext("webgl2", attrs);
  if (gl2) {
    return { gl: gl2, isWebGL2: true };
  }
  const gl1 = canvas.getContext("webgl", attrs);
  if (gl1) {
    return { gl: gl1, isWebGL2: false };
  }
  return null;
}

/**
 * Converts a JS IEEE-754 float32 to IEEE-754 float16 bits (matching THREE.DataUtils.toHalfFloat).
 */
const f32View = new Float32Array(1);
const u32View = new Uint32Array(f32View.buffer);

export function float32ToHalf(val: number): number {
  f32View[0] = val;
  const x = u32View[0]!;
  const sign = (x >> 16) & 0x8000;
  let mantissa = x & 0x007fffff;
  const exp = (x >> 23) & 0xff;

  if (exp === 0) return sign;
  if (exp === 0xff) {
    return sign | 0x7c00 | (mantissa ? 1 : 0);
  }

  const newExp = exp - 127 + 15;
  if (newExp >= 31) return sign | 0x7c00;
  if (newExp <= 0) {
    if (newExp < -10) return sign;
    mantissa = (mantissa | 0x00800000) >> (1 - newExp);
    return sign | ((mantissa + 0x00001000) >> 13);
  }
  return sign | (newExp << 10) | ((mantissa + 0x00001000) >> 13);
}

/**
 * Verifies actual GPU FBO completeness for a texture format + filter combination.
 */
function testFboFormat(
  gl: GLContext,
  internalFormat: number,
  format: number,
  type: number,
  filter: number,
): boolean {
  const tex = gl.createTexture();
  const fbo = gl.createFramebuffer();
  if (!tex || !fbo) return false;

  try {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, 4, 4, 0, format, type, null);

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  } catch {
    return false;
  } finally {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(tex);
  }
}

export function probeFluidFormat(
  gl: GLContext,
  isWebGL2: boolean,
): { formatSpec: GLFormatSpec; linearFiltering: boolean } {
  if (isWebGL2) {
    const gl2 = gl as WebGL2RenderingContext;
    const extFloat = gl2.getExtension("EXT_color_buffer_float");
    const extHalf = gl2.getExtension("EXT_color_buffer_half_float");
    const extFloatLinear = gl2.getExtension("OES_texture_float_linear");

    if (extFloat || extHalf) {
      if (testFboFormat(gl2, gl2.RGBA16F, gl2.RGBA, gl2.HALF_FLOAT, gl2.LINEAR)) {
        return {
          formatSpec: {
            internalFormat: gl2.RGBA16F,
            format: gl2.RGBA,
            type: gl2.HALF_FLOAT,
            isHalfFloat: true,
            isFloat: false,
          },
          linearFiltering: true,
        };
      }
      if (testFboFormat(gl2, gl2.RGBA16F, gl2.RGBA, gl2.HALF_FLOAT, gl2.NEAREST)) {
        return {
          formatSpec: {
            internalFormat: gl2.RGBA16F,
            format: gl2.RGBA,
            type: gl2.HALF_FLOAT,
            isHalfFloat: true,
            isFloat: false,
          },
          linearFiltering: false,
        };
      }
    }

    if (extFloat) {
      if (
        extFloatLinear &&
        testFboFormat(gl2, gl2.RGBA32F, gl2.RGBA, gl2.FLOAT, gl2.LINEAR)
      ) {
        return {
          formatSpec: {
            internalFormat: gl2.RGBA32F,
            format: gl2.RGBA,
            type: gl2.FLOAT,
            isHalfFloat: false,
            isFloat: true,
          },
          linearFiltering: true,
        };
      }
      if (testFboFormat(gl2, gl2.RGBA32F, gl2.RGBA, gl2.FLOAT, gl2.NEAREST)) {
        return {
          formatSpec: {
            internalFormat: gl2.RGBA32F,
            format: gl2.RGBA,
            type: gl2.FLOAT,
            isHalfFloat: false,
            isFloat: true,
          },
          linearFiltering: false,
        };
      }
    }

    return {
      formatSpec: {
        internalFormat: gl2.RGBA8,
        format: gl2.RGBA,
        type: gl2.UNSIGNED_BYTE,
        isHalfFloat: false,
        isFloat: false,
      },
      linearFiltering: true,
    };
  }

  // WebGL1 fallback
  const extHalf = gl.getExtension("OES_texture_half_float") as {
    HALF_FLOAT_OES: number;
  } | null;
  const extHalfLinear = gl.getExtension("OES_texture_half_float_linear");
  const extColorHalf =
    gl.getExtension("EXT_color_buffer_half_float") ||
    gl.getExtension("WEBGL_color_buffer_float");

  if (extHalf && extColorHalf) {
    const halfType = extHalf.HALF_FLOAT_OES;
    if (extHalfLinear && testFboFormat(gl, gl.RGBA, gl.RGBA, halfType, gl.LINEAR)) {
      return {
        formatSpec: {
          internalFormat: gl.RGBA,
          format: gl.RGBA,
          type: halfType,
          isHalfFloat: true,
          isFloat: false,
        },
        linearFiltering: true,
      };
    }
    if (testFboFormat(gl, gl.RGBA, gl.RGBA, halfType, gl.NEAREST)) {
      return {
        formatSpec: {
          internalFormat: gl.RGBA,
          format: gl.RGBA,
          type: halfType,
          isHalfFloat: true,
          isFloat: false,
        },
        linearFiltering: false,
      };
    }
  }

  const extFloat = gl.getExtension("OES_texture_float");
  const extFloatLinear = gl.getExtension("OES_texture_float_linear");
  if (extFloat) {
    if (extFloatLinear && testFboFormat(gl, gl.RGBA, gl.RGBA, gl.FLOAT, gl.LINEAR)) {
      return {
        formatSpec: {
          internalFormat: gl.RGBA,
          format: gl.RGBA,
          type: gl.FLOAT,
          isHalfFloat: false,
          isFloat: true,
        },
        linearFiltering: true,
      };
    }
    if (testFboFormat(gl, gl.RGBA, gl.RGBA, gl.FLOAT, gl.NEAREST)) {
      return {
        formatSpec: {
          internalFormat: gl.RGBA,
          format: gl.RGBA,
          type: gl.FLOAT,
          isHalfFloat: false,
          isFloat: true,
        },
        linearFiltering: false,
      };
    }
  }

  return {
    formatSpec: {
      internalFormat: gl.RGBA,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
      isHalfFloat: false,
      isFloat: false,
    },
    linearFiltering: true,
  };
}

/**
 * Probes full-precision FLOAT (preferred) or HALF_FLOAT FBO for GPGPU disc positions.
 */
export function probePositionFormat(gl: GLContext, isWebGL2: boolean): GLFormatSpec {
  if (isWebGL2) {
    const gl2 = gl as WebGL2RenderingContext;
    const extFloat = gl2.getExtension("EXT_color_buffer_float");
    const extHalf = gl2.getExtension("EXT_color_buffer_half_float");

    if (extFloat && testFboFormat(gl2, gl2.RGBA32F, gl2.RGBA, gl2.FLOAT, gl2.NEAREST)) {
      return {
        internalFormat: gl2.RGBA32F,
        format: gl2.RGBA,
        type: gl2.FLOAT,
        isHalfFloat: false,
        isFloat: true,
      };
    }
    if (
      (extFloat || extHalf) &&
      testFboFormat(gl2, gl2.RGBA16F, gl2.RGBA, gl2.HALF_FLOAT, gl2.NEAREST)
    ) {
      return {
        internalFormat: gl2.RGBA16F,
        format: gl2.RGBA,
        type: gl2.HALF_FLOAT,
        isHalfFloat: true,
        isFloat: false,
      };
    }
    return {
      internalFormat: gl2.RGBA8,
      format: gl2.RGBA,
      type: gl2.UNSIGNED_BYTE,
      isHalfFloat: false,
      isFloat: false,
    };
  }

  if (
    gl.getExtension("OES_texture_float") &&
    testFboFormat(gl, gl.RGBA, gl.RGBA, gl.FLOAT, gl.NEAREST)
  ) {
    return {
      internalFormat: gl.RGBA,
      format: gl.RGBA,
      type: gl.FLOAT,
      isHalfFloat: false,
      isFloat: true,
    };
  }
  const extHalf = gl.getExtension("OES_texture_half_float") as {
    HALF_FLOAT_OES: number;
  } | null;
  if (
    extHalf &&
    testFboFormat(gl, gl.RGBA, gl.RGBA, extHalf.HALF_FLOAT_OES, gl.NEAREST)
  ) {
    return {
      internalFormat: gl.RGBA,
      format: gl.RGBA,
      type: extHalf.HALF_FLOAT_OES,
      isHalfFloat: true,
      isFloat: false,
    };
  }
  return {
    internalFormat: gl.RGBA,
    format: gl.RGBA,
    type: gl.UNSIGNED_BYTE,
    isHalfFloat: false,
    isFloat: false,
  };
}

export function createRenderTarget(
  gl: GLContext,
  width: number,
  height: number,
  fmt: GLFormatSpec,
  filter: number,
): GLRenderTarget {
  const texture = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    fmt.internalFormat,
    width,
    height,
    0,
    fmt.format,
    fmt.type,
    null,
  );

  const fbo = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    texture,
    0,
  );
  gl.viewport(0, 0, width, height);
  gl.clearColor(0, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);

  return {
    fbo,
    texture,
    width,
    height,
    dispose() {
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(texture);
    },
  };
}

export function createDoubleFBO(
  gl: GLContext,
  width: number,
  height: number,
  fmt: GLFormatSpec,
  filter: number,
): GLDoubleFBO {
  let read = createRenderTarget(gl, width, height, fmt, filter);
  let write = createRenderTarget(gl, width, height, fmt, filter);
  return {
    get read() {
      return read;
    },
    get write() {
      return write;
    },
    swap() {
      const tmp = read;
      read = write;
      write = tmp;
    },
    dispose() {
      read.dispose();
      write.dispose();
    },
  };
}

export function createDataTexture(
  gl: GLContext,
  data: Float32Array,
  size: number,
  fmt: GLFormatSpec,
): WebGLTexture {
  const texture = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  if (fmt.isHalfFloat) {
    const half = new Uint16Array(data.length);
    for (let i = 0; i < data.length; i += 1) {
      half[i] = float32ToHalf(data[i] ?? 0);
    }
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      fmt.internalFormat,
      size,
      size,
      0,
      fmt.format,
      fmt.type,
      half,
    );
  } else if (fmt.isFloat) {
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      fmt.internalFormat,
      size,
      size,
      0,
      fmt.format,
      fmt.type,
      data,
    );
  } else {
    const bytes = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i += 1) {
      bytes[i] = Math.round(clamp(data[i] ?? 0, 0, 1) * 255);
    }
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      fmt.internalFormat,
      size,
      size,
      0,
      fmt.format,
      fmt.type,
      bytes,
    );
  }

  gl.bindTexture(gl.TEXTURE_2D, null);
  return texture;
}

function compileShader(gl: GLContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Failed to allocate WebGLShader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || "Unknown GLSL compile error";
    gl.deleteShader(shader);
    throw new Error(log);
  }
  return shader;
}

export class GLProgram {
  public readonly gl: GLContext;
  public readonly program: WebGLProgram;
  private readonly uniforms = new Map<string, WebGLUniformLocation | null>();
  private readonly attribs = new Map<string, number>();

  constructor(gl: GLContext, vertexSource: string, fragmentSource: string) {
    this.gl = gl;
    const vs = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
    const program = gl.createProgram();
    if (!program) throw new Error("Failed to allocate WebGLProgram");
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) || "Unknown GLSL link error";
      gl.deleteProgram(program);
      throw new Error(log);
    }

    this.program = program;
  }

  public use(): void {
    this.gl.useProgram(this.program);
  }

  public attrib(name: string): number {
    let loc = this.attribs.get(name);
    if (loc === undefined) {
      loc = this.gl.getAttribLocation(this.program, name);
      this.attribs.set(name, loc);
    }
    return loc;
  }

  private uniform(name: string): WebGLUniformLocation | null {
    let loc = this.uniforms.get(name);
    if (loc === undefined) {
      loc = this.gl.getUniformLocation(this.program, name);
      this.uniforms.set(name, loc);
    }
    return loc;
  }

  public set1f(name: string, v: number): void {
    const loc = this.uniform(name);
    if (loc) this.gl.uniform1f(loc, v);
  }

  public set2f(name: string, x: number, y: number): void {
    const loc = this.uniform(name);
    if (loc) this.gl.uniform2f(loc, x, y);
  }

  public set3f(name: string, x: number, y: number, z: number): void {
    const loc = this.uniform(name);
    if (loc) this.gl.uniform3f(loc, x, y, z);
  }

  public setMat4(name: string, matrix: Float32Array): void {
    const loc = this.uniform(name);
    if (loc) this.gl.uniformMatrix4fv(loc, false, matrix);
  }

  public setTex(name: string, unit: number, texture: WebGLTexture): void {
    const loc = this.uniform(name);
    if (!loc) return;
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, texture);
    this.gl.uniform1i(loc, unit);
  }

  public dispose(): void {
    this.gl.deleteProgram(this.program);
  }
}

/**
 * Shared fullscreen quad ([-1..1] NDC + [0..1] UVs) for all FBO & display passes.
 */
export class GLFullscreenQuad {
  private readonly gl: GLContext;
  private readonly buffer: WebGLBuffer;

  constructor(gl: GLContext) {
    this.gl = gl;
    const buffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    // Interleaved [x, y, u, v] for TRIANGLE_STRIP
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 0, 0, 1, -1, 1, 0, -1, 1, 0, 1, 1, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.buffer = buffer;
  }

  public draw(program: GLProgram): void {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    const posLoc = program.attrib("position");
    if (posLoc >= 0) {
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 16, 0);
    }
    const uvLoc = program.attrib("uv");
    if (uvLoc >= 0) {
      gl.enableVertexAttribArray(uvLoc);
      gl.vertexAttribPointer(uvLoc, 2, gl.FLOAT, false, 16, 8);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (posLoc >= 0) gl.disableVertexAttribArray(posLoc);
    if (uvLoc >= 0) gl.disableVertexAttribArray(uvLoc);
  }

  public dispose(): void {
    this.gl.deleteBuffer(this.buffer);
  }
}

/**
 * Column-major 4x4 perspective projection matching THREE.PerspectiveCamera.
 */
export function writePerspectiveMat4(
  out: Float32Array,
  fovDeg: number,
  aspect: number,
  near: number,
  far: number,
): void {
  const f = 1.0 / Math.tan((fovDeg * Math.PI) / 360);
  const nf = 1 / (near - far);
  out.fill(0);
  out[0] = f / Math.max(aspect, 0.001);
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
}

/**
 * Column-major 4x4 lookAt view matrix matching camera.position + camera.lookAt(0,0,0).
 */
export function writeLookAtMat4(
  out: Float32Array,
  eyeX: number,
  eyeY: number,
  eyeZ: number,
): void {
  // Forward vector z = normalize(eye - target) where target = (0,0,0)
  let zx = eyeX;
  let zy = eyeY;
  let zz = eyeZ;
  const zLen = Math.hypot(zx, zy, zz) || 1;
  zx /= zLen;
  zy /= zLen;
  zz /= zLen;

  // Right vector x = normalize(up x z) where up = (0,1,0)
  let xx = zz;
  let xy = 0;
  let xz = -zx;
  const xLen = Math.hypot(xx, xy, xz) || 1;
  xx /= xLen;
  xy /= xLen;
  xz /= xLen;

  // Recomputed up y = z x x
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  out[0] = xx;
  out[1] = yx;
  out[2] = zx;
  out[3] = 0;
  out[4] = xy;
  out[5] = yy;
  out[6] = zy;
  out[7] = 0;
  out[8] = xz;
  out[9] = yz;
  out[10] = zz;
  out[11] = 0;
  out[12] = -(xx * eyeX + xy * eyeY + xz * eyeZ);
  out[13] = -(yx * eyeX + yy * eyeY + yz * eyeZ);
  out[14] = -(zx * eyeX + zy * eyeY + zz * eyeZ);
  out[15] = 1;
}
