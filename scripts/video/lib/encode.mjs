// ffmpeg / ffprobe: the final MP4, its checks and the contact sheet.
import { spawn } from 'node:child_process';
import { closeSync, createReadStream, openSync, readSync, statSync } from 'node:fs';

function run(command, args, { input = null, binary = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const out = [];
    let err = '';
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.on('data', (chunk) => { err = (err + chunk).slice(-4000); });
    child.on('error', (error) => reject(new Error(`${command} could not be started (${error.message}): is ffmpeg installed?`)));
    child.on('close', (code) => {
      if (code !== 0) reject(new Error(`${command} failed (${code}): ${err.trim().split('\n').slice(-6).join('\n')}`));
      else resolve(binary ? Buffer.concat(out) : Buffer.concat(out).toString('utf8'));
    });
    child.stdin.on('error', () => {}); // ffmpeg closing its input early is reported by the exit code
    if (input && typeof input.pipe === 'function') input.pipe(child.stdin);
    else child.stdin.end(input ?? undefined);
  });
}

/**
 * Cover (held, then cross-faded) + the chosen frames of the take -> H.264 MP4 without sound.
 *
 * @param {object} options
 * @param {string} options.coverFile   PNG of the cover at the video's size
 * @param {string} options.framesFile  the take: JPEG frames one after another
 * @param {number} options.byteStart   where the first frame of the window starts in framesFile
 * @param {number} options.byteEnd     where its last frame ends
 * @param {number} options.frames      number of gameplay frames
 * @param {number} options.holdFrames  frames the cover stands still
 * @param {number} options.fadeFrames  frames of the cross-fade (they already show gameplay moving)
 */
export async function encodeVideo({ coverFile, framesFile, byteStart, byteEnd, frames, holdFrames, fadeFrames, width, height, fps = 60, crf = 17, maxrateMbit = 16, preset = 'slow', out }) {
  const hold = holdFrames / fps;
  const fade = fadeFrames / fps;
  // Both inputs end up as BT.709 limited-range 4:2:0, so the cover and the game match in colour.
  // Chrome's JPEG frames are full-range BT.601 with the chroma sample in the middle of its block.
  const filter = [
    `[0:v]scale=${width}:${height}:flags=lanczos+accurate_rnd+full_chroma_int:out_color_matrix=bt709:out_range=tv,format=yuv420p,setsar=1,fps=${fps}[cover]`,
    `[1:v]scale=${width}:${height}:flags=bicubic+accurate_rnd:in_color_matrix=bt601:in_range=pc:in_chroma_loc=center:out_color_matrix=bt709:out_range=tv:out_chroma_loc=left,format=yuv420p,setsar=1,fps=${fps}[game]`,
    `[cover][game]xfade=transition=fade:duration=${fade.toFixed(6)}:offset=${hold.toFixed(6)}[v]`,
  ].join(';');
  const args = [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-loop', '1', '-framerate', String(fps), '-t', (hold + fade + 0.5).toFixed(3), '-i', coverFile,
    '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', 'pipe:0',
    '-filter_complex', filter, '-map', '[v]', '-an',
    '-frames:v', String(holdFrames + frames),
    '-c:v', 'libx264', '-preset', preset, '-crf', String(crf),
    '-maxrate', `${maxrateMbit}M`, '-bufsize', `${maxrateMbit * 2}M`,
    '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-g', String(fps * 2),
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-movflags', '+faststart', '-r', String(fps),
    out,
  ];
  await run('ffmpeg', args, { input: createReadStream(framesFile, { start: byteStart, end: byteEnd - 1 }) });
}

/** What the portal's rules are checked against. */
export async function probe(file) {
  const info = JSON.parse(await run('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', file]));
  const video = info.streams.find((stream) => stream.codec_type === 'video');
  const [num, den] = String(video?.avg_frame_rate ?? '0/1').split('/').map(Number);
  return {
    width: video?.width ?? 0,
    height: video?.height ?? 0,
    codec: video?.codec_name ?? '',
    pixelFormat: video?.pix_fmt ?? '',
    fps: den ? num / den : 0,
    frames: Number(video?.nb_read_frames ?? video?.nb_frames ?? 0),
    duration: Number(info.format?.duration ?? 0),
    audioStreams: info.streams.filter((stream) => stream.codec_type === 'audio').length,
    bytes: statSync(file).size,
    faststart: moovBeforeMdat(file),
  };
}

/** `+faststart`: the index (moov) sits before the picture data (mdat), so playback can start while loading. */
function moovBeforeMdat(file) {
  const size = statSync(file).size;
  const fd = openSync(file, 'r');
  try {
    const header = Buffer.alloc(8);
    for (let position = 0; position + 8 <= size;) {
      readSync(fd, header, 0, 8, position);
      const type = header.toString('latin1', 4, 8);
      if (type === 'moov') return true;
      if (type === 'mdat') return false;
      const length = header.readUInt32BE(0);
      if (length < 8) break; // a 64-bit or open-ended box: not what ffmpeg writes before moov
      position += length;
    }
  } finally {
    closeSync(fd);
  }
  return false;
}

/** Mean brightness (0..255) of each of the first `count` frames, to catch a black or blank frame at the join. */
export async function frameBrightness(file, count) {
  const w = 64;
  const h = 36;
  const raw = await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', file, '-vf', `scale=${w}:${h},format=gray`, '-frames:v', String(count), '-f', 'rawvideo', 'pipe:1'], { binary: true });
  const means = [];
  for (let offset = 0; offset + w * h <= raw.length; offset += w * h) {
    let sum = 0;
    for (let i = 0; i < w * h; i++) sum += raw[offset + i];
    means.push(sum / (w * h));
  }
  return means;
}

/** One frame of the video as PNG. */
export function frameAt(file, index) {
  return run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', file, '-vf', `select=eq(n\\,${index})`, '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', 'pipe:1'], { binary: true });
}

/** Frame 0 and then one frame per second, on one sheet with the time on each tile. */
export async function contactSheet(file, out, { width, height, fps = 60, frames }) {
  const tiles = 1 + Math.floor((frames - 1) / fps);
  const columns = width >= height ? 5 : 7;
  const rows = Math.ceil(tiles / columns);
  const tileWidth = width >= height ? 480 : 270;
  const tileHeight = Math.round((tileWidth * height) / width / 2) * 2;
  const label = `drawtext=text='%{eif\\:t\\:d} s':x=6:y=h-th-6:fontsize=20:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=4`;
  const base = `select='not(mod(n\\,${fps}))',scale=${tileWidth}:${tileHeight}`;
  const tile = `tile=${columns}x${rows}:padding=4:margin=4:color=0x1b1230`;
  const args = (withLabel) => ['-hide_banner', '-loglevel', 'error', '-y', '-i', file, '-vf', [base, ...(withLabel ? [label] : []), tile].join(','), '-frames:v', '1', '-q:v', '3', '-update', '1', out];
  // The time labels need a font ffmpeg can find; the sheet is still worth having without them.
  await run('ffmpeg', args(true)).catch(() => run('ffmpeg', args(false)));
}
