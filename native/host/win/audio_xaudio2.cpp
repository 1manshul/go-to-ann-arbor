// Sound out through XAudio2 (the same on Windows and Xbox): one source voice fed blocks of interleaved stereo float
// samples. The Web Audio graph itself is mixed on the JavaScript side's native engine (see ../README.md: LabSound is
// the plan) and arrives here as PCM: __native.audioOpen(sampleRate), __native.audioQueued() -> blocks waiting,
// __native.audioSubmit(Float32Array). NOT YET COMPILED: written on a Mac with no Windows toolchain to hand.
#include <xaudio2.h>
#include <vector>
#include <mutex>
extern "C" {
#include "quickjs.h"
}

static IXAudio2 *engine; static IXAudio2MasteringVoice *master; static IXAudio2SourceVoice *voice;
static std::mutex lock; static std::vector<float *> playing;
struct Callback : IXAudio2VoiceCallback {
    void STDMETHODCALLTYPE OnBufferEnd(void *context) override { delete[] static_cast<float *>(context); }
    void STDMETHODCALLTYPE OnVoiceProcessingPassStart(UINT32) override {} void STDMETHODCALLTYPE OnVoiceProcessingPassEnd() override {}
    void STDMETHODCALLTYPE OnStreamEnd() override {} void STDMETHODCALLTYPE OnBufferStart(void *) override {}
    void STDMETHODCALLTYPE OnLoopEnd(void *) override {} void STDMETHODCALLTYPE OnVoiceError(void *, HRESULT) override {}
} callback;

static JSValue audio_open(JSContext *ctx, JSValueConst, int, JSValueConst *argv) {
    uint32_t rate = 48000; JS_ToUint32(ctx, &rate, argv[0]);
    if (voice) return JS_TRUE;
    if (FAILED(XAudio2Create(&engine, 0, XAUDIO2_DEFAULT_PROCESSOR)) || FAILED(engine->CreateMasteringVoice(&master))) return JS_FALSE;
    WAVEFORMATEX f = {}; f.wFormatTag = WAVE_FORMAT_IEEE_FLOAT; f.nChannels = 2; f.nSamplesPerSec = rate; f.wBitsPerSample = 32;
    f.nBlockAlign = 8; f.nAvgBytesPerSec = rate * 8;
    if (FAILED(engine->CreateSourceVoice(&voice, &f, 0, XAUDIO2_DEFAULT_FREQ_RATIO, &callback))) return JS_FALSE;
    voice->Start();
    return JS_TRUE;
}
static JSValue audio_queued(JSContext *ctx, JSValueConst, int, JSValueConst *) {
    XAUDIO2_VOICE_STATE s = {}; if (voice) voice->GetState(&s, XAUDIO2_VOICE_NOSAMPLESPLAYED);
    return JS_NewUint32(ctx, s.BuffersQueued);
}
static JSValue audio_submit(JSContext *ctx, JSValueConst, int, JSValueConst *argv) {
    size_t off, len, bpe; JSValue ab = JS_GetTypedArrayBuffer(ctx, argv[0], &off, &len, &bpe);
    if (JS_IsException(ab) || !voice) return JS_FALSE;
    size_t size; uint8_t *p = JS_GetArrayBuffer(ctx, &size, ab); JS_FreeValue(ctx, ab);
    if (!p || bpe != 4) return JS_FALSE;
    float *copy = new float[len / 4]; memcpy(copy, p + off, len);
    XAUDIO2_BUFFER b = {}; b.AudioBytes = (UINT32)len; b.pAudioData = reinterpret_cast<const BYTE *>(copy); b.pContext = copy;
    return JS_NewBool(ctx, SUCCEEDED(voice->SubmitSourceBuffer(&b)));
}
extern "C" void audio_bind(JSContext *ctx, JSValue native) {
    JS_SetPropertyStr(ctx, native, "audioOpen", JS_NewCFunction(ctx, audio_open, "audioOpen", 1));
    JS_SetPropertyStr(ctx, native, "audioQueued", JS_NewCFunction(ctx, audio_queued, "audioQueued", 0));
    JS_SetPropertyStr(ctx, native, "audioSubmit", JS_NewCFunction(ctx, audio_submit, "audioSubmit", 1));
}
