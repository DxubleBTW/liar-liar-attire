import { hexToRgb, type Rgb } from "../../src/core/image/color";
import { clamp, type Raster } from "../../src/core/image/raster";
import { expose } from "./camera";

export interface Pose {
  width: number; height: number; zoom: number; cx: number; cy: number;
  build: number; waist: number; lean: number; stance: number;
  skin: string; trousers: string; backdrop: string; hair: number;
  bent: number; reach: number;
}

const tint = (rgb: Rgb, amount: number) =>
  "rgb(" + rgb.map(c => Math.round(clamp(c * amount, 0, 255))).join(",") + ")";

function lighting(id: string, color: string, levels: number[], radial = false): string {
  const rgb = hexToRgb(color);
  const tag = radial ? "radialGradient" : "linearGradient";
  return `<${tag} id="${id}" ${radial ? 'cx=".36" cy=".31" r=".74"' : ""}>
    ${levels.map((v, i) => `<stop offset="${i / (levels.length - 1)}" stop-color="${tint(rgb, v)}"/>`).join("")}
  </${tag}>`;
}

function head(p: Pose): string {
  const skin = hexToRgb(p.skin);
  const hair = ["#2b2020", "#211e21", "#47332d", "#221f25"][p.hair]!;
  const short = p.hair % 2 === 0;
  const curls = p.hair === 1 ? Array.from({ length: 16 }, (_, i) => {
    const t = i * Math.PI / 15;
    return `<circle cx="${154 * Math.cos(t)}" cy="${-340 - 126 * Math.sin(t)}" r="${43 + 14 * Math.cos(i * 4)}"/>`;
  }).join("") : "";
  return `<g transform="translate(${p.lean} 0) scale(${1 + (p.build - 1) * 0.32} 1)">
    <g fill="${hair}">
      ${!short ? '<ellipse cy="-209" rx="186" ry="264"/>' : ""}
      ${p.hair === 3 ? '<circle cx="39" cy="-452" r="102"/>' : ""}
      ${curls}
    </g>
    <path fill="url(#skin)" d="M-98 -168 Q-88 44 -112 115 L-202 205 L-192 260 H192 L202 205 L112 115 Q88 44 98 -168Z"/>
    <path fill="#37191c" opacity=".29" d="M-93 -140 H93 L98 28 Q38 83 -91 13Z"/>
    ${[-1, 1].map(side => `<g transform="scale(${side} 1)">
      <ellipse cx="159" cy="-217" rx="31" ry="54" fill="${tint(skin, .88)}"/>
      <path d="M172 -235 Q150 -245 164 -197" fill="none" stroke="#542e29" stroke-width="6" opacity=".4"/>
    </g>`).join("")}
    <path fill="url(#face)" d="M-166 -305 C-165 -502 161 -509 166 -307 L151 -165 Q143 -110 98 -69 L53 -32 Q0 -5 -53 -32 L-98 -69 Q-143 -110 -151 -165Z"/>
    <path fill="${hair}" d="M-165 -229 Q-202 -356 -148 -413 C-87 -504 102 -488 153 -412 Q194 -358 165 -229 L142 -305 Q${short ? '106 -375 84 -386 Q-73 -352 -137 -374' : '82 -348 35 -409 Q-2 -360 -140 -315'} Z"/>
    <path d="M-130 -403 Q-56 -455 62 -428" fill="none" stroke="#fff" opacity=".06" stroke-width="14" stroke-linecap="round"/>
    ${[-1, 1].map(side => `<g transform="scale(${side} 1)">
      <path d="M32 -259 Q79 -287 126 -254 Q83 -267 37 -247Z" fill="${hair}"/>
      <path d="M41 -219 Q73 -242 109 -222 Q78 -205 41 -219" fill="#eadbd1"/>
      <ellipse cx="76" cy="-222" rx="12" ry="12" fill="#302324"/>
      <path d="M41 -219 Q75 -245 112 -224" fill="none" stroke="#372121" stroke-width="6"/>
      <circle cx="73" cy="-225" r="3" fill="#fff"/>
    </g>`).join("")}
    <path fill="#552624" opacity=".23" d="M7 -224 L30 -159 L3 -147 L-22 -155 L7 -161Z"/>
    <path fill="#743733" opacity=".65" d="M-49 -106 Q-15 -115 0 -110 Q18 -115 49 -106 Q2 -72 -49 -106"/>
    <path d="M-49 -107 Q0 -99 49 -107" stroke="#421e1d" opacity=".64" stroke-width="4" fill="none"/>
  </g>`;
}

// Hand extends along the local +y axis from the wrist.
function hand(x: number, y: number, angle: number): string {
  return `<g transform="translate(${x} ${y}) rotate(${angle})">
    <path fill="url(#skin)" d="M-55 -42 Q-51 5 -76 55 L-99 127 Q-100 154 -81 144 L-53 98 L-47 211 Q-45 245 -21 229 Q-1 263 19 233 Q44 243 49 211 Q69 219 72 188 L75 100 Q76 57 54 1 L55 -42Z"/>
    <path d="M-21 229 L-25 135 M19 233 L14 133 M49 211 L45 125" stroke="#4d241e" stroke-width="4" opacity=".33"/>
  </g>`;
}

