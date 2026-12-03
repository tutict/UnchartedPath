import { writeFile } from 'node:fs/promises';

export async function prepareGameRecording(page, epoch) {
  await page.addInitScript(({ epoch }) => {
    window.gameRecording = { epoch, events: [], audioStart: null, chunks: [] };
    const nativeConnect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (target, ...args) {
      const result = nativeConnect.call(this, target, ...args);
      if (target === this.context.destination && !window.gameRecording.recorder) {
        const destination = this.context.createMediaStreamDestination();
        nativeConnect.call(this, destination);
        const recorder = new MediaRecorder(destination.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 128000 });
        recorder.ondataavailable = event => { if (event.data.size) window.gameRecording.chunks.push(event.data); };
        window.gameRecording.recorder = recorder;
        window.gameRecording.audioStart = (Date.now() - epoch) / 1000;
        recorder.start(1000);
      }
      return result;
    };
    const previous = {};
    const visible = selector => !!document.querySelector(selector)?.getClientRects().length;
    setInterval(() => {
      const root = document.querySelector('[data-game-root]');
      if (!root) return;
      const state = {
        chapter: root.dataset.chapter, wallHits: root.dataset.wallHits,
        bossPhase: root.dataset.bossPhase, rescued: root.dataset.rescued,
        interlude: visible('[data-interlude-overlay]'),
        finale: visible('[data-finale-overlay]'), result: visible('[data-result-overlay]'),
      };
      for (const [kind, value] of Object.entries(state)) if (value !== undefined && previous[kind] !== value) {
        window.gameRecording.events.push({ kind, value, time: (Date.now() - epoch) / 1000 }); previous[kind] = value;
      }
    }, 40);
  }, { epoch });
}

export async function finishGameRecording(page, out, chapterTimes) {
  const data = await page.evaluate(async () => {
    const record = window.gameRecording;
    if (!record.recorder) throw new Error('No game audio recorder was created');
    await new Promise(resolve => { record.recorder.onstop = resolve; record.recorder.stop(); });
    const blob = new Blob(record.chunks, { type: 'audio/webm' });
    const base64 = await new Promise(resolve => { const reader = new FileReader(); reader.onload = () => resolve(reader.result.split(',')[1]); reader.readAsDataURL(blob); });
    return { audio: base64, audioStart: record.audioStart, events: record.events, elapsed: (Date.now() - record.epoch) / 1000 };
  });
  await writeFile(`${out}/game-audio.webm`, Buffer.from(data.audio, 'base64'));
  delete data.audio;
  await writeFile(`${out}/recording.json`, JSON.stringify({ ...data, chapterTimes }, null, 2));
}
