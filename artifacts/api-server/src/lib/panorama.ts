import { spawn } from 'node:child_process';

/**
 * A normal photo cut out of a 360° photo: the view a person would have standing where the camera stood and looking in one
 * direction. Done by the video tool already on the server (its "v360" filter), so it costs nothing and needs no service.
 *
 * yaw: degrees to the right of the middle of the 360° photo (negative: to the left). pitch: degrees up.
 */

const FFMPEG = process.env.FFMPEG_PATH ?? 'ffmpeg';

/** The size of a JPEG, read from its header. null when it is not one. */
export function jpegSize(data: Buffer): { width: number; height: number } | null {
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return null;
  let at = 2;
  while (at + 9 < data.length) {
    if (data[at] !== 0xff) { at++; continue; }
    const marker = data[at + 1];
    if (marker === 0xff) { at++; continue; }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { at += 2; continue; }
    const length = data.readUInt16BE(at + 2);
    // The frame headers (all kinds but the three that are tables, not frames).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: data.readUInt16BE(at + 5), width: data.readUInt16BE(at + 7) };
    }
    if (length < 2) return null;
    at += 2 + length;
  }
  return null;
}

/** How far right of the photo's middle a compass direction lies, between -180 and 180. */
export function yawTo(bearing: number, heading: number): number {
  return ((bearing - heading + 540) % 360) - 180;
}

/**
 * The view size a 360° photo can really fill: the part of its width the view covers, and nothing is gained by drawing
 * more pixels than it has. 16:9 (the shape a redesign is drawn in, so before and after line up), 800 to 1600 wide.
 */
export function viewSize(panoramaWidth: number, hFov = 100): { width: number; height: number } {
  const real = Math.round((panoramaWidth * hFov) / 360 * 1.15);
  const width = Math.max(800, Math.min(1600, Math.round(real / 16) * 16));
  return { width, height: (width * 9) / 16 };
}

export interface View { yaw: number; pitch?: number; hFov?: number }

/** null when the photo is not a 360° photo (twice as wide as high), or the tool fails or takes too long. */
export function panoramaView(panorama: Buffer, view: View, limitMs = 25_000): Promise<Buffer | null> {
  const size = jpegSize(panorama);
  if (!size || size.width < 1000 || Math.abs(size.width / size.height - 2) > 0.08) return Promise.resolve(null);
  const hFov = Math.max(50, Math.min(110, view.hFov ?? 100));
  const { width, height } = viewSize(size.width, hFov);
  const vFov = (2 * Math.atan(Math.tan((hFov * Math.PI) / 360) * (height / width)) * 180) / Math.PI;
  const yaw = Math.max(-180, Math.min(180, view.yaw));
  const pitch = Math.max(-30, Math.min(30, view.pitch ?? 0));
  const filter = `v360=input=e:output=flat:yaw=${yaw.toFixed(2)}:pitch=${pitch.toFixed(2)}:h_fov=${hFov.toFixed(1)}:v_fov=${vFov.toFixed(1)}:w=${width}:h=${height}:interp=lanczos`;
  return new Promise((resolve) => {
    const tool = spawn(FFMPEG, ['-v', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-i', 'pipe:0', '-vf', filter, '-frames:v', '1', '-q:v', '2', '-f', 'image2pipe', '-c:v', 'mjpeg', 'pipe:1'], { stdio: ['pipe', 'pipe', 'ignore'] });
    const parts: Buffer[] = [];
    let done = false;
    const finish = (result: Buffer | null) => { if (!done) { done = true; clearTimeout(timer); resolve(result); } };
    const timer = setTimeout(() => { tool.kill('SIGKILL'); finish(null); }, limitMs);
    tool.stdout.on('data', (part: Buffer) => parts.push(part));
    tool.on('error', () => finish(null));
    tool.on('close', (code) => { const out = Buffer.concat(parts); finish(code === 0 && out.length > 2_000 ? out : null); });
    tool.stdin.on('error', () => undefined);
    tool.stdin.end(panorama);
  });
}