function arms(p: Pose, side: number): string {
  const bent = side === p.bent;
  const x = 592 + p.stance * .44;
  return `<g transform="scale(${side * p.build} 1)">
    <path fill="url(#skin)" d="M285 285 Q350 269 425 429 Q538 607 620 785 Q652 893 523 940 L462 854 Q392 518 285 285Z"/>
    ${bent ? "" : `<path fill="url(#skin)" d="M460 824 Q460 954 ${x - 55} 1442 H${x + 55} Q${x + 42} 1057 622 799 Q547 733 460 824"/>
    ${hand(x, 1440, -4)}`}
    <path fill="#421b1b" opacity=".18" d="M369 451 L419 423 L476 528 L428 566Z"/>
  </g>`;
}

function crossArm(p: Pose): string {
  const angle = Math.atan2(476, p.reach - 856) * 180 / Math.PI;
  const length = Math.hypot(476, p.reach - 856);
  return `<g transform="scale(${p.bent * p.build} 1) translate(544 856) rotate(${angle})">
    <path fill="url(#skin)" d="M-84 14 C-89 -122 89 -122 84 14 Q81 185 55 ${length} H-55 Q-99 124 -84 14"/>
    ${hand(0, length, -5)}
  </g>`;
}

function leg(p: Pose, side: number): string {
  const ankle = Math.round(222 + p.stance + side * 25);
  const knee = Math.round((ankle + 191) / 2);
  return `<g transform="scale(${side} 1)">
    <g transform="translate(${ankle} 3078)">
      <path fill="#39383d" d="M-104 -57 H92 L136 35 Q266 96 236 152 H-114 Q-129 106 -104 -57"/>
      <path fill="#f4ede1" d="M-117 114 Q103 138 239 111 V151 Q117 172 -117 151Z"/>
      <path d="M-11 9 L92 -12 M14 38 L115 16 M49 63 L141 41" fill="none" stroke="#c6c0b8" stroke-width="13"/>
    </g>
    <path fill="url(#pants)" d="M-32 1340 L370 1223 Q411 1401 ${knee + 142} 2176 L${ankle + 120} 3055 Q${ankle + 6} 3088 ${ankle - 120} 3051 L${knee - 134} 2220 L-20 1472Z"/>
    <path d="M359 1431 L${knee + 116} 2180 L${ankle + 100} 3050 M${ankle - 118} 3025 Q${ankle} 3050 ${ankle + 116} 3025" fill="none" stroke="#fff" opacity=".14" stroke-width="5"/>
    <path d="M${knee - 132} 2172 l210 59 -162 -23 107 38 -148 -19 M${ankle + 117} 2914 l-161 84 159 -46" opacity=".13"/>
  </g>`;
}

export function figure(p: Pose): { back: Raster; front: Raster | null } {
  const wrap = (content: string, background = "") => `<svg xmlns="http://www.w3.org/2000/svg" width="${p.width}" height="${p.height}">
    <defs>
      ${lighting("skin", p.skin, [.76, 1.04, 1, .87, .64])}
      ${lighting("face", p.skin, [1.13, 1, .71], true)}
      ${lighting("pants", p.trousers, [.69, 1.12, 1, .87, .65])}
      ${lighting("wall", p.backdrop, [1.07, 1.03, .89], true)}

      <radialGradient id="shadow"><stop stop-opacity=".27"/><stop offset="1" stop-opacity="0"/></radialGradient>
    </defs>${background}
    <g transform="translate(${p.cx} ${p.cy}) scale(${p.zoom})">${content}</g></svg>`;
  const back = wrap(`
    <ellipse cx="50" cy="3231" rx="979" ry="118" fill="url(#shadow)"/>
    ${arms(p, -1)}${arms(p, 1)}
    <g transform="scale(${p.build} 1)">
      <path d="M-267 245 H267 L196 765 L220 1029 L278 1200 H-278 L-220 1029 L-196 765Z" fill="url(#skin)"/>
      ${leg(p, -1)}${leg(p, 1)}
      <path d="M-283 1025 Q0 1048 283 1025 Q352 1139 374 1287 L377 1398 Q220 1434 0 1535 Q-220 1434 -377 1398 L-374 1287 Q-352 1139 -283 1025Z" fill="url(#pants)"/>
      <g fill="none" stroke="#090816" opacity=".32" stroke-width="8">
        <path d="M-318 1093 Q0 1118 318 1093 M-29 1109 V1432 Q37 1427 37 1342 V1111 M-190 1094 Q-233 1227 -370 1270 M190 1094 Q233 1227 370 1270"/>
        <path stroke-width="26" d="M-154 1029 V1119 M154 1029 V1119"/>
      </g>
      <circle cy="1076" r="15" fill="#af9d86"/>
    </g>${head(p)}`, '<rect width="100%" height="100%" fill="url(#wall)"/>');
  return {
    back: expose(p.width, p.height, { svg: back }),
    front: p.bent ? expose(p.width, p.height, { svg: wrap(crossArm(p)) }) : null,
  };
}
