// The sun's far shadow cascade drawn every other frame (lighting.js). Drawing the shadow map was about a third of a
// frame's draws (~410 at street level, ~240 of them in the far cascade: it reaches out to 200 m and holds every tree,
// house and stand-in there), and the far cascade only shades what's beyond ~50 m, at ~32 cm a texel.
//
// A frame that skips it keeps the far tile as it was drawn, with the camera and matrix it was drawn with, so what
// stands still there is shadowed exactly as before; what moves (a car beyond 50 m) has its shadow one frame behind,
// under a texel at driving speed. The far cascade is fitted 3% wider than it needs to be (its texels 3% bigger), and 10 m
// deeper each way, so the one it kept still covers the view after a frame of moving or turning; when it wouldn't (a fast turn, a climb, the
// sun moving, the size of the map changing, a frame without shadows between), the frame draws it after all. Never two
// frames running without it.
//
// (WebGL only: it clears the near tile alone through three's WebGL state.) Wraps SunShadowNode's own renderShadow (three/addons/lights/SunShadowNode.js), whose steps it repeats.
import * as THREE from 'three/webgpu';
import { SunShadowNode } from 'three/addons/lights/SunShadowNode.js';

const PAD = 1.03; // the far cascade's radius over what its view slice needs
const DEPTH_PAD = 10; // and metres more of depth towards the sun and away from it
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();

// the far cascade camera's fit, in the light's space: centre, radius, depth range
function fitOf(cam, out = {}) {
  _q.copy(cam.quaternion).invert();
  _v.copy(cam.position).applyQuaternion(_q);
  out.x = _v.x; out.y = _v.y; out.z = _v.z;
  out.r = cam.right;
  out.near = cam.near; out.far = cam.far;
  out.q = (out.q || new THREE.Quaternion()).copy(cam.quaternion);
  return out;
}

// widen the far cascade by PAD and snap its centre again to its own (now wider) texels, so it doesn't shimmer
function pad(shadow, cam, resolution) {
  const r = cam.right * PAD;
  const texel = (2 * r) / resolution;
  _q.copy(cam.quaternion).invert();
  _v.copy(cam.position).applyQuaternion(_q);
  _v.x = Math.round(_v.x / texel) * texel;
  _v.y = Math.round(_v.y / texel) * texel;
  _v.z += DEPTH_PAD;
  cam.far += 2 * DEPTH_PAD;
  cam.position.copy(_v.applyQuaternion(cam.quaternion));
  cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r;
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
  shadow._updateMatrix(cam, shadow._matrices[1], shadow._frustums[1], shadow._viewports[1]);
}

function keep(cam, shadow) {
  return { position: cam.position.clone(), quaternion: cam.quaternion.clone(), r: cam.right, near: cam.near, far: cam.far,
    matrix: shadow._matrices[1].clone(), fit: fitOf(cam) };
}

function restore(cam, shadow, kept) {
  cam.position.copy(kept.position);
  cam.quaternion.copy(kept.quaternion);
  cam.left = -kept.r; cam.right = kept.r; cam.top = kept.r; cam.bottom = -kept.r;
  cam.near = kept.near; cam.far = kept.far;
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
  shadow._updateMatrix(cam, shadow._matrices[1], shadow._frustums[1], shadow._viewports[1]);
}

// whether the kept far cascade still holds the one this frame needs: the same sun, and the new slice's sphere and
// depth range inside the kept ones
function covers(kept, now) {
  if (Math.abs(kept.q.dot(now.q)) < 0.9999999) return false;
  const dx = now.x - kept.x, dy = now.y - kept.y;
  if (Math.hypot(dx, dy) + now.r > kept.r) return false;
  // (the camera looks down its -z: it holds light-space z from z - far to z - near)
  return now.z - now.far >= kept.z - kept.far - 1e-3 && now.z - now.near <= kept.z - kept.near + 1e-3;
}

// what the sun's shadow map was last drawn with (its material, standing in for every object's, its target and near
// cascade's camera), for compiling an object's shadow shader ahead of the frame that first draws it (main.js warmQueued)
let lastPass = null;
export const sunShadowPass = () => lastPass;

export function installShadowCadence() {
  const proto = SunShadowNode.prototype;
  if (proto.renderShadow.cadence) return;
  const own = proto.renderShadow;
  proto.renderShadow = function (frame) {
    const { shadow, shadowMap, light } = this;
    const { renderer, scene, camera } = frame;
    if (lastPass?.material !== scene.overrideMaterial || lastPass.target !== shadowMap) lastPass = { material: scene.overrideMaterial, target: shadowMap, camera: shadow.getCamera?.(0) || shadow.camera };
    if (shadow.getViewportCount() !== 2 || !shadow._updateMatrix) return own.call(this, frame);
    const st = this._cadence || (this._cadence = { kept: null, skipped: true, size: 0, fresh: {} });

    shadow.updateMatrices(light, camera);
    const tileWidth = shadow.mapSize.width;
    const tileHeight = shadow.mapSize.height;
    const frameExtents = shadow.getFrameExtents();
    const width = tileWidth * frameExtents.x;
    const height = tileHeight * frameExtents.y;
    const far = shadow.getCamera(1);
    const vp = shadow.getViewport(1);
    const resolution = Math.min(tileWidth * vp.z, tileHeight * vp.w);
    const fresh = fitOf(far, st.fresh);
    const tileClear = !!(renderer.backend.state?.scissor && renderer.backend.state.setScissorTest);
    const skip = tileClear && !st.skipped && st.kept !== null && st.frame === frame.frameId - 1 && st.size === width * 65536 + height && covers(st.kept.fit, fresh);
    if (skip) restore(far, shadow, st.kept);
    else {
      pad(shadow, far, resolution);
      st.kept = keep(far, shadow);
      st.size = width * 65536 + height;
    }
    st.skipped = skip;
    st.frame = frame.frameId;

    shadowMap.setSize(width, height);
    this._atlasSize.set(width, height);
    const currentSceneName = scene.name;
    scene.name = `Shadow Map [ ${light.name || 'ID: ' + light.id} ]`;
    renderer.autoClear = false;
    if (skip) {
      // only the near tile cleared: the far one keeps what it holds
      // (through three's own GL state, so its cache stays true and nothing asks the GPU process for its state)
      const state = renderer.backend.state;
      {
        const had = state.enabled?.[renderer.backend.gl.SCISSOR_TEST] === true;
        const box = state.currentScissor.clone();
        state.setScissorTest(true);
        state.scissor(0, 0, tileWidth, height);
        renderer.clear();
        state.scissor(box.x, box.y, box.z, box.w);
        if (!had) state.setScissorTest(false);
      }
    } else renderer.clear();
    for (let i = 0; i < 2; i++) {
      if (i === 1 && skip) continue;
      const viewport = shadow.getViewport(i);
      shadowMap.viewport.set(tileWidth * viewport.x, shadowMap.height - tileHeight * (viewport.y + viewport.w), tileWidth * viewport.z, tileHeight * viewport.w);
      renderer.render(scene, shadow.getCamera(i));
    }
    scene.name = currentSceneName;
  };
  proto.renderShadow.cadence = true;
}
