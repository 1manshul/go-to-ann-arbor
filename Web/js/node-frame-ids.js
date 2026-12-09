// Lamp: three.js asks, for every object it draws, whether each of the object's render-wide values (the camera, the
// city's uniforms, the sun and sky's light) has been worked out yet this render, and looks the answer up in a WeakMap
// each time: about 20,000 lookups a frame here, to work out a few hundred values once each. When a value's node is its
// own reference (all of them here) the render it was last worked out for is kept on the node itself instead. The same
// values, worked out at the same moments.
//
// Wraps NodeFrame's own updateNode and updateBeforeNode (three/three.webgpu.js), whose steps it repeats for that case
// and leaves everything else to.
const RENDER = 'render';

export function installNodeFrameIds(renderer) {
  const proto = Object.getPrototypeOf(renderer._nodes.nodeFrame);
  if (proto.updateNode.lampIds) return;
  const updateNode = proto.updateNode;
  proto.updateNode = function (node) {
    if (node.getUpdateType(this) === RENDER && node.updateReference(this) === node) {
      if (node._lampRenderFrame === this && node._lampRenderId === this.renderId) return;
      if (node.update(this) !== false) {
        node._lampRenderFrame = this;
        node._lampRenderId = this.renderId;
      }
      return;
    }
    return updateNode.call(this, node);
  };
  proto.updateNode.lampIds = true;
  const updateBeforeNode = proto.updateBeforeNode;
  proto.updateBeforeNode = function (node) {
    if (node.getUpdateBeforeType(this) === RENDER && node.updateReference(this) === node) {
      if (node._lampBeforeFrame === this && node._lampBeforeId === this.renderId) return;
      const frame = node._lampBeforeFrame, id = node._lampBeforeId;
      node._lampBeforeFrame = this;
      node._lampBeforeId = this.renderId;
      if (node.updateBefore(this) === false) {
        node._lampBeforeFrame = frame;
        node._lampBeforeId = id;
      }
      return;
    }
    return updateBeforeNode.call(this, node);
  };
}
