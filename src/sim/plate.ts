/** A photo of a blank T-shirt, taken apart: which point of the flat drawing each pixel shows, and how lit it is. Made by scripts/plates/make.py. */
export interface Plate {
  width: number;
  height: number;
  /** 0 no shirt, 1 body, 2 sleeve on the left of the picture, 3 sleeve on the right, 4 the inside of the back. */
  part: Uint8Array;
  /** How much of the pixel is shirt, 0 to 255. */
  alpha: Uint8Array;
  /** Light on the cloth, 128 where it is plainly lit. */
  shade: Uint8Array;
  /** Point on the garment drawing, in sixteenths of a print unit. */
  u: Uint16Array;
  v: Uint16Array;
}

const MAGIC = "PLT1";

export async function readPlate(file: Uint8Array): Promise<Plate> {
  const head = new DataView(file.buffer, file.byteOffset, 8);
  if (String.fromCharCode(...file.subarray(0, 4)) !== MAGIC) throw new Error("That file is not a plate.");
  const [width, height] = [head.getUint16(4, true), head.getUint16(6, true)];
  const packed = new Blob([file.slice(8)]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const bytes = new Uint8Array(await new Response(packed).arrayBuffer());
  const n = width * height;
  if (bytes.length !== n * 7) throw new Error("That plate is damaged.");
  const plane = (i: number): Uint8Array => bytes.subarray(i * n, (i + 1) * n);
  const shade = plane(2).slice();
  const [u, v] = [new Uint16Array(n), new Uint16Array(n)];
  for (const [out, low, high] of [[u, plane(3), plane(4)], [v, plane(5), plane(6)]] as const) for (let i = 0; i < n; i++) out[i] = low[i]! | (high[i]! << 8);
  // Rows were stored as steps from the pixel before.
  for (let i = 0; i < n; i++) {
    if (i % width === 0) continue;
    shade[i]! += shade[i - 1]!;
    u[i]! += u[i - 1]!;
    v[i]! += v[i - 1]!;
  }
  return { width, height, part: plane(0), alpha: plane(1), shade, u, v };
}
