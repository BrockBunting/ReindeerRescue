import { loadSave, updateSave } from './storage.js'

// One AudioManager per Phaser game. It owns the single music instance (so scene restarts can
// never stack duplicate loops), the persisted mute flag, and tiny synthesised SFX that need no
// files. Every method swallows errors: audio problems must never take the game down.
export default class AudioManager {
  constructor(game) {
    this.game = game
    this.muted = loadSave().muted
    this.music = null
    this.sfxGain = null
    this.waiting = false
    this.applyMute()
  }

  get sound() { return this.game.sound }

  applyMute() {
    try { this.sound.mute = this.muted } catch (e) { /* no audio device */ }
  }

  setMuted(m) {
    this.muted = !!m
    this.applyMute()
    updateSave({ muted: this.muted })
    return this.muted
  }

  toggleMute() { return this.setMuted(!this.muted) }

  // Starts the loop once. Safe to call from every scene, any number of times.
  startMusic() {
    try {
      if (!this.game.cache.audio.exists('bgm')) return // file missing / failed to decode
      if (!this.music) this.music = this.sound.add('bgm', { loop: true, volume: 0.3 })
      if (this.music.isPlaying) return
      if (this.music.isPaused) { this.music.resume(); return }
      if (this.sound.locked) {
        // Browsers block audio until the first user gesture; Phaser tells us when it is unlocked.
        if (!this.waiting) {
          this.waiting = true
          this.sound.once('unlocked', () => { this.waiting = false; this.startMusic() })
        }
        return
      }
      this.music.play()
    } catch (e) { /* ignore */ }
  }

  get ctx() {
    const c = this.sound && this.sound.context
    return c && typeof c.createOscillator === 'function' ? c : null
  }

  // ---- synthesised SFX ---------------------------------------------------------------
  sfx(name) {
    if (this.muted) return
    try {
      const ctx = this.ctx
      if (!ctx) return
      if (ctx.state !== 'running') { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return }
      if (!this.sfxGain) {
        this.sfxGain = ctx.createGain()
        this.sfxGain.gain.value = 0.5
        this.sfxGain.connect(ctx.destination)
      }
      const t = ctx.currentTime
      switch (name) {
        case 'jump': this.tone('square', 300, 640, 0.14, 0.12, t); break
        case 'collect': this.tone('square', 880, 880, 0.07, 0.1, t); this.tone('square', 1320, 1320, 0.12, 0.1, t + 0.07); break
        case 'stomp': this.tone('square', 220, 440, 0.12, 0.14, t); break
        case 'hit': this.tone('sawtooth', 240, 60, 0.3, 0.16, t); this.noise(0.18, 0.12, t); break
        case 'click': this.tone('square', 620, 620, 0.04, 0.07, t); break
        case 'win': [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.tone('square', f, f, 0.14, 0.11, t + i * 0.11)); break
        case 'lose': [392, 330, 262, 196].forEach((f, i) => this.tone('triangle', f, f, 0.2, 0.16, t + i * 0.18)); break
        case 'tell': this.tone('square', 520, 520, 0.07, 0.1, t); this.tone('square', 780, 780, 0.09, 0.1, t + 0.09); break // wind-up cue
        case 'throw': this.tone('triangle', 500, 220, 0.18, 0.12, t); this.noise(0.1, 0.06, t); break
        case 'splat': this.noise(0.16, 0.14, t); this.tone('sine', 300, 90, 0.12, 0.1, t); break
        case 'bump': this.tone('triangle', 180, 90, 0.18, 0.15, t); this.noise(0.1, 0.08, t); break // rotator knock
        case 'push': this.tone('sawtooth', 110, 70, 0.2, 0.14, t); this.noise(0.12, 0.1, t); break // pusher slam
        case 'checkpoint': [660, 880, 1100].forEach((f, i) => this.tone('triangle', f, f, 0.16, 0.1, t + i * 0.09)); break
        default: break
      }
    } catch (e) { /* ignore */ }
  }

  tone(type, f0, f1, dur, vol, when) {
    const ctx = this.ctx
    const o = ctx.createOscillator(), g = ctx.createGain()
    o.type = type
    o.frequency.setValueAtTime(f0, when)
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), when + dur)
    g.gain.setValueAtTime(vol, when)
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur)
    o.connect(g); g.connect(this.sfxGain)
    o.start(when); o.stop(when + dur + 0.02)
  }

  noise(dur, vol, when) {
    const ctx = this.ctx
    const n = Math.max(1, Math.floor(ctx.sampleRate * dur))
    const buf = ctx.createBuffer(1, n, ctx.sampleRate)
    const d = buf.getChannelData(0)
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n)
    const s = ctx.createBufferSource(), g = ctx.createGain()
    s.buffer = buf; g.gain.value = vol
    s.connect(g); g.connect(this.sfxGain)
    s.start(when)
  }
}
