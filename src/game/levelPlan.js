// The 25-level campaign plan (docs/DESIGN_PLAN_v6.md section 4). One row per level; CampaignLevels.js turns a row into a level.
//
//  rot  [segments, deg/s, 'c'?]    rotators        ('c' = hangs over a chain platform instead of standing on the floor)
//  push [stroke gp, cycle s, 'c'?] pushers
//  thr  [wind-up s, ball speed, cooldown s, 'c'?] snowball throwers
//  pits       bottomless pits in the floor run          cp  lantern checkpoints
//  p1 p2 p3 p4  present tiers: off-path ledge / high ledge / inside a hazard envelope / floating mid-air
//  tpl 'classic' (generator chain + hazard yard), 'vert' (ledgeRoute climb) or 'cave' (shaft / cave floor / shaft)
//  teach  the first level of a hazard: pit-free floor and a free present beside it
import { difficultyOf } from './config.js'

export const BANDS = [
  { id: 'A', name: 'Classic', from: 1, to: 4 }, { id: 'B', name: 'Rotators', from: 5, to: 7 }, { id: 'C', name: 'Pushers', from: 8, to: 10 },
  { id: 'D', name: 'Throwers', from: 11, to: 13 }, { id: 'E', name: 'Vertical', from: 14, to: 16 }, { id: 'F', name: 'Caves', from: 17, to: 19 },
  { id: 'G', name: 'Everything', from: 20, to: 22 }, { id: 'H', name: 'Finale', from: 23, to: 25 }
]
export const bandOf = n => BANDS.find(b => n >= b.from && n <= b.to)

const C = (o = {}) => ({ rot: [], push: [], thr: [], pits: 0, cp: 0, p1: 0, p2: 0, p3: 0, p4: 0, tpl: 'classic', ...o })

// Hazard numbers follow the section 4 table; the ramp inside a band comes from t = (level-1)/24 (see rampOf below).
const ROWS = {
  1: C(), 2: C(), 3: C(), 4: C(),
  // B: rotators
  5: C({ rot: [[3, 70]], teach: 'rot' }),
  6: C({ rot: [[3, 75], [4, 85, 'c']], p1: 1 }),
  7: C({ rot: [[3, 85], [4, 90, 'c'], [3, 95]], pits: 1, p1: 1, p3: 1 }),
  // C: pushers
  8: C({ push: [[64, 3.0]], teach: 'push' }),
  9: C({ push: [[64, 2.9], [80, 2.9, 'c']], pits: 1, p1: 1, p2: 1 }),
  10: C({ push: [[80, 2.8], [96, 2.8]], rot: [[3, 90]], pits: 1, cp: 1, p1: 1, p2: 1, p3: 1 }),
  // D: throwers
  11: C({ thr: [[0.7, 225, 3.5]], teach: 'thr' }),
  12: C({ thr: [[0.65, 235, 3.3], [0.65, 235, 3.3, 'c']], rot: [[3, 90]], push: [[64, 2.8]], pits: 1, cp: 1, p1: 1, p2: 1 }),
  13: C({ thr: [[0.65, 245, 3.1], [0.65, 245, 3.1, 'c']], rot: [[3, 95], [4, 100]], push: [[80, 2.8]], pits: 1, cp: 1, p1: 1, p2: 1, p3: 1 }),
  // E: vertical (1080 tall): lanterns and the kill plane; L14's first climb has no hazards
  14: C({ tpl: 'vert', W: 1920, H: 1080, rot: [[3, 95]], push: [[64, 2.8]], cp: 1, p1: 1, teach: 'vert' }),
  15: C({ tpl: 'vert', W: 2160, H: 1080, rot: [[3, 100]], push: [[64, 2.8]], thr: [[0.65, 250, 3.3]], pits: 1, cp: 2, p1: 1, p3: 1 }),
  16: C({ tpl: 'vert', W: 2400, H: 1080, rot: [[3, 100], [4, 105]], push: [[80, 2.7]], thr: [[0.6, 255, 3.2], [0.6, 255, 3.2]], pits: 1, cp: 2, p1: 1, p3: 2 }),
  // F: caves (17 teaches the cave with no hazards)
  17: C({ tpl: 'cave', W: 2400, H: 1620, theme: 'cave', cp: 1, p1: 1, teach: 'cave' }),
  18: C({ tpl: 'cave', W: 2640, H: 1620, theme: 'cavea', rot: [[3, 100]], push: [[96, 2.7]], thr: [[0.6, 255, 3.3]], pits: 1, cp: 2, p1: 1, p3: 1, p4: 1 }),
  19: C({ tpl: 'cave', W: 2880, H: 1620, theme: 'cave', rot: [[3, 105], [4, 110]], push: [[96, 2.7]], thr: [[0.6, 260, 3.2], [0.6, 265, 3.2]], pits: 1, cp: 2, p1: 1, p3: 1, p4: 1 }),
  // G: everything together, longer routes
  20: C({ tpl: 'vert', W: 2880, H: 1620, rot: [[3, 110], [4, 115]], push: [[96, 2.6]], thr: [[0.6, 270, 3.0], [0.55, 275, 3.0]], pits: 1, cp: 2, p1: 1, p3: 2, p4: 1 }),
  21: C({ tpl: 'cave', W: 3120, H: 1620, theme: 'cavea', rot: [[3, 115], [4, 120]], push: [[96, 2.6], [112, 2.6]], thr: [[0.55, 275, 3.0], [0.55, 280, 3.0]], pits: 1, cp: 2, p1: 1, p3: 2, p4: 1 }),
  22: C({ tpl: 'cave', W: 3360, H: 1620, theme: 'cave', rot: [[3, 120], [4, 120], [4, 125]], push: [[96, 2.5], [112, 2.5]], thr: [[0.55, 280, 2.9], [0.55, 285, 2.9]], mp: 1, cp: 3, p1: 1, p3: 2, p4: 1 }),
  // H: finale, tallest maps and tightest timing
  23: C({ tpl: 'cave', W: 3360, H: 1620, theme: 'cavea', rot: [[3, 125], [4, 130], [4, 130]], push: [[112, 2.5], [112, 2.5]], thr: [[0.55, 290, 2.9], [0.5, 290, 2.9]], pits: 1, cp: 3, p1: 1, p3: 3, p4: 2 }),
  24: C({ tpl: 'vert', W: 3840, H: 2160, rot: [[3, 130], [4, 135], [4, 135]], push: [[112, 2.5], [128, 2.4]], thr: [[0.5, 295, 2.8], [0.5, 300, 2.8]], pits: 1, cp: 3, p1: 1, p3: 3, p4: 2 }), // 2 throwers: 3 on a 31-ledge climb push the blind-run expectation past 2 hits
  25: C({ tpl: 'cave', W: 3840, H: 2160, theme: 'cavea', rot: [[3, 135], [4, 140], [5, 140]], push: [[112, 2.4], [128, 2.4]], thr: [[0.5, 300, 2.8], [0.5, 300, 2.8], [0.5, 300, 2.8]], mp: 1, cp: 3, p1: 1, p3: 3, p4: 2 })
}

export function planOf(n) {
  const row = ROWS[n]
  if (!row) throw new Error('no plan for level ' + n)
  return { n, t: difficultyOf(n), band: bandOf(n), ...row }
}
export const PLANNED_LEVELS = Object.keys(ROWS).map(Number)
