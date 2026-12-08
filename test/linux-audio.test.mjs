import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { create } = createRequire(import.meta.url)('../electron/linux-audio.cjs');

function fakePactl(initialSinks = '', initialSources = '') {
  const calls = []; let n = 500;
  const st = { sinks: initialSinks, sources: initialSources };
  const run = async (a) => {
    calls.push(a.join(' '));
    if (a[0] === 'list') return a[2] === 'sinks' ? st.sinks : st.sources;
    if (a[0] === 'load-module') {
      if (a[1] === 'module-null-sink') st.sinks += '\n9\tmicdeck_out\tmodule-null-sink.c';
      else st.sources += '\n9\tmicdeck_mic\tmodule-remap-source.c';
      return String(n++) + '\n';
    }
  };
  const unloaded = []; const runSync = (a) => unloaded.push(a[1]);
  return { run, runSync, calls, unloaded };
}

test('linux: sanal hoparlör ve mikrofon oluşturulur, çıkışta kaldırılır', async () => {
  const f = fakePactl('1\talsa_output.pci\tmodule-alsa-card.c', '1\talsa_input.pci');
  const m = create(f.run, f.runSync);
  assert.equal(await m.ensure(), true);
  assert.ok(f.calls.some((c) => c.startsWith('load-module module-null-sink sink_name=micdeck_out')));
  assert.ok(f.calls.some((c) => c.includes('master=micdeck_out.monitor source_name=micdeck_mic')));
  assert.deepEqual(m.modules, ['500', '501']);
  // PulseAudio modül argümanı: boşluklu değer tırnakla başlamalı, yoksa "Module initialization failed"
  assert.ok(f.calls.some((c) => c.includes(`sink_properties="device.description='MicDeck Output'"`)));
  assert.ok(f.calls.some((c) => c.includes(`source_properties="device.description='MicDeck Microphone'"`)));
  await m.ensure(); // ikinci kez: zaten var, tekrar yüklemez
  assert.equal(f.calls.filter((c) => c.startsWith('load-module')).length, 2);
  m.remove();
  assert.deepEqual(f.unloaded, ['501', '500']);
});

test('linux: aygıtlar zaten varsa dokunmaz; pactl yoksa sessizce vazgeçer', async () => {
  const f = fakePactl('3\tmicdeck_out', '4\tmicdeck_mic');
  const m = create(f.run, f.runSync);
  await m.ensure(); m.remove();
  assert.equal(f.calls.filter((c) => c.startsWith('load-module')).length, 0);
  assert.deepEqual(f.unloaded, []);
  assert.equal(await create(async () => null, () => {}).ensure(), false);
});
