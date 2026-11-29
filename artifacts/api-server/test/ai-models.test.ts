import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AI_ROLES, DEFAULT_AI_MODELS, currentModelMap, isRetiredModel, modelFor, setAdminModelOverrides } from '../src/config/ai-models.js';
import { buildOmniRequest, omniClipSeconds } from '../src/lib/omni-video.js';
import { buildTtsRequest, ttsTranscript } from '../src/lib/voiceover.js';
import { interactionOutput } from '../src/lib/gemini-rest.js';

test('shut-down and legacy models are recognised as retired', () => {
  for (const id of ['veo-3.1-generate-preview', 'veo-3.1-fast-generate-preview', 'veo-3.1-lite-generate-preview', 'gemini-3.1-flash-tts-preview', 'imagen-4.0-generate', 'gemini-2.0-flash', 'gemini-3-pro-preview', 'gemini-omni-flash-preview']) {
    assert.equal(isRetiredModel(id), true, id);
  }
  for (const id of Object.values(DEFAULT_AI_MODELS)) assert.equal(isRetiredModel(id), false, id);
});

test('an old server env that still pins Veo or the TTS preview falls back to the current models', () => {
  const env = { GEMINI_VIDEO_MODEL: 'veo-3.1-fast-generate-preview', GEMINI_TTS_MODEL: 'gemini-3.1-flash-tts-preview', GEMINI_STORYBOARD_MODEL: '' };
  assert.equal(modelFor('video', env), 'gemini-omni-1.1-flash');
  assert.equal(modelFor('tts', env), 'gemini-3.8-flash-tts');
  assert.equal(modelFor('planner', env), DEFAULT_AI_MODELS.planner);
});

test('a valid env pin is honoured, and admin overrides win over env without a deploy', () => {
  const env = { GEMINI_CHAT_MODEL: 'gemini-3.6-flash' };
  assert.equal(modelFor('chat', env), 'gemini-3.6-flash');
  setAdminModelOverrides({ chat: 'gemini-3.8-flash', video: 'veo-3.1-generate-preview', pro: 'bad id with spaces' });
  try {
    assert.equal(modelFor('chat', env), 'gemini-3.8-flash');
    assert.equal(modelFor('video', {}), 'gemini-omni-1.1-flash', 'retired admin override is ignored');
    assert.equal(modelFor('pro', {}), DEFAULT_AI_MODELS.pro, 'invalid admin override is ignored');
  } finally {
    setAdminModelOverrides({});
  }
});

test('every role resolves to a model', () => {
  const map = currentModelMap({});
  assert.deepEqual(Object.keys(map).sort(), [...AI_ROLES].sort());
});

test('Omni request: text-to-video when there is no image, aspect and resolution are passed through', () => {
  const body = buildOmniRequest({ prompt: 'A coffee shop at dawn', aspectRatio: '9:16', resolution: '1080p', seconds: 8, model: 'gemini-omni-1.1-flash' });
  assert.equal(body.model, 'gemini-omni-1.1-flash');
  assert.equal(typeof body.input, 'string');
  assert.match(String(body.input), /8-second shot/);
  assert.deepEqual(body.response_format, { type: 'video', aspect_ratio: '9:16', resolution: '1080p' });
  assert.deepEqual(body.generation_config, { video_config: { task: 'text_to_video' } });
});

test('Omni request: one first-frame image, or up to three reference images', () => {
  const img = Buffer.from([0xff, 0xd8, 0xff]);
  const first = buildOmniRequest({ prompt: 'p', aspectRatio: '16:9', resolution: '1080p', images: [img, img], imageMode: 'first_frame' });
  const parts = first.input as Array<{ type: string; mime_type?: string; data?: string }>;
  assert.equal(parts.filter((part) => part.type === 'image').length, 1);
  assert.equal(parts[1].mime_type, 'image/jpeg');
  assert.equal(parts[1].data, img.toString('base64'));
  assert.deepEqual(first.generation_config, { video_config: { task: 'image_to_video' } });
  const refs = buildOmniRequest({ prompt: 'p', aspectRatio: '16:9', resolution: '4k', images: [img, img, img, img], imageMode: 'reference' });
  assert.equal((refs.input as unknown[]).length, 4, 'text + three images');
  assert.deepEqual(refs.generation_config, { video_config: { task: 'reference_to_video' } });
});

test('Omni clips are 3 to 10 seconds', () => {
  assert.equal(omniClipSeconds(1), 3);
  assert.equal(omniClipSeconds(8), 8);
  assert.equal(omniClipSeconds(25), 10);
  assert.equal(omniClipSeconds(undefined), 8);
});

test('3.8 TTS request carries only the transcript as text; delivery goes in speech_metadata', () => {
  const body = buildTtsRequest('Fresh shoes for every step.', undefined, 'gemini-3.8-flash-tts', 'Kore');
  const input = body.input as Array<{ type: string; content: Array<{ type: string; text: string; annotations: Array<{ type: string; style: string }> }> }>;
  assert.equal(input[0].type, 'user_input');
  assert.equal(input[0].content[0].text, 'Fresh shoes for every step.');
  assert.equal(input[0].content[0].annotations[0].type, 'speech_metadata');
  assert.ok(input[0].content[0].annotations[0].style.length > 0);
  assert.deepEqual(body.response_format, { type: 'audio', mime_type: 'audio/l16', sample_rate: 24000 });
  assert.deepEqual(body.generation_config, { speech_config: [{ voice: 'Kore' }] });
  assert.doesNotMatch(JSON.stringify(input), /TRANSCRIPT|Read the following/);
});

test('dialogue speaker labels are not spoken', () => {
  assert.equal(ttsTranscript('Friend 1: Hi there\nFriend 2: Hello!'), 'Hi there\nHello!');
  assert.equal(ttsTranscript('صديق: مرحبا'), 'مرحبا');
});

test('the last video or audio output is read from raw REST steps', () => {
  const out = interactionOutput({ id: 'v1_x', steps: [
    { type: 'user_input', content: [{ type: 'text', text: 'hi' }] },
    { type: 'thought', content: [] },
    { type: 'model_output', content: [{ type: 'video', mime_type: 'video/mp4', data: 'AAAA' }] },
  ] }, 'video');
  assert.equal(out?.data, 'AAAA');
  assert.equal(interactionOutput({ id: 'x', steps: [] }, 'audio'), null);
});
