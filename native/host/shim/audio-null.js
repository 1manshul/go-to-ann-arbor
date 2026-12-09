// Web Audio with nothing behind it: every node, parameter and buffer the game's audio code builds exists and can be
// scheduled, and no sound is made. Buffers are real (the game fills them with its own synthesis), so that work is
// counted. The native engine replaces this module's nodes one for one (see ../README.md).
const PARAMS = new Set(['gain', 'frequency', 'detune', 'Q', 'playbackRate', 'delayTime', 'pan', 'threshold', 'knee', 'ratio', 'attack', 'release', 'offset',
  'positionX', 'positionY', 'positionZ', 'orientationX', 'orientationY', 'orientationZ', 'forwardX', 'forwardY', 'forwardZ', 'upX', 'upY', 'upZ']);
const METHODS = new Set(['disconnect', 'start', 'stop', 'setPosition', 'setOrientation', 'setPeriodicWave', 'getFloatFrequencyData', 'getByteFrequencyData',
  'getByteTimeDomainData', 'getFloatTimeDomainData', 'getFrequencyResponse', 'addEventListener', 'removeEventListener', 'dispatchEvent', 'setVelocity']);
function param(value = 0) {
  const p = { value, defaultValue: value, minValue: -3.4e38, maxValue: 3.4e38, automationRate: 'a-rate' };
  for (const m of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setTargetAtTime', 'setValueCurveAtTime', 'cancelScheduledValues', 'cancelAndHoldAtTime']) p[m] = () => p;
  return p;
}
function node(ctx, kind, own = {}) {
  const target = { context: ctx, numberOfInputs: 1, numberOfOutputs: 1, channelCount: 2, channelCountMode: 'max', channelInterpretation: 'speakers', __kind: kind, ...own };
  const noop = () => {};
  return new Proxy(target, {
    get(t, k) {
      if (k in t) return t[k];
      if (typeof k !== 'string') return undefined;
      if (k === 'connect') return (to) => to;
      if (PARAMS.has(k)) return (t[k] = param(k === 'gain' || k === 'playbackRate' || k === 'Q' ? 1 : k === 'frequency' ? 440 : 0));
      if (METHODS.has(k)) return noop;
      return undefined;
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}
export class AudioBuffer {
  constructor({ numberOfChannels = 1, length, sampleRate }) {
    this.numberOfChannels = numberOfChannels; this.length = length; this.sampleRate = sampleRate; this.duration = length / sampleRate;
    this._channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  getChannelData(i) { return this._channels[i]; }
  copyToChannel(src, ch, start = 0) { this._channels[ch].set(src.subarray(0, this.length - start), start); }
  copyFromChannel(dst, ch, start = 0) { dst.set(this._channels[ch].subarray(start, start + dst.length)); }
}
export function makeAudioContextClass(now) {
  class BaseAudioContext {
    constructor(options = {}) {
      this.sampleRate = options.sampleRate || 48000; this.state = 'running'; this.baseLatency = 0.01; this.outputLatency = 0.02;
      this._t0 = now(); this.onstatechange = null; this.created = new Map();
      this.destination = node(this, 'destination', { maxChannelCount: 2 });
      this.listener = node(this, 'listener');
      this.audioWorklet = { addModule: () => Promise.reject(new Error('no AudioWorklet here')) };
    }
    get currentTime() { return (now() - this._t0) / 1000; }
    createBuffer(numberOfChannels, length, sampleRate) { return new AudioBuffer({ numberOfChannels, length, sampleRate }); }
    createPeriodicWave() { return {}; }
    decodeAudioData(data, ok, fail) { const b = new AudioBuffer({ numberOfChannels: 2, length: 1, sampleRate: this.sampleRate }); if (ok) ok(b); return Promise.resolve(b); }
    resume() { this.state = 'running'; return Promise.resolve(); } suspend() { this.state = 'suspended'; return Promise.resolve(); } close() { this.state = 'closed'; return Promise.resolve(); }
    addEventListener() {} removeEventListener() {} dispatchEvent() { return true; }
    getOutputTimestamp() { return { contextTime: this.currentTime, performanceTime: now() }; }
    _make(kind, own) { this.created.set(kind, (this.created.get(kind) || 0) + 1); return node(this, kind, own); }
  }
  for (const kind of ['Gain', 'Oscillator', 'BiquadFilter', 'BufferSource', 'Convolver', 'Delay', 'DynamicsCompressor', 'Panner', 'StereoPanner', 'WaveShaper',
    'Analyser', 'ChannelSplitter', 'ChannelMerger', 'ConstantSource', 'IIRFilter', 'MediaElementSource', 'MediaStreamDestination', 'MediaStreamSource', 'ScriptProcessor']) {
    BaseAudioContext.prototype['create' + kind] = function () {
      return this._make(kind, kind === 'Analyser' ? { fftSize: 2048, frequencyBinCount: 1024 } : kind === 'MediaStreamDestination' ? { stream: { getTracks: () => [], getAudioTracks: () => [] } } : {});
    };
  }
  class AudioContext extends BaseAudioContext {}
  class OfflineAudioContext extends BaseAudioContext {
    constructor(a, b, c) { const o = typeof a === 'object' ? a : { numberOfChannels: a, length: b, sampleRate: c }; super(o); this.length = o.length; this._channels = o.numberOfChannels || 1; }
    startRendering() { return Promise.resolve(new AudioBuffer({ numberOfChannels: this._channels, length: this.length, sampleRate: this.sampleRate })); }
  }
  return { AudioContext, OfflineAudioContext, AudioBuffer };
}
