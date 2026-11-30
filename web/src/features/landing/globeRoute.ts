// The season's route on the globe: great-circle arcs between rounds in calendar order (raced
// legs solid, legs still to come faint and dashed) and a beacon on this weekend's race: a
// pulsing ring and a soft beam.
//
// The route is mostly hidden. On arrival it plays once: round 1 to the finale, leg by leg, over
// a still globe, then it fades out. After that only the legs that matter show: the
// way on from the picked race (it draws itself towards the next round), and a hovered pin's
// legs in and out.

import * as THREE from "three";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import type { GlobeRace } from "./circuits";

const ACCENT = 0xe10600;
const ARC_STEPS = 64; // segments per arc
const ARC_LIFT = { base: 0.015, perRadian: 0.05, max: 0.14 }; // longer hops arc higher, never far off the surface
const INTRO = { delay: 0.5, perLeg: 0.32, hold: 0.8, fade: 1.2 }; // seconds
const NEXT_LEG_S = 0.9; // the picked race's way on draws itself in this long
const FADE_RATE = 7; // per second, legs easing to their target opacity
const PULSE_S = 1.8; // one beacon ring, outward and gone
const BEAM_HEIGHT = 0.32;

type LegKind = "raced" | "upcoming";

const STYLE: Record<LegKind, { width: number; opacity: number; dashed: boolean }> = {
  raced: { width: 2, opacity: 0.9, dashed: false },
  upcoming: { width: 1.6, opacity: 0.6, dashed: true },
};

/** Where the season is: the race on now, else the next one; -1 once it's over. */
export function openingIndex(races: GlobeRace[]): number {
  const current = races.findIndex((r) => r.status === "current");
  return current >= 0 ? current : races.findIndex((r) => r.status === "upcoming");
}

function arcPoints(a: THREE.Vector3, b: THREE.Vector3): THREE.Vector3[] {
  const lift = Math.min(ARC_LIFT.base + ARC_LIFT.perRadian * a.angleTo(b), ARC_LIFT.max);
  const ua = a.clone().normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(ua, b.clone().normalize());
  const step = new THREE.Quaternion();
  return Array.from({ length: ARC_STEPS + 1 }, (_, i) => {
    const t = i / ARC_STEPS;
    step.identity().slerp(q, t);
    return ua.clone().applyQuaternion(step).multiplyScalar(1.003 + lift * Math.sin(Math.PI * t));
  });
}

type Leg = { line: Line2; material: LineMaterial; points: THREE.Vector3[]; style: (typeof STYLE)[LegKind]; from: number; drawn: number; alpha: number };

export type RouteFocus = {
  hovered: number | null; // pin under the pointer
  selected: number | null; // picked race
  selectedAt: number; // clock time it was picked, for the way-on draw
};

export type Route = {
  group: THREE.Group;
  /** call on resize: fat lines are sized in pixels */
  setResolution: (width: number, height: number) => void;
  /** start the season run-through at this clock time (or never, with reduced motion) */
  startIntro: (seconds: number) => void;
  /** cut the run-through short: whatever is drawn fades out */
  skipIntro: (seconds: number) => void;
  /** while the run-through is drawing: the pen's tip (null once every leg is in) */
  introHead: (seconds: number) => THREE.Vector3 | null;
  update: (seconds: number, dt: number, focus: RouteFocus, animate: boolean) => void;
  dispose: () => void;
};

