"use client";

import {
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from "react";
import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import {
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace,
  TextureLoader,
  Vector2,
  type ShaderMaterial,
} from "three";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { workImageSrcs } from "./work-images";

/**
 * Technique: one full-screen quad + two textures + a progress uniform.
 * A click spawns a ripple that expands from the click point. Pixels just
 * behind the wavefront are displaced along a decaying sine, get a small
 * brightness boost, and cross-fade from the current image to the next.
 * (Same family as the "ripple displacement slider" / liquid-transition demos.)
 */

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    // Plane is 2x2, so this fills the screen regardless of the camera.
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  precision highp float;
  varying vec2 vUv;

  uniform sampler2D uTexA;
  uniform sampler2D uTexB;
  uniform float uProgress;     // 0..1 (eased)
  uniform vec2  uOrigin;       // ripple centre, uv space
  uniform float uStageAspect;  // canvas width / height
  uniform float uMaxR;         // distance to the farthest corner
  uniform vec2  uAspect;       // image aspect of A (x) and B (y)
  uniform vec2  uPointer;      // smoothed pointer, -1..1
  uniform float uFreq;
  uniform float uAmp;

  // "Contain" the image so the whole render is visible. The leftover space
  // extends the image's own edge colours (blurred), so it blends in
  // seamlessly and fades to dark toward the screen edge.
  vec3 sampleImage(sampler2D tex, float imgAspect, vec2 uv) {
    vec2 p = uv - 0.5;
    p.x *= uStageAspect;                       // stage space, height = 1

    float s = min(uStageAspect / imgAspect, 1.0);
    vec2 boxHalf = vec2(s * imgAspect, s) * 0.5;  // half-size of the image box
    vec2 fgUv = (p - uPointer * 0.010) / (boxHalf * 2.0) + 0.5;

    // Clamped coords repeat the edge pixels outward; the mip bias blurs them.
    vec3 bg = texture2D(tex, clamp(fgUv, 0.0, 1.0), 4.0).rgb;
    vec2 outside = max(abs(p) - boxHalf, 0.0);
    bg *= mix(1.0, 0.2, smoothstep(0.0, 0.6, length(outside)));

    vec3 fg = texture2D(tex, clamp(fgUv, 0.0, 1.0)).rgb;
    vec2 d = abs(fgUv - 0.5);
    float e = 0.05;
    float m = (1.0 - smoothstep(0.5 - e, 0.5, d.x)) *
              (1.0 - smoothstep(0.5 - e, 0.5, d.y));
    return mix(bg, fg, m);
  }

  void main() {
    vec2 q = vUv - uOrigin;
    q.x *= uStageAspect;
    float dist = length(q);

    float radius  = uProgress * (uMaxR + 0.3);
    float wave    = dist - radius;               // < 0 behind the front
    float behind  = max(-wave, 0.0);
    float inside  = 1.0 - smoothstep(0.0, 0.04, wave);
    float fadeOut = 1.0 - smoothstep(0.8, 1.0, uProgress);

    float amp = uAmp * inside * exp(-behind * 4.0) * fadeOut;
    vec2 dir  = q / max(dist, 1e-4);
    vec2 disp = dir * sin(behind * uFreq) * amp;
    disp.x /= uStageAspect;
    vec2 uv = vUv + disp;

    float t = smoothstep(0.0, 0.1, behind);      // thin cross-fade band
    vec3 a = sampleImage(uTexA, uAspect.x, uv);
    vec3 b = sampleImage(uTexB, uAspect.y, uv);
    vec3 col = mix(a, b, t);

    // Bright rim on the wavefront
    col += vec3(0.18) * exp(-abs(wave) * 22.0) * fadeOut * step(0.0001, uProgress);

    // Soft top/bottom edge so the stage melts into the page
    float fade = smoothstep(0.0, 0.05, vUv.y) * smoothstep(0.0, 0.05, 1.0 - vUv.y);
    gl_FragColor = vec4(col * fade, 1.0);

    #include <colorspace_fragment>
  }
`;

const COUNT = workImageSrcs.length;
const DURATION = 1.5; // seconds for the ripple to cross the screen

const easeInOutCubic = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

/** Mutable state shared by DOM handlers and the render loop. */
type Shared = {
  shown: number; // image currently on screen
  to: number; // image the running transition is heading to
  wanted: number; // latest requested image (queued if mid-transition)
  transitioning: boolean;
  progress: number; // raw 0..1
  duration: number;
  origin: [number, number]; // ripple centre, uv space (y up)
  hovering: boolean;
  nx: number;
  ny: number;
  px: number; // smoothed pointer
  py: number;
  downActive: boolean;
  downX: number;
  downY: number;
  invalidate: () => void;
};

function Stage({ shared }: { shared: RefObject<Shared> }) {
  const textures = useLoader(TextureLoader, workImageSrcs);
  const { gl, invalidate } = useThree();
  const matRef = useRef<ShaderMaterial>(null);

  // Initial values only. R3F clones this object onto the material, so the
  // render loop below must write to matRef.current.uniforms instead.
  const initialUniforms = useMemo(
    () => ({
      uTexA: { value: textures[shared.current.shown] },
      uTexB: { value: textures[shared.current.shown] },
      uProgress: { value: 0 },
      uOrigin: { value: new Vector2(0.5, 0.5) },
      uStageAspect: { value: 1 },
      uMaxR: { value: 1 },
      uAspect: { value: new Vector2(1, 1) },
      uPointer: { value: new Vector2(0, 0) },
      uFreq: { value: 26 },
      uAmp: { value: 0.028 },
    }),
    [textures, shared],
  );

  useLayoutEffect(() => {
    shared.current.invalidate = invalidate;
  }, [shared, invalidate]);

  // Colour space, mipmaps (needed for the blurred backdrop), anisotropy;
  // upload to the GPU up front so the first click never stalls a frame.
  useLayoutEffect(() => {
    const maxAniso = gl.capabilities.getMaxAnisotropy();
    textures.forEach((t) => {
      t.colorSpace = SRGBColorSpace;
      t.generateMipmaps = true;
      t.minFilter = LinearMipmapLinearFilter;
      t.magFilter = LinearFilter;
      t.anisotropy = maxAniso;
      t.needsUpdate = true;
      gl.initTexture(t);
    });
    invalidate();
  }, [gl, textures, invalidate]);

  useFrame((state, delta) => {
    const s = shared.current;
    const uniforms = matRef.current?.uniforms;
    if (!uniforms) return;
    // After idle, delta can be huge in demand mode: clamp it.
    const dt = Math.min(delta, 1 / 30);
    let moving = false;

    // Start the next queued transition
    if (!s.transitioning && s.wanted !== s.shown) {
      s.to = s.wanted;
      s.transitioning = true;
      s.progress = 0;
      s.duration = window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? 0.01
        : DURATION;
    }

    if (s.transitioning) {
      s.progress = Math.min(1, s.progress + dt / s.duration);
      moving = true;
      if (s.progress >= 1) {
        s.shown = s.to;
        s.transitioning = false;
        s.progress = 0;
      }
    }
    if (!s.transitioning && s.wanted !== s.shown) moving = true;

    // Pointer parallax, smoothed
    const tx = s.hovering ? s.nx : 0;
    const ty = s.hovering ? s.ny : 0;
    s.px += (tx - s.px) * 0.08;
    s.py += (ty - s.py) * 0.08;
    if (Math.abs(tx - s.px) > 0.001 || Math.abs(ty - s.py) > 0.001) {
      moving = true;
    }

    const aspect = state.size.width / state.size.height;
    const a = s.shown;
    const b = s.transitioning ? s.to : s.shown;
    const imgA = textures[a].image as { width: number; height: number };
    const imgB = textures[b].image as { width: number; height: number };
    const [ox, oy] = s.origin;

    uniforms.uTexA.value = textures[a];
    uniforms.uTexB.value = textures[b];
    uniforms.uProgress.value = s.transitioning ? easeInOutCubic(s.progress) : 0;
    uniforms.uOrigin.value.set(ox, oy);
    uniforms.uStageAspect.value = aspect;
    uniforms.uMaxR.value = Math.hypot(
      Math.max(ox, 1 - ox) * aspect,
      Math.max(oy, 1 - oy),
    );
    uniforms.uAspect.value.set(imgA.width / imgA.height, imgB.width / imgB.height);
    uniforms.uPointer.value.set(s.px, s.py);

    if (moving) state.invalidate();
  });

  return (
    <mesh frustumCulled={false}>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial
        ref={matRef}
        uniforms={initialUniforms}
        vertexShader={VERTEX}
        fragmentShader={FRAGMENT}
        depthTest={false}
        depthWrite={false}
        toneMapped={false}
      />
    </mesh>
  );
}

/** One-off instruction from outside (e.g. the 01/02/03 buttons). */
export type WorkCommand = { index: number; id: number };

export default function WorkCanvas({
  command,
  onIndexChange,
}: {
  command?: WorkCommand;
  onIndexChange?: (i: number) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const shared = useRef<Shared>({
    shown: 0,
    to: 0,
    wanted: 0,
    transitioning: false,
    progress: 0,
    duration: DURATION,
    origin: [0.5, 0.5],
    hovering: false,
    nx: 0,
    ny: 0,
    px: 0,
    py: 0,
    downActive: false,
    downX: 0,
    downY: 0,
    invalidate: () => {},
  });

  // The canvas is the single source of truth for which image is wanted.
  // The parent never pushes its own index back in (that echo could arrive
  // late and overwrite a newer click); it only sends one-off commands.
  const lastCommand = useRef<number>(-1);
  useEffect(() => {
    if (!command || command.id === lastCommand.current) return;
    lastCommand.current = command.id;
    request(command.index, [0.5, 0.5]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command]);

  /** Ask for an image. Wraps around; queued if a ripple is running. */
  const request = (i: number, origin?: [number, number]) => {
    const s = shared.current;
    const next = ((i % COUNT) + COUNT) % COUNT;
    if (next === s.wanted) return;
    s.wanted = next;
    if (origin) s.origin = origin;
    onIndexChange?.(next);
    s.invalidate();
  };

  const toUv = (e: PointerEvent<HTMLDivElement>): [number, number] => {
    const r = wrapRef.current?.getBoundingClientRect();
    if (!r) return [0.5, 0.5];
    return [(e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height];
  };

  const track = (e: PointerEvent<HTMLDivElement>) => {
    const s = shared.current;
    const [u, v] = toUv(e);
    s.nx = u * 2 - 1;
    s.ny = v * 2 - 1;
  };

  const onPointerEnter = (e: PointerEvent<HTMLDivElement>) => {
    shared.current.hovering = true;
    track(e);
    shared.current.invalidate();
  };

  const onPointerLeave = () => {
    shared.current.hovering = false;
    shared.current.invalidate();
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    track(e);
    shared.current.invalidate();
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const s = shared.current;
    wrapRef.current?.setPointerCapture(e.pointerId);
    s.downActive = true;
    s.downX = e.clientX;
    s.downY = e.clientY;
  };

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const s = shared.current;
    if (!s.downActive) return;
    s.downActive = false;
    wrapRef.current?.releasePointerCapture?.(e.pointerId);

    const dx = e.clientX - s.downX;
    const dy = e.clientY - s.downY;
    const uv = toUv(e);

    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
      // Swipe: ripple from where the finger lifted
      request(s.wanted + (dx < 0 ? 1 : -1), uv);
    } else if (Math.hypot(dx, dy) < 8) {
      // Click: left half goes back, right half goes forward
      request(s.wanted + (uv[0] < 0.5 ? -1 : 1), uv);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      request(shared.current.wanted + 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      request(shared.current.wanted - 1);
    }
  };

  return (
    <div
      ref={wrapRef}
      role="group"
      aria-roledescription="carousel"
      aria-label="Character renders. Click the left or right side, swipe, or use the arrow keys to browse."
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onPointerMove={onPointerMove}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        shared.current.downActive = false;
      }}
      style={{ touchAction: "pan-y" }}
      className="relative h-full w-full cursor-pointer select-none outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/60"
    >
      <Canvas
        // Draw only while something is animating: the GPU is idle at rest.
        frameloop="demand"
        dpr={[1, 2]}
        gl={{ antialias: false, powerPreference: "high-performance" }}
        className="!h-full !w-full"
      >
        <Suspense fallback={null}>
          <Stage shared={shared} />
        </Suspense>
      </Canvas>

      {/* Affordance: click targets are the left and right halves */}
      <ChevronLeft
        aria-hidden
        className="pointer-events-none absolute left-4 top-1/2 h-8 w-8 -translate-y-1/2 text-white/60 drop-shadow-[0_2px_8px_rgba(0,0,0,0.6)] sm:left-8"
      />
      <ChevronRight
        aria-hidden
        className="pointer-events-none absolute right-4 top-1/2 h-8 w-8 -translate-y-1/2 text-white/60 drop-shadow-[0_2px_8px_rgba(0,0,0,0.6)] sm:right-8"
      />
    </div>
  );
}

// Start fetching before the canvas mounts (browser only)
if (typeof window !== "undefined") {
  useLoader.preload(TextureLoader, workImageSrcs);
}
