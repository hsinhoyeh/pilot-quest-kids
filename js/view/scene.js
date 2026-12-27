// scene.js — the View: the only code (with the rest of js/view) allowed to import three.
// Slice 3: flat terrain, the home runway, a box plane and a cockpit camera riding in it.
// Sky, clouds, landmarks and quality tiers are slice 9.
//
// Sim axes are x east, y up, z north; three.js draws them as (x, y, -z) so that
// "north" is the camera's default forward (-z) and east is on the right.

import * as THREE from 'three';
import { lerpState } from '../core/clock.js';
import { RUNWAY } from '../world/terrain.js';
import { COCKPIT_EYE, buildAircraftMesh } from './aircraft-mesh.js';
import { buildGlidePathMarker, buildRunwayOutline } from './landing-aids.js';
import { buildRunwayMesh, buildTerrainMesh } from './terrain-mesh.js';

/** @typedef {import('../../types/view.js').View} View */
/** @typedef {import('../../types/contracts.js').Tier} Tier */

/**
 * @param {Tier} tier
 * @returns {number}
 */
function pixelRatioFor(tier) {
  return tier === 'low' ? 1 : Math.min(globalThis.devicePixelRatio || 1, 1.5);
}

/** @returns {View} */
export function createView() {
  /** @type {THREE.WebGLRenderer | null} */
  let renderer = null;
  /** @type {HTMLCanvasElement | null} */
  let canvasEl = null;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 30000);
  const aircraft = new THREE.Group();
  aircraft.rotation.order = 'YXZ'; // heading, then pitch, then bank
  const hemi = new THREE.HemisphereLight(0xffffff, 0x5a8f4a, 1);
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  const fog = new THREE.Fog(0xffffff, 2500, 16000);
  const bg = new THREE.Color();
  let width = 0;
  let height = 0;
  /** @type {THREE.Object3D | null} */
  let glidePath = null;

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
      void modelId; // one aircraft model so far; the registry's modelId picks it later
      canvasEl = canvas;
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
      renderer.setPixelRatio(pixelRatioFor('high'));
      scene.fog = fog;
      scene.background = bg;
      scene.add(hemi, sun, buildTerrainMesh(world), buildRunwayMesh(RUNWAY));
      glidePath = buildGlidePathMarker(world);
      scene.add(buildRunwayOutline(RUNWAY), glidePath);
      aircraft.add(buildAircraftMesh());
      camera.position.set(COCKPIT_EYE.x, COCKPIT_EYE.y, COCKPIT_EYE.z);
      aircraft.add(camera);
      scene.add(aircraft);
      fitToCanvas();
    },

    render(frame, alpha) {
      if (!renderer) return;
      fitToCanvas();
      const { sky } = frame;
      bg.setHex(sky.skyHorizon);
      fog.color.setHex(sky.skyHorizon);
      hemi.color.setHex(sky.skyTop);
      hemi.intensity = 1.5 * sky.ambient + 0.5;
      sun.color.setHex(sky.sunColor);
      sun.intensity = 2 * sky.sunIntensity;
      sun.position.set(sky.sunDir.x, sky.sunDir.y, -sky.sunDir.z);

      if (glidePath) glidePath.visible = frame.glidePath;
      const s = lerpState(frame.prev, frame.vehicle, alpha);
      aircraft.position.set(s.pos.x, s.pos.y, -s.pos.z);
      aircraft.rotation.set(s.pitch, -s.heading, -s.bank);
      renderer.render(scene, camera);
    },

    setTier(t) {
      renderer?.setPixelRatio(pixelRatioFor(t));
      width = 0; // force a resize at the new ratio
    },

    dispose() {
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose();
        }
      });
      renderer?.dispose();
      renderer = null;
    },
  };
}
