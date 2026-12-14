// The campaign: generateLevel(n) is what the game plays and what scripts/verify-levels.mjs proves.
import { buildCampaignLevel } from './CampaignLevels.js'
import { SEEDS } from './levelSeeds.js'
import { clampLevel } from './config.js'

export const seedOf = n => SEEDS[n] ?? 0
export function generateLevel(n, attempt = seedOf(clampLevel(n))) { return buildCampaignLevel(clampLevel(n), attempt) }
