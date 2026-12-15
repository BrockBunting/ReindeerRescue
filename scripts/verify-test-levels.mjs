#!/usr/bin/env node
// Reachability + hazard-timing verifier for the v6 prototype levels (src/game/TestLevels.js).
//   node scripts/verify-test-levels.mjs [--verbose] [--only=N]        (npm run verify:test-levels)
// The checks live in src/game/verifyLevel.js (shared with scripts/verify-levels.mjs, which runs the 25 campaign levels).
import { MAX_LEVEL } from '../src/game/config.js'
import { TEST_LEVELS } from '../src/game/TestLevels.js'
import { verifyLevel } from '../src/game/verifyLevel.js'

const VERBOSE = process.argv.includes('--verbose')
const ONLY = (process.argv.find(a => a.startsWith('--only=')) || '').slice(7)
const t0 = Date.now()
let failures = 0
for (const level of TEST_LEVELS) {
  if (ONLY && String(level.id) !== ONLY) continue
  console.log('T' + level.id + '  ' + level.name + '   (' + level.worldWidth + ' x ' + level.worldHeight + ')')
  const r = verifyLevel(level, { verbose: VERBOSE, label: 'T' + level.id })
  r.failures.forEach(f => console.log('  FAIL  ' + f))
  r.notes.forEach(n => console.log('  note  ' + n))
  failures += r.failures.length
  const s = r.stats
  console.log('  ' + s.solids + ' solids, ' + s.moves + ' moves, presents ' + s.presents + ' (' + s.stand + ' stand, ' + s.jump + ' jump, ' + s.guarded + ' guarded), hazards ' + s.hazards + ', timed moves ' + s.timedEdges +
    (s.timedEdges ? ' (min ' + Math.round(s.minTimed * 100) + '%)' : '') + ', thrower moves ' + s.throwEdges + (s.throwEdges ? ' (min ' + Math.round(s.minThrow * 100) + '%)' : '') + ', blind-run hits ' + s.blind.toFixed(2) + ', cave ' + Math.round(s.cave * 100) + '%')
}
console.log('\nLEVELS  prototype levels checked in ' + (Date.now() - t0) + ' ms (campaign MAX_LEVEL = ' + MAX_LEVEL + ', unaffected)')
if (failures) { console.log('FAILED: ' + failures + ' problem(s)'); process.exit(1) }
console.log('OK: every prototype level is completable; every hazard-timed or thrown-at move has >= 20% safe start times; blind runs survive with 3 hearts.')
