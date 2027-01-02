// scene.js — the View: the only code (with the rest of js/view) allowed to import three.
// Slice 3: the home runway, a box plane and a cockpit camera riding in it.
// Slice 9: hills, landmarks, clouds, sea, the sky dome with the moving sun, and quality
// tiers picked from the first seconds of frame times (quality.js).
// #69: the vehicle's modelId picks its mesh and camera, and what is drawn comes from
// buildStage (stage.js): water at the water level, and the harbor for the ship.
// #107: the camera is no longer a child of the vehicle: each frame it is set from the frame's
// camera pose (the view on screen; the cockpit pose is exactly the old riding camera).
// Map look G1 (#233): the ground map's anisotropy is capped by the device, and the test hook
// reads the ground drawn (ground()) and canvas pixels (readPixels).
//
// Sim axes are x east, y up, z north; three.js draws them as (x, y, -z) so that
// "north" is the camera's default forward (-z) and east is on the right.

import * as THREE from 'three';
import { DT, lerpState } from '../core/clock.js';
import { MEASURE_MS, TIERS, chooseTier } from './quality.js';
import { buildSky } from './sky.js';
import { buildStage } from './stage.js';

/** @typedef {import('../../types/view.js').View} View */
/** @typedef {import('../../types/contracts.js').Tier} Tier */

/**
 * @param {Tier} tier
 * @returns {number}
 */
function pixelRatioFor(tier) {
  return Math.min(globalThis.devicePixelRatio || 1, TIERS[tier].maxPixelRatio);
}

/** The lowest the sun lights the ground from, so the ground stays readable at dusk. */
const MIN_LIGHT_Y = 0.25;

/** @returns {View} */
export function createView() {
  /** @type {THREE.WebGLRenderer | null} */
  let renderer = null;
  /** @type {HTMLCanvasElement | null} */
  let canvasEl = null;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 30000);
  const vehicle = new THREE.Group();
  vehicle.rotation.order = 'YXZ'; // heading, then pitch, then bank
  const hemi = new THREE.HemisphereLight(0xffffff, 0x5a8f4a, 1);
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  const fog = new THREE.Fog(0xffffff, TIERS.high.fogNear, TIERS.high.fogFar);
  const bg = new THREE.Color();
  const sky = buildSky();
  const eye = new THREE.Vector3();
  /** @type {import('./stage.js').Stage | null} */
  let stage = null;
  let width = 0;
  let height = 0;
  // Auto tier: frame times over the first MEASURE_MS, unless setTier was called first.
  /** @type {number[]} */
  const frameTimes = [];
  /** @type {number | null} */
  let measureStart = null;
  /** @type {number | null} */
  let lastFrame = null;
  let tierLocked = false;

  /** @param {Tier} t */
  function applyTier(t) {
    const cfg = TIERS[t];
    renderer?.setPixelRatio(pixelRatioFor(t));
    stage?.setTier(t);
    fog.near = cfg.fogNear;
    fog.far = cfg.fogFar;
    width = 0; // force a resize at the new ratio
  }

  /** Records one frame time; after MEASURE_MS picks the tier once. */
  function measure() {
    if (tierLocked) return;
    const now = globalThis.performance.now();
    measureStart ??= now;
    if (lastFrame !== null) frameTimes.push(now - lastFrame);
    lastFrame = now;
    if (now - measureStart >= MEASURE_MS) {
      tierLocked = true;
      applyTier(chooseTier(frameTimes));
    }
  }

  function fitToCanvas() {
    if (!renderer || !canvasEl) return;
    const w = canvasEl.clientWidth;
    const h = canvasEl.clientHeight;
    if (w === width && h === height) return;
    width = w;
    height = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(h, 1);
    camera.updateProjectionMatrix();
  }

  return {
    init(canvas, world, modelId) {
      canvasEl = canvas;
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
      renderer.setPixelRatio(pixelRatioFor('high'));
      scene.fog = fog;
      scene.background = bg;
      stage = buildStage(world, modelId, renderer.capabilities.getMaxAnisotropy()); // throws on a modelId with no mesh
      stage.setTier('high'); // until measuring (or ?tier=) picks one
      scene.add(sky.object, hemi, sun, ...stage.objects);
      vehicle.add(stage.vehicle);
      scene.add(vehicle);
      fitToCanvas();
    },

    render(frame, alpha) {
      if (!renderer) return;
      measure();
      fitToCanvas();
      const light = frame.sky;
      bg.setHex(light.skyHorizon);
      fog.color.setHex(light.skyHorizon);
      hemi.color.setHex(light.skyHorizon); // the bright part of the sky lights the ground
      hemi.intensity = 1.5 * light.ambient + 0.5;
      sun.color.setHex(light.sunColor);
      sun.intensity = 2 * light.sunIntensity;
      sun.position.set(light.sunDir.x, Math.max(light.sunDir.y, MIN_LIGHT_Y), -light.sunDir.z);

      if (stage) stage.glidePath.visible = frame.glidePath;
      const s = lerpState(frame.prev, frame.vehicle, alpha);
      vehicle.position.set(s.pos.x, s.pos.y, -s.pos.z);
      vehicle.rotation.set(s.pitch, -s.heading, -s.bank);
      vehicle.updateMatrixWorld();
      const p = frame.camera;
      camera.position.set(p.pos.x, p.pos.y, -p.pos.z);
      camera.up.set(p.up.x, p.up.y, -p.up.z);
      camera.lookAt(p.target.x, p.target.y, -p.target.z);
      camera.updateMatrixWorld();
      sky.update(light, camera.getWorldPosition(eye));
      stage?.water.update(s.tick * DT, eye);
      stage?.updateGround(eye);
      renderer.render(scene, camera);
    },

    renderedCamera() {
      if (!renderer) return null;
      return { projection: [...camera.projectionMatrix.elements], worldInverse: [...camera.matrixWorldInverse.elements] };
    },

    readPixels(x, y, w, h) {
      if (!renderer) return [];
      // Draw the last frame again and read it in the same task, before the browser can clear
      // the drawing buffer. GL counts rows from the bottom; the block comes back top row first.
      renderer.render(scene, camera);
      const gl = renderer.getContext();
      const buf = new Uint8Array(w * h * 4);
      gl.readPixels(x, gl.drawingBufferHeight - y - h, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      /** @type {number[]} */
      const out = [];
      for (let row = h - 1; row >= 0; row--) {
        for (let i = row * w * 4; i < (row + 1) * w * 4; i++) out.push(/** @type {number} */ (buf[i]));
      }
      return out;
    },

    ground() {
      return stage?.ground() ?? null;
    },

    patches() {
      return stage?.patches() ?? null;
    },

    setTier(t) {
      tierLocked = true; // an explicit tier (the ?tier= flag) wins over measuring
      applyTier(t);
    },

    dispose() {
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
            if (m instanceof THREE.MeshLambertMaterial) m.map?.dispose(); // the ground map
            m.dispose();
          }
        }
      });
      renderer?.dispose();
      renderer = null;
    },
  };
}
