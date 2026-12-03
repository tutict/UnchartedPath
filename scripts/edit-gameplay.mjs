import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
const out = resolve('output/gameplay-video');
const video = resolve(out, 'full-gameplay.webm'), audio = resolve(out, 'game-audio.webm');
const metadata = JSON.parse(await readFile(resolve(out, 'recording.json'), 'utf8'));

async function run(args, expected = 0) {
  const child = spawn(ffmpeg, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '', stderr = '';
  child.stdout.on('data', data => { stdout += data; });
  child.stderr.on('data', data => { stderr += data; });
  const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', resolve); });
  if (code !== expected) throw new Error(`FFmpeg exited ${code}: ${stderr.slice(-4000)}`);
  return { stdout, stderr };
}

const probe = await run(['-hide_banner', '-i', video], 1);
const duration = probe.stderr.match(/Duration: (\d+):(\d+):([\d.]+)/);
assert.ok(duration, 'Source recording duration was not available');
const videoDuration = Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3]);
const audioProbe = await run(['-v', 'error', '-i', audio, '-vn', '-f', 'null', '-', '-progress', 'pipe:1', '-nostats']);
const audioTime = [...audioProbe.stdout.matchAll(/out_time_us=(\d+)/g)].at(-1);
assert.ok(audioTime, 'Game audio did not decode');
const audioDuration = Number(audioTime[1]) / 1e6;
const offset = videoDuration - metadata.elapsed;
const audioOffset = metadata.audioStart + offset;
const audioWallDuration = metadata.elapsed - metadata.audioStart;
const audioTempo = audioDuration / audioWallDuration;
assert.ok(audioTempo > 0.9 && audioTempo < 1.1, 'Audio clock drift exceeds the recording sync window');
const alignedAudio = resolve(out, 'game-audio-aligned.wav');
await run(['-hide_banner', '-loglevel', 'error', '-y', '-i', audio,
  '-af', `atempo=${audioTempo},apad,atrim=duration=${audioWallDuration}`, '-ar', '48000', '-c:a', 'pcm_s16le', alignedAudio]);
const event = (kind, value) => metadata.events.find(e => e.kind === kind && e.value === value);
const chapterStart = chapter => {
  const mark = event('chapter', String(chapter));
  assert.ok(mark);
  const ready = metadata.events.find(e => e.kind === 'interlude' && e.value === false && e.time > mark.time + 0.1);
  assert.ok(ready, `Chapter ${chapter} did not start`);
  return ready.time + offset;
};
const c2Mark = event('chapter', '2').time + offset, c3Mark = event('chapter', '3').time + offset;
const wall = event('wallHits', '1').time + offset;
const finale = event('finale', true).time + offset, result = event('result', true).time + offset;
const clips = [
  { label: '开场', start: 0.5, duration: 2 },
  { label: '星辉净化', start: chapterStart(1) + 0.5, duration: 7 },
  { label: '迷雾破局', start: c2Mark - 8, duration: 4 },
  { label: '武道家护树', start: chapterStart(2) + 4, duration: 10 },
  { label: '愿望树成长', start: c3Mark - 6, duration: 3 },
  { label: '德鲁伊藤蔓', start: chapterStart(3) + 6, duration: 7 },
  { label: '三层破壁', start: wall - 1.8, duration: 6 },
  { label: '电击救援', start: chapterStart(4) + 0.1, duration: 7 },
  { label: '协同破盾与毒奶', start: finale - 7, duration: 7 },
  { label: 'DMW 终章', start: finale, duration: 5 },
  { label: '旅程完成', start: result + 0.1, duration: 2 },
];
assert.equal(clips.reduce((sum, clip) => sum + clip.duration, 0), 60);
for (const clip of clips) assert.ok(clip.start >= 0 && clip.start + clip.duration <= videoDuration + 0.02, `${clip.label} exceeds the recording`);
await mkdir(resolve(out, 'clips'), { recursive: true });
for (const [index, clip] of clips.entries()) {
  const target = resolve(out, 'clips', `${String(index + 1).padStart(2, '0')}.mp4`);
  const audioSeek = Math.max(0, clip.start - audioOffset), delay = Math.max(0, audioOffset - clip.start) * 1000;
  await run(['-hide_banner', '-loglevel', 'error', '-y', '-ss', clip.start.toFixed(3), '-i', video,
    '-ss', audioSeek.toFixed(3), '-i', alignedAudio, '-map', '0:v:0', '-map', '1:a:0',
    '-vf', 'fps=30,format=yuv420p', '-af', `adelay=${Math.round(delay)}:all=1,apad,atrim=duration=${clip.duration},afade=t=in:st=0:d=0.04,afade=t=out:st=${clip.duration - 0.04}:d=0.04`,
    '-t', String(clip.duration), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000',
    '-video_track_timescale', '90000', '-movflags', '+faststart', target]);
  clip.path = target;
  console.log('EDITED_CLIP', index + 1, clip.label, `${clip.duration}s`);
}
const list = resolve(out, 'clips.txt');
await writeFile(list, clips.map(clip => `file '${clip.path.replace(/\\/g, '/')}'\nduration ${clip.duration}`).join('\n') + '\n');
const final = resolve(out, 'UnchartedPath-60s.mp4');
await run(['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list,
  '-vf', 'fps=fps=30:start_time=0,tpad=stop_mode=clone:stop_duration=1,fade=t=in:st=0:d=0.25,fade=t=out:st=59.6:d=0.4,format=yuv420p',
  '-af', 'apad,atrim=duration=60,afade=t=in:st=0:d=0.12,afade=t=out:st=59.6:d=0.4', '-t', '60', '-frames:v', '1800',
  '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-movflags', '+faststart', final]);
const decode = await run(['-hide_banner', '-i', final, '-af', 'volumedetect', '-f', 'null', '-', '-progress', 'pipe:1', '-nostats']);
const frames = [...decode.stdout.matchAll(/frame=(\d+)/g)].at(-1), endTime = [...decode.stdout.matchAll(/out_time_us=(\d+)/g)].at(-1);
assert.equal(Number(frames?.[1]), 1800, 'Final video must contain exactly 60 seconds at 30fps');
assert.ok(Math.abs(Number(endTime?.[1]) / 1e6 - 60) < 0.05);
assert.match(decode.stderr, /Video: h264/);
assert.match(decode.stderr, /Audio: aac/);
const meanVolume = decode.stderr.match(/mean_volume: (-?[\d.]+) dB/);
assert.ok(meanVolume && Number(meanVolume[1]) > -65, 'Game sound is missing or silent');
await writeFile(resolve(out, 'edit.json'), JSON.stringify({ sourceDuration: videoDuration, audioDuration, audioWallDuration, audioTempo, audioOffset, eventOffset: offset, clips, output: final, duration: 60, frames: 1800, size: [1280, 720], fps: 30, meanVolumeDb: Number(meanVolume[1]) }, null, 2));
await writeFile(resolve(out, 'decode-validation.txt'), decode.stdout + '\n' + decode.stderr);
console.log('VIDEO_EDIT_COMPLETE', final, '60s / 1280×720 / H.264 + original game audio');
