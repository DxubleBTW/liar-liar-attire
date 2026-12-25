// Things that cloth can lie on. `touch` gives the way out and the distance (below zero is inside).
export const capsule = (a, b, ra, rb = ra, more = {}) => {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
  return { ...more, touch(x, y, z, o) {
    let t = ((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = x - a[0] - d[0] * t, py = y - a[1] - d[1] * t, pz = z - a[2] - d[2] * t, l = Math.sqrt(px * px + py * py + pz * pz) || 1e-9;
    o[0] = px / l; o[1] = py / l; o[2] = pz / l; o[3] = l - (ra + (rb - ra) * t);
  } };
};
/** An upright trunk. `rows` are [height, half width, half depth]. */
export const trunk = (rows, more = {}) => ({ ...more, touch(x, y, z, o) {
  if (y > rows[0][0]) { o[0] = 0; o[1] = 1; o[2] = 0; o[3] = 9; return; }
  let i = 0; while (i < rows.length - 2 && y < rows[i + 1][0]) i++;
  const [ya, aa, ba] = rows[i], [yb, ab, bb] = rows[i + 1]; let t = (y - ya) / (yb - ya); t = t < 0 ? 0 : t > 1 ? 1 : t; t = t * t * (3 - 2 * t);
  const a = aa + (ab - aa) * t, b = ba + (bb - ba) * t, u = x / a, w = z / b, k = Math.sqrt(u * u + w * w) || 1e-9, gx = u / a, gz = w / b, g = Math.sqrt(gx * gx + gz * gz) || 1e-9;
  o[0] = gx / g; o[1] = 0; o[2] = gz / g; o[3] = (k * (k - 1)) / g;
} });
export const plane = (n, at, more = {}) => ({ ...more, touch(x, y, z, o) { o[0] = n[0]; o[1] = n[1]; o[2] = n[2]; o[3] = n[0] * x + n[1] * y + n[2] * z - at; } });
