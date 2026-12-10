import * as THREE from 'three/webgpu';

const PICKUP_COLOR = 0xffd84a;
const DROPOFF_COLOR = 0x5fd0ff;
const SURFACE_OFFSET = 0.075;

// One reusable ground marker shows the exact extent of the active stop's arrival radius. Its depth test keeps it on
// the visible road surface instead of drawing it through buildings or an overpass.
export function createDeliveryStopMarker() {
  const group = new THREE.Group();
  group.name = 'DeliveryStopMarker';
  group.visible = false;

  const material = (color, opacity, additive = true) => new THREE.MeshBasicNodeMaterial({
    color,
    transparent: true,
    opacity,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    toneMapped: false
  });
  const zoneMaterial = material(PICKUP_COLOR, 0.9, false);
  const glowMaterial = material(PICKUP_COLOR, 0.1);
  const centerMaterial = material(PICKUP_COLOR, 0.75);
  const coreMaterial = material(0xffffff, 0.9);

  const zone = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 128).rotateX(-Math.PI / 2), zoneMaterial);
  zone.name = 'DeliveryArrivalRadius';
  zone.renderOrder = 4;
  zone.castShadow = false;
  zone.receiveShadow = false;
  group.add(zone);

  const glow = new THREE.Mesh(new THREE.CircleGeometry(1, 64).rotateX(-Math.PI / 2), glowMaterial);
  glow.name = 'DeliveryStopGlow';
  glow.scale.set(7, 1, 7);
  glow.renderOrder = 3;
  glow.castShadow = false;
  glow.receiveShadow = false;
  group.add(glow);

  const center = new THREE.Mesh(new THREE.RingGeometry(1.45, 1.8, 48).rotateX(-Math.PI / 2), centerMaterial);
  center.name = 'DeliveryStopCenter';
  center.renderOrder = 5;
  group.add(center);

  const core = new THREE.Mesh(new THREE.CircleGeometry(0.72, 32).rotateX(-Math.PI / 2), coreMaterial);
  core.name = 'DeliveryStopCore';
  core.renderOrder = 6;
  group.add(core);

  let currentKey = '';
  function clear() {
    currentKey = '';
    group.visible = false;
  }

  function update(destination, surfaceY, visible = true) {
    if (!destination || ![destination.x, destination.z, destination.radius, surfaceY].every(Number.isFinite)
      || destination.radius <= 0) {
      clear();
      return;
    }

    const key = `${destination.kind}|${destination.x}|${destination.z}|${destination.radius}`;
    if (key !== currentKey) {
      currentKey = key;
      group.position.set(destination.x, surfaceY + SURFACE_OFFSET, destination.z);
      zone.scale.set(destination.radius, 1, destination.radius);
      const color = destination.kind === 'pickup' ? PICKUP_COLOR : DROPOFF_COLOR;
      zoneMaterial.color.setHex(color);
      glowMaterial.color.setHex(color);
      centerMaterial.color.setHex(color);
    }
    group.visible = Boolean(visible);
  }

  function dispose() {
    group.removeFromParent();
    for (const child of group.children) {
      child.geometry?.dispose();
      child.material?.dispose();
    }
    group.clear();
    currentKey = '';
  }

  return { group, update, clear, dispose };
}
