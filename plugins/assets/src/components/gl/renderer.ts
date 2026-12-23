// Draws the 3D mockups on WebGL. One renderer serves the whole panel: the live preview, the small views and the
// finished picture. Work is cut into passes and tiles, so the panel stays responsive and a picture can be 4096 px wide.
import { MATERIAL_COUNT, materialsFor } from '../../lib/render/materials';
import { chain, lookAt, ortho, type Mat4, type Vec3 } from '../../lib/render/math';
import { STRIDE } from '../../lib/render/mesh';
import type { Model } from '../../lib/render/models';
import { cameraAxes, frameShot, jitter, lampDirection, lightSample, placeDevices, shadowReach, placedPoints, tileProjection, tiles, toWorld, type Camera, type LightSide, type Tile, type ViewId } from '../../lib/render/scene';
import { ADD_FS, DEPTH_FS, DEPTH_VS, DEVICE_FS, DEVICE_VS, FULL_VS, GROUND_FS, GROUND_VS, RESOLVE_FS, THROW_FS, THROW_VS } from './shaders';

/** A picture for a screen. The renderer keeps its copy on the GPU for as long as the same object is passed in. */
export type Picture = HTMLCanvasElement;

export interface SceneSpec {
  model: Model;
  /** The picture is wider than tall on a device that turns. */
  turned: boolean;
  view: ViewId;
  camera: Camera;
  /** Body colour as hex, and whether it is metal. */
  color: string;
  metal: boolean;
  /** One per device, reused from the start when there are fewer. */
  pictures: ReadonlyArray<Picture>;
  light: LightSide;
  /** All 0 to 100. */
  softness: number;
  shadow: number;
  reflection: number;
  glare: number;
  zoom: number;
}

const GROUND_SIZE = 1024;
const MARGIN = 0.07;

interface Program {
  program: WebGLProgram;
  at: Record<string, WebGLUniformLocation | null>;
}

interface GpuMesh {
  vao: WebGLVertexArrayObject;
  count: number;
}

interface Target {
  width: number;
  height: number;
  pass: WebGLTexture;
  passBuffer: WebGLFramebuffer;
  depth: WebGLRenderbuffer;
  sum: WebGLTexture;
  sumBuffer: WebGLFramebuffer;
}

/** A picture being drawn. Call step() until done is true, then read it. */
export interface Job {
  readonly done: boolean;
  /** 0 to 1. */
  readonly progress: number;
  step(passes: number): void;
  /** Draws what there is so far on a canvas of the job's size, over a colour or over nothing. */
  paint(ctx: CanvasRenderingContext2D, background: string | null): void;
}

export class RendererError extends Error {}