export function buildRoute(races: GlobeRace[], heads: THREE.Vector3[]): Route {
  const group = new THREE.Group();
  const opening = openingIndex(races);
  const legs: Leg[] = [];
  for (let i = 1; i < races.length; i++) {
    const style = STYLE[opening < 0 || i < opening ? "raced" : "upcoming"];
    const points = arcPoints(heads[i - 1], heads[i]);
    const geometry = new LineGeometry();
    geometry.setPositions(points.flatMap((p) => [p.x, p.y, p.z]));
    const material = new LineMaterial({
      color: ACCENT, linewidth: style.width, transparent: true, opacity: 0,
      dashed: style.dashed, dashSize: 0.012, gapSize: 0.012, depthWrite: false,
    });
    const line = new Line2(geometry, material);
    if (style.dashed) line.computeLineDistances();
    line.visible = false;
    group.add(line);
    legs.push({ line, material, points, style, from: i - 1, drawn: 0, alpha: 0 });
  }

  const draw = INTRO.perLeg * legs.length;
  let intro: { start: number; end: number } | null = null; // `end`: when the fade-out starts

  // how far into the run-through: legs fully drawn plus a share of the one being drawn
  const introProgress = (s: number) => (intro ? THREE.MathUtils.clamp((s - intro.start) / INTRO.perLeg, 0, legs.length) : 0);
  // from the moment it's started (the pen waits on round 1 for the delay) until the last leg is in
  const drawing = (s: number) => intro !== null && s < intro.start + draw && s < intro.end;

  const beacon = buildBeacon(heads[opening]);
  if (beacon) group.add(beacon.group);

  return {
    group,
    setResolution: (w, h) => legs.forEach((l) => l.material.resolution.set(w, h)),
    startIntro: (s) => void (intro = { start: s + INTRO.delay, end: s + INTRO.delay + draw + INTRO.hold }),
    skipIntro: (s) => {
      if (intro && s < intro.end) intro = { ...intro, end: s };
    },
    introHead: (s) => {
      if (!drawing(s)) return null;
      const p = introProgress(s);
      const leg = legs[Math.min(Math.floor(p), legs.length - 1)];
      return leg.points[Math.round((p - Math.floor(p)) * ARC_STEPS)] ?? null;
    },
    update: (s, dt, focus, animate) => {
      // the run-through owns the route until it has faded; the fade dims what it had drawn
      // (all of it, or as far as it got before it was cut short)
      const introAlpha = !intro || s < intro.start ? 0 : s < intro.end ? 1 : Math.max(0, 1 - (s - intro.end) / INTRO.fade);
      const p = intro ? introProgress(Math.min(s, intro.end)) : 0;
      const nextDraw = animate ? THREE.MathUtils.clamp((s - focus.selectedAt) / NEXT_LEG_S, 0, 1) : 1;
      legs.forEach((leg, k) => {
        const lit = focus.hovered !== null && (leg.from === focus.hovered || leg.from + 1 === focus.hovered);
        const onward = focus.selected !== null && leg.from === focus.selected;
        let drawn = introAlpha > 0 ? THREE.MathUtils.clamp(p - k, 0, 1) : 0;
        let alpha = introAlpha;
        if (onward) [drawn, alpha] = [Math.max(drawn, THREE.MathUtils.smootherstep(nextDraw, 0, 1)), 1];
        if (lit) [drawn, alpha] = [1, 1];
        // ease in and out, except while the run-through is drawing: that pen writes at full strength
        leg.alpha = introAlpha === 1 ? alpha : leg.alpha + (alpha - leg.alpha) * Math.min(1, dt * FADE_RATE);
        leg.drawn = drawn > 0 ? drawn : leg.alpha > 0.01 ? leg.drawn : 0; // keep the shape while fading out
        leg.line.visible = leg.alpha > 0.01 && leg.drawn > 0;
        leg.line.geometry.instanceCount = Math.max(1, Math.round(leg.drawn * ARC_STEPS));
        leg.material.opacity = leg.alpha * leg.style.opacity;
        leg.material.linewidth = lit || onward ? leg.style.width + 1 : leg.style.width;
      });
      beacon?.update(s, animate);
    },
    dispose: () => {
      legs.forEach((l) => {
        l.line.geometry.dispose();
        l.material.dispose();
      });
      beacon?.dispose();
    },
  };
}

/** A beam fading upward from the surface plus two rings rippling out from its foot. */
function buildBeacon(head: THREE.Vector3 | undefined) {
  if (!head) return null;
  const group = new THREE.Group();
  const normal = head.clone().normalize();
  group.position.copy(normal.clone().multiplyScalar(1.002));
  group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);

  const beamGeometry = new THREE.CylinderGeometry(0.003, 0.009, BEAM_HEIGHT, 16, 1, true).translate(0, BEAM_HEIGHT / 2, 0);
  const beamMaterial = new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(ACCENT) }, height: { value: BEAM_HEIGHT } },
    vertexShader: `
      varying float vUp;
      uniform float height;
      void main() {
        vUp = position.y / height;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 color;
      varying float vUp;
      void main() {
        gl_FragColor = vec4(color * 1.6, pow(1.0 - vUp, 1.6) * 0.85);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  group.add(new THREE.Mesh(beamGeometry, beamMaterial));

  // rings lie flat on the surface: the ring geometry faces +z, the group's up is the normal
  const ringGeometry = new THREE.RingGeometry(0.022, 0.028, 48).rotateX(-Math.PI / 2);
  const rings = [0, 0.5].map((phase) => {
    const material = new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(ringGeometry, material);
    group.add(mesh);
    return { mesh, material, phase };
  });

  return {
    group,
    update: (seconds: number, animate: boolean) => {
      for (const r of rings) {
        const t = animate ? (seconds / PULSE_S + r.phase) % 1 : r.phase;
        r.mesh.scale.setScalar(1 + t * 2.6);
        r.material.opacity = animate ? (1 - t) * 0.9 : 0.6 - r.phase * 0.6;
      }
    },
    dispose: () => {
      beamGeometry.dispose();
      beamMaterial.dispose();
      ringGeometry.dispose();
      rings.forEach((r) => r.material.dispose());
    },
  };
}
