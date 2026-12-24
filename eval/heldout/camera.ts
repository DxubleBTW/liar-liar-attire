import { createRaster, type Raster } from "../../src/core/image/raster";
import type { Scene } from "./scene";

// Quantise a block's DC and its 2x2 Haar details, retaining only one chroma
// sample per four luminance samples. This is a JPEG-like loss, not a codec.
function compress({ width: w, height: h, data }: Raster, quant: number) {
  const ys = new Float32Array(4);
  for (let y = 0; y < h-1; y += 8) for (let x = 0; x < w-1; x += 8) {
    const endY = Math.min(y+8, h), endX = Math.min(x+8, w);
    let sum = 0;
    for (let j = y; j < endY; j++) for (let i = x; i < endX; i++) sum += data[4*(j*w+i)+1]!;
    const mean = sum/((endY-y)*(endX-x));
    const dc = quant * Math.round(mean/quant) - mean;
    for (let j = y; j < endY-1; j += 2) for (let i = x; i < endX-1; i += 2) {
      let red = 0, blue = 0, avg = 0;
      const k = 4*(j*w+i);
      for (let n = 0; n < 4; n++) {
        const p = k + 4*((n&1)+(n>>1)*w);
        red += data[p]!;
        blue += data[p+2]!;
        ys[n] = .299*data[p]! + .587*data[p+1]! + .114*data[p+2]!;
        avg += ys[n]!*.25;
      }
      const cr = quant * Math.round((red/4-avg)/quant);
      const cb = quant * Math.round((blue/4-avg)/quant);
      const scale = quant*2;
      const ah = scale*Math.round((ys[0]!-ys[1]!+ys[2]!-ys[3]!)/(4*scale));
      const av = scale*Math.round((ys[0]!+ys[1]!-ys[2]!-ys[3]!)/(4*scale));
      const ad = scale*Math.round((ys[0]!-ys[1]!-ys[2]!+ys[3]!)/(4*scale));
      for (let n = 0; n < 4; n++) {
        const p = k + 4*((n&1)+(n>>1)*w);
        const a = n&1 ? -1 : 1, b = n&2 ? -1 : 1;
        const value = avg + dc + ah*a + av*b + ad*a*b;
        data[p] = value + cr;
        data[p+1] = value - .509*cr - .194*cb;
        data[p+2] = value + cb;
      }
    }
  }
}

export function develop(s: Scene, input: Raster): Raster {
  const { data, width, height } = input;
  const mix = s.sharp ? -.115 : s.blur ? .193 : .065;
  const stride = 4 * width;
  const passes = s.blur ? 3 : 1;
  for (let t = 0; t < passes; t++) {
    const old = data.slice();
    for (let y = 1; y < height-1; y++) for (let x = 1; x < width-1; x++) {
      const k = y*stride+4*x;
      for (let p = k; p < k+3; p++) {
        data[p] = old[p]! + mix*(old[p-stride]! + old[p+stride]! + old[p-4]! + old[p+4]! - 4*old[p]!);
      }
    }
  }
  compress(input, [2,3,5,2,4,7][s.i%6]!);
  const out = createRaster(Math.round(.78*s.height), s.height);
  for (let j = 0; j < out.height; j++) {
    const y = Math.max(0, (j+.5)*height/out.height-.5);
    const y0 = Math.min(height-2, Math.floor(y)), fy = y-y0;
    for (let i = 0; i < out.width; i++) {
      const x = Math.max(0, (i+.5)*width/out.width-.5);
      const x0 = Math.min(width-2, Math.floor(x)), fx = x-x0;
      const k = (j*out.width+i)*4;
      for (let c = 0; c < 3; c++) {
        const p = (y0*width+x0)*4+c;
        out.data[k+c] = (1-fy)*((1-fx)*data[p]!+fx*data[p+4]!) + fy*((1-fx)*data[p+stride]!+fx*data[p+stride+4]!);
      }
      out.data[k+3] = 255;
    }
  }
  return out;
}