export class Renderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly device: Program;
  private readonly depth: Program;
  private readonly thrown: Program;
  private readonly ground: Program;
  private readonly add: Program;
  private readonly resolve: Program;
  private readonly meshes = new Map<Model, GpuMesh>();
  private readonly pictures = new Map<Picture, WebGLTexture>();
  private readonly empty: WebGLTexture;
  private readonly shade: WebGLTexture;
  private readonly shadeBuffer: WebGLFramebuffer;
  private readonly plain: WebGLVertexArrayObject;
  private readonly sumFormat: number;
  private readonly shadowMaps = new Map<number, { texture: WebGLTexture; buffer: WebGLFramebuffer }>();
  private target: Target | null = null;
  private shadeKey = '';
  private shadeModel: Model | null = null;
  private lost = false;
  readonly maxTile: number;

  /** The graphics card gave up on this renderer. A new one has to be made. */
  get broken(): boolean {
    return this.lost || this.gl.isContextLost();
  }

  constructor() {
    this.canvas = document.createElement('canvas');
    const gl = this.canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    if (!gl) throw new RendererError('3D views need WebGL, which is switched off on this computer. Flat mockups work without it.');
    this.gl = gl;
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
    const floats = gl.getExtension('EXT_color_buffer_float');
    if (!floats && !gl.getExtension('EXT_color_buffer_half_float')) throw new RendererError('This graphics card cannot draw the 3D views. Flat mockups work without it.');
    // Full floats add up cleanly, but only some cards can blend them. Half floats are enough for the passes used here.
    this.sumFormat = floats && gl.getExtension('EXT_float_blend') ? gl.RGBA32F : gl.RGBA16F;
    this.maxTile = Math.min(2048, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number);

    this.device = this.compile(DEVICE_VS, DEVICE_FS);
    this.depth = this.compile(DEPTH_VS, DEPTH_FS);
    this.thrown = this.compile(THROW_VS, THROW_FS);
    this.ground = this.compile(GROUND_VS, GROUND_FS);
    this.add = this.compile(FULL_VS, ADD_FS);
    this.resolve = this.compile(FULL_VS, RESOLVE_FS);
    this.plain = gl.createVertexArray() as WebGLVertexArrayObject;

    this.empty = gl.createTexture() as WebGLTexture;
    gl.bindTexture(gl.TEXTURE_2D, this.empty);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([226, 228, 232, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);

    this.shade = gl.createTexture() as WebGLTexture;
    gl.bindTexture(gl.TEXTURE_2D, this.shade);
    gl.texStorage2D(gl.TEXTURE_2D, 11, gl.RGBA16F, GROUND_SIZE, GROUND_SIZE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, GROUND_SIZE, GROUND_SIZE);
    this.shadeBuffer = gl.createFramebuffer() as WebGLFramebuffer;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadeBuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.shade, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  }

  private compile(vs: string, fs: string): Program {
    const gl = this.gl;
    const program = gl.createProgram() as WebGLProgram;
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs],
    ] as Array<[number, string]>) {
      const shader = gl.createShader(type) as WebGLShader;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = (gl.getAttachedShaders(program) || []).map((s) => gl.getShaderInfoLog(s) || '').join(' ');
      throw new RendererError(`The 3D view could not start on this graphics card. ${log.trim()}`.trim());
    }
    const at: Program['at'] = {};
    const n = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(program, i);
      if (info) at[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(program, info.name);
    }
    return { program, at };
  }

  private mesh(model: Model): GpuMesh {
    const known = this.meshes.get(model);
    if (known) return known;
    const gl = this.gl;
    // Meshes are small and few. Drop the oldest once a session has looked at many devices.
    if (this.meshes.size > 24) {
      const [oldest, gpu] = this.meshes.entries().next().value as [Model, GpuMesh];
      gl.deleteVertexArray(gpu.vao);
      this.meshes.delete(oldest);
    }
    const vao = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, model.mesh.vertices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, model.mesh.indices, gl.STATIC_DRAW);
    const bytes = STRIDE * 4;
    [
      [0, 3, 0],
      [1, 3, 3],
      [2, 2, 6],
      [3, 1, 8],
    ].forEach(([slot, size, offset]) => {
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, size, gl.FLOAT, false, bytes, offset * 4);
    });
    gl.bindVertexArray(null);
    const made = { vao, count: model.mesh.indices.length };
    this.meshes.set(model, made);
    return made;
  }

  private texture(picture: Picture | undefined): WebGLTexture {
    if (!picture) return this.empty;
    const known = this.pictures.get(picture);
    if (known) return known;
    const gl = this.gl;
    const texture = gl.createTexture() as WebGLTexture;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(16, gl.getParameter(sharp.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number));
    this.pictures.set(picture, texture);
    return texture;
  }

  /** Lets go of a picture that will not be drawn again. */
  forget(picture: Picture): void {
    const texture = this.pictures.get(picture);
    if (!texture) return;
    this.gl.deleteTexture(texture);
    this.pictures.delete(picture);
  }

  private shadowMap(size: number): { texture: WebGLTexture; buffer: WebGLFramebuffer } {
    const known = this.shadowMaps.get(size);
    if (known) return known;
    const gl = this.gl;
    const texture = gl.createTexture() as WebGLTexture;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, size, size);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    const buffer = gl.createFramebuffer() as WebGLFramebuffer;
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
    gl.drawBuffers([gl.NONE]);
    const made = { texture, buffer };
    this.shadowMaps.set(size, made);
    return made;
  }

  private sized(width: number, height: number): Target {
    const old = this.target;
    if (old && old.width === width && old.height === height) return old;
    const gl = this.gl;
    if (old) {
      gl.deleteTexture(old.pass);
      gl.deleteTexture(old.sum);
      gl.deleteRenderbuffer(old.depth);
      gl.deleteFramebuffer(old.passBuffer);
      gl.deleteFramebuffer(old.sumBuffer);
    }
    const make = (format: number) => {
      const texture = gl.createTexture() as WebGLTexture;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      const buffer = gl.createFramebuffer() as WebGLFramebuffer;
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      return { texture, buffer };
    };
    const pass = make(gl.RGBA16F);
    const depth = gl.createRenderbuffer() as WebGLRenderbuffer;
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    const sum = make(this.sumFormat);
    this.target = { width, height, pass: pass.texture, passBuffer: pass.buffer, depth, sum: sum.texture, sumBuffer: sum.buffer };
    return this.target;
  }

  /** The shadow on the ground, drawn once per arrangement as seen from straight above. It does not depend on the camera. */
  private bakeGround(models: Mat4[], gpu: GpuMesh, ground: number[], yaw: number, lamp: Vec3, softness: number, samples: number): void {
    const gl = this.gl;
    const { program, at } = this.thrown;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadeBuffer);
    gl.viewport(0, 0, GROUND_SIZE, GROUND_SIZE);
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(program);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.uniform4fv(at.uGround, ground);
    gl.bindVertexArray(gpu.vao);
    const share = 2 / samples;
    for (let i = 0; i < samples; i++) {
      const s = lightSample(i, lamp, softness);
      gl.uniform3fv(at.uLight, toWorld(s.direction, yaw));
      // Every sample lies one layer nearer than the last. Within a layer only the first triangle counts, so
      // overlapping parts do not darken the ground twice.
      gl.uniform1f(at.uLayer, 0.95 - (1.9 * (i + 1)) / (samples + 1));
      gl.uniform4f(at.uWeight, s.key ? share : 0, s.key ? 0 : share, 0, 1);
      for (const m of models) {
        gl.uniformMatrix4fv(at.uModel, false, m);
        gl.drawElements(gl.TRIANGLES, gpu.count, gl.UNSIGNED_INT, 0);
      }
    }
    gl.disable(gl.BLEND);
    gl.bindTexture(gl.TEXTURE_2D, this.shade);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  /** Starts a picture. `quality` is the number of passes: 8 while dragging, 64 and up for a finished one. */
  start(spec: SceneSpec, width: number, height: number, quality: number): Job {
    if (this.broken) throw new RendererError('The graphics card stopped the 3D view. Close and open the plugin to start it again.');
    const passes = Math.max(2, Math.ceil(quality / 2) * 2);
    const gl = this.gl;
    const gpu = this.mesh(spec.model);
    const models = placeDevices(spec.view, spec.model.stance, spec.model.hull, spec.turned);
    const points = placedPoints(spec.model.hull, models);
    const lamp = lampDirection(spec.light, spec.camera.pitch);
    const lampWorld = toWorld(lamp, spec.camera.yaw);
    const reach = spec.shadow > 0 && spec.camera.pitch > 4 ? shadowReach(points, lampWorld) : [];
    const shot = frameShot(spec.camera, points, reach, { aspect: width / height, margin: MARGIN, zoom: spec.zoom });
    const { back } = cameraAxes(spec.camera);
    const compass: [number, number] = [Math.cos((spec.camera.yaw * Math.PI) / 180), Math.sin((spec.camera.yaw * Math.PI) / 180)];
    const toCompass = (d: Vec3): Vec3 => [d[0] * compass[0] - d[2] * compass[1], d[1], d[0] * compass[1] + d[2] * compass[0]];

    // The ground map covers everything the light can throw, with room for the soft rim.
    let gx = 0;
    let gz = 0;
    let tall = 0;
    for (const p of points) {
      gx = Math.max(gx, Math.abs(p[0] - shot.centre[0]));
      gz = Math.max(gz, Math.abs(p[2] - shot.centre[2]));
      tall = Math.max(tall, p[1]);
    }
    const ground = [shot.centre[0], shot.centre[2], gx * 1.25 + tall * 1.5, gz * 1.25 + tall * 1.5];

    const materials = materialsFor(spec.color, spec.metal);
    const colors = new Float32Array(MATERIAL_COUNT * 4);
    const props = new Float32Array(MATERIAL_COUNT * 2);
    materials.forEach((m, i) => {
      colors.set([m.color[0], m.color[1], m.color[2], m.metal], i * 4);
      props.set([m.rough, m.kind], i * 2);
    });
    const crops = models.map((_m, i) => this.crop(spec, i));
    const gains = models.map((m) => printGain([m[8], m[9], m[10]], passes, lamp, spec.softness, spec.camera.yaw));
    const list = tiles(width, height, this.maxTile);
    const cut = document.createElement('canvas');
    if (list.length > 1) {
      cut.width = width;
      cut.height = height;
    }
    const mapSize = width * height > 1500000 ? 2048 : 1024;

    const shadeKey = [spec.view, spec.light, spec.softness, spec.camera.yaw, Math.round(lamp[2] * 100), spec.turned, passes >= 48].join();
    let baked = false;
    let tileIndex = 0;
    let pass = 0;
    let target: Target | null = null;

    const drawPass = (tile: Tile, i: number, t: Target) => {
      const s = lightSample(i, lamp, spec.softness);
      const light = toWorld(s.direction, spec.camera.yaw);
      const r = shot.radius * 1.02;
      const c = shot.centre;
      const eye: Vec3 = [c[0] + light[0] * r * 2, c[1] + light[1] * r * 2, c[2] + light[2] * r * 2];
      const lightMatrix = chain(ortho(-r, r, -r, r, r * 0.8, r * 3.2), lookAt(eye, c, [0, 1, 0]));
      const map = this.shadowMap(mapSize);

      gl.bindVertexArray(gpu.vao);
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(true);
      gl.bindFramebuffer(gl.FRAMEBUFFER, map.buffer);
      gl.viewport(0, 0, mapSize, mapSize);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.depth.program);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.5, 2);
      gl.uniformMatrix4fv(this.depth.at.uLightMatrix, false, lightMatrix);
      for (const m of models) {
        gl.uniformMatrix4fv(this.depth.at.uModel, false, m);
        gl.drawElements(gl.TRIANGLES, gpu.count, gl.UNSIGNED_INT, 0);
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);

      gl.bindFramebuffer(gl.FRAMEBUFFER, t.passBuffer);
      gl.viewport(0, 0, tile.width, tile.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const [jx, jy] = jitter(i);
      const proj = tileProjection(shot, width, height, tile, jx, jy);

      const { program, at } = this.device;
      const devices = (mirror: number) => {
        gl.useProgram(program);
        gl.bindVertexArray(gpu.vao);
        gl.uniformMatrix4fv(at.uView, false, shot.view);
        gl.uniformMatrix4fv(at.uProj, false, proj);
        gl.uniformMatrix4fv(at.uLightMatrix, false, lightMatrix);
        gl.uniform1f(at.uBias, (r / mapSize) * 1.6);
        gl.uniform1f(at.uTexel, 1 / mapSize);
        gl.uniform1f(at.uMirror, mirror);
        gl.uniform1f(at.uMirrorHeight, shot.radius * 0.42);
        // Another spread per pass: the reflection is sharp where things touch the ground and blurs away from it.
        const a = i * 2.39996;
        const spread = Math.sqrt((i + 0.5) / passes) * 0.07;
        gl.uniform2f(at.uSpread, Math.cos(a) * spread, Math.sin(a) * spread);
        gl.uniform4fv(at.uColor, colors);
        gl.uniform2fv(at.uProps, props);
        gl.uniform3fv(at.uEye, shot.eye);
        gl.uniform3fv(at.uLight, light);
        gl.uniform3fv(at.uLamp, lamp);
        gl.uniform3fv(at.uFront, toCompass(back));
        gl.uniform3fv(at.uCentre, shot.centre);
        gl.uniform1f(at.uRadius, shot.radius);
        gl.uniform2f(at.uCompass, compass[0], compass[1]);
        gl.uniform1f(at.uIsKey, s.key ? 1 : 0);
        gl.uniform1f(at.uGlare, spec.glare / 100);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, map.texture);
        gl.uniform1i(at.uShadowMap, 1);
        gl.activeTexture(gl.TEXTURE0);
        gl.uniform1i(at.uImage, 0);
        gl.uniform1f(at.uTurned, spec.turned ? 1 : 0);
        models.forEach((m, k) => {
          gl.bindTexture(gl.TEXTURE_2D, this.texture(spec.pictures.length > 0 ? spec.pictures[k % spec.pictures.length] : undefined));
          gl.uniform4fv(at.uCrop, crops[k]);
          gl.uniform1f(at.uPrintGain, gains[k]);
          gl.uniformMatrix4fv(at.uModel, false, m);
          gl.drawElements(gl.TRIANGLES, gpu.count, gl.UNSIGNED_INT, 0);
        });
      };

      const above = shot.eye[1] > 0;
      if (above && spec.reflection > 0) {
        devices((spec.reflection / 100) * 0.5);
        gl.clear(gl.DEPTH_BUFFER_BIT);
      }
      if (above && spec.shadow > 0) {
        gl.useProgram(this.ground.program);
        gl.bindVertexArray(this.plain);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.disable(gl.DEPTH_TEST);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.shade);
        gl.uniform1i(this.ground.at.uShade, 0);
        gl.uniform1f(this.ground.at.uStrength, spec.shadow / 100);
        gl.uniform4fv(this.ground.at.uGround, ground);
        gl.uniform2f(this.ground.at.uPicture, width, height);
        gl.uniform2f(this.ground.at.uTileAt, tile.x, height - tile.y - tile.height);
        gl.uniformMatrix4fv(this.ground.at.uView, false, shot.view);
        gl.uniformMatrix4fv(this.ground.at.uProj, false, proj);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.disable(gl.BLEND);
        gl.enable(gl.DEPTH_TEST);
      }
      devices(0);

      // Add this pass to the sum.
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.sumBuffer);
      gl.useProgram(this.add.program);
      gl.bindVertexArray(this.plain);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, t.pass);
      gl.uniform1i(this.add.at.uPass, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.BLEND);
    };

    const resolve = (t: Target, done: number) => {
      if (this.canvas.width !== t.width || this.canvas.height !== t.height) {
        this.canvas.width = t.width;
        this.canvas.height = t.height;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, t.width, t.height);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.useProgram(this.resolve.program);
      gl.bindVertexArray(this.plain);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, t.sum);
      gl.uniform1i(this.resolve.at.uSum, 0);
      gl.uniform1f(this.resolve.at.uScale, 1 / Math.max(1, done));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const total = list.length * passes;
    const one = new Float32Array(4);
    const job = {
      get done() {
        return tileIndex >= list.length;
      },
      get progress() {
        return Math.min(1, (tileIndex * passes + pass) / total);
      },
      step: (count: number) => {
        if (spec.shadow > 0 && !baked) {
          // A drag only needs a rough shadow; the map is kept until the light, the pose or the quality changes.
          if (this.shadeKey !== shadeKey || this.shadeModel !== spec.model) this.bakeGround(models, gpu, ground, spec.camera.yaw, lamp, spec.softness, passes >= 48 ? 256 : 112);
          this.shadeKey = shadeKey;
          this.shadeModel = spec.model;
          baked = true;
        }
        for (let n = 0; n < count && tileIndex < list.length; n++) {
          const tile = list[tileIndex];
          if (pass === 0) {
            target = this.sized(tile.width, tile.height);
            gl.bindFramebuffer(gl.FRAMEBUFFER, target.sumBuffer);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
          }
          drawPass(tile, pass, target as Target);
          pass++;
          if (pass === passes) {
            if (list.length > 1) {
              resolve(target as Target, passes);
              (cut.getContext('2d') as CanvasRenderingContext2D).drawImage(this.canvas, tile.x, tile.y);
            }
            pass = 0;
            tileIndex++;
          }
        }
        // Reading one pixel back waits for the card, so the caller can time the work and never piles it up.
        if (target) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, target.sumBuffer);
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, one);
        }
      },
      paint: (ctx: CanvasRenderingContext2D, background: string | null) => {
        ctx.clearRect(0, 0, width, height);
        if (background) {
          ctx.fillStyle = background;
          ctx.fillRect(0, 0, width, height);
        }
        if (list.length > 1) ctx.drawImage(cut, 0, 0);
        else if (target) {
          resolve(target, tileIndex > 0 ? passes : pass);
          ctx.drawImage(this.canvas, 0, 0);
        }
      },
    };
    return job;
  }

  /** Which part of a picture shows on a screen: as wide as the screen and from the top, so a long page shows its start. */
  private crop(spec: SceneSpec, index: number): [number, number, number, number] {
    const picture = spec.pictures.length > 0 ? spec.pictures[index % spec.pictures.length] : undefined;
    if (!picture) return [0, 0, 1, 1];
    const s = spec.model.screen;
    const screen = spec.turned ? s.height / s.width : s.width / s.height;
    const own = picture.width / picture.height;
    const x = own > screen ? screen / own : 1;
    const y = own > screen ? 1 : own / screen;
    return [(1 - x) / 2, 0, x, y];
  }
}

/** Lifts a printed face so its colours read as designed when it is lit evenly, and still darkens as it turns away. */
function printGain(normal: Vec3, passes: number, lamp: Vec3, softness: number, yaw: number): number {
  const n = Math.max(32, passes);
  let light = 0;
  for (let i = 0; i < n; i++) {
    const s = lightSample(i, lamp, softness);
    const d = toWorld(s.direction, yaw);
    const nl = Math.max(0, d[0] * normal[0] + d[1] * normal[1] + d[2] * normal[2]);
    light += (s.key ? 1.6 * nl : 0.8 * Math.min(2, nl / Math.max(d[1], 0.2))) / n;
  }
  light += 0.16 * (0.5 - 0.5 * normal[1]) + 0.05;
  return 0.96 / Math.pow(Math.max(0.12, light), 0.82);
}
