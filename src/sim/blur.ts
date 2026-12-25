import { clamp, type Raster } from "@/core/image/raster";

/** Repeated separable box blur, close to a Gaussian. Works on color only. */
export function blur(img: Raster, radius: number): void {
  if (radius <= 0.05) return;
  const sigma = radius;
  const size = Math.max(1, Math.ceil(sigma * 3));
  const kernel = Array.from({ length: size * 2 + 1 }, (_, i) => Math.exp(-((i - size) ** 2) / (2 * sigma * sigma)));
  const sum = kernel.reduce((a, b) => a + b, 0);
  const pass = (horizontal: boolean): void => {
    const src = img.data.slice();
    const { width: w, height: h } = img;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let r = 0;
        let g = 0;
        let b = 0;
        for (let k = -size; k <= size; k++) {
          const sx = horizontal ? clamp(x + k, 0, w - 1) : x;
          const sy = horizontal ? y : clamp(y + k, 0, h - 1);
          const p = (sy * w + sx) * 4;
          const weight = kernel[k + size]! / sum;
          r += src[p]! * weight;
          g += src[p + 1]! * weight;
          b += src[p + 2]! * weight;
        }
        const q = (y * w + x) * 4;
        img.data[q] = r;
        img.data[q + 1] = g;
        img.data[q + 2] = b;
      }
    }
  };
  pass(true);
  pass(false);
}
