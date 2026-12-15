// Gamepad helpers. Works with any "standard" mapped pad; returns null when none is connected.
// (Browsers only expose a pad after its first button press, which is fine for menus.)
export function readPad(scene) {
  const plugin = scene.input && scene.input.gamepad
  if (!plugin || !plugin.gamepads) return null
  const pad = plugin.gamepads.find(p => p && p.connected)
  if (!pad) return null
  const b = i => !!(pad.buttons[i] && pad.buttons[i].pressed)
  const sx = pad.axes && pad.axes[0] ? pad.axes[0].getValue() : 0
  const sy = pad.axes && pad.axes[1] ? pad.axes[1].getValue() : 0
  const dead = 0.4
  const x = b(14) ? -1 : b(15) ? 1 : Math.abs(sx) > dead ? Math.sign(sx) : 0
  const y = b(12) ? -1 : b(13) ? 1 : Math.abs(sy) > dead ? Math.sign(sy) : 0
  return { x, y, a: b(0), b: b(1), start: b(9) }
}
