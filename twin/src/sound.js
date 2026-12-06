// Synthesized sound engine (pure WebAudio, no assets). No AudioContext until unlock().

const MUTE_KEY = 'twin-muted'
const MASTER_LEVEL = 0.6 // voices are mixed low; compressor keeps peaks near -12 dBFS

function readMuted() {
  try {
    return globalThis.localStorage?.getItem(MUTE_KEY) === '1'
  } catch {
    return false
  }
}

function writeMuted(v) {
  try {
    globalThis.localStorage?.setItem(MUTE_KEY, v ? '1' : '0')
  } catch {
    /* ignore */
  }
}

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))

export function createSound() {
  let ctx = null
  let master = null
  let noiseBuf = null
  let muted = readMuted()

  // ambient state
  let ambientWanted = false
  let ambientNodes = null

  // camera wind state
  let cam = null // { viewer, remove, lastPos, lastT, speed }
  let wind = null // { src, gain, filter }

  const ready = () => !!ctx && ctx.state !== 'closed'
  const canPlay = () => ready() && !muted

  function makeNoiseBuffer(c) {
    // 4s pink-ish noise (Paul Kellet filter), normalised.
    const len = c.sampleRate * 4
    const buf = c.createBuffer(1, len, c.sampleRate)
    const d = buf.getChannelData(0)
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0
    let peak = 0
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1
      b0 = 0.99886 * b0 + w * 0.0555179
      b1 = 0.99332 * b1 + w * 0.0750759
      b2 = 0.969 * b2 + w * 0.153852
      b3 = 0.8665 * b3 + w * 0.3104856
      b4 = 0.55 * b4 + w * 0.5329522
      b5 = -0.7616 * b5 - w * 0.016898
      const v = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362
      b6 = w * 0.115926
      d[i] = v
      peak = Math.max(peak, Math.abs(v))
    }
    const k = 0.9 / (peak || 1)
    for (let i = 0; i < len; i++) d[i] *= k
    return buf
  }

  function noiseSource(loop) {
    const s = ctx.createBufferSource()
    s.buffer = noiseBuf
    s.loop = !!loop
    return s
  }

  // Disconnect a chain once its source ends.
  function autoCleanup(src, nodes) {
    src.onended = () => {
      for (const n of nodes) {
        try { n.disconnect() } catch { /* ignore */ }
      }
    }
  }

  function tone({ freq, type = 'sine', t0, dur, peak, attack = 0.01, freqEnd, dest }) {
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.type = type
    o.frequency.setValueAtTime(freq, t0)
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t0 + dur)
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.linearRampToValueAtTime(peak, t0 + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    o.connect(g)
    g.connect(dest || master)
    o.start(t0)
    o.stop(t0 + dur + 0.05)
    autoCleanup(o, [o, g])
    return { osc: o, gain: g }
  }

  function unlock() {
    try {
      if (!ctx) {
        const AC = globalThis.AudioContext || globalThis.webkitAudioContext
        if (!AC) return
        ctx = new AC()
        const comp = ctx.createDynamicsCompressor()
        comp.threshold.value = -24
        comp.knee.value = 20
        comp.ratio.value = 6
        comp.attack.value = 0.005
        comp.release.value = 0.25
        master = ctx.createGain()
        master.gain.value = muted ? 0 : MASTER_LEVEL
        master.connect(comp)
        comp.connect(ctx.destination)
        noiseBuf = makeNoiseBuffer(ctx)
      }
      if (ctx.state === 'suspended') ctx.resume().catch(() => {})
      if (ambientWanted) startAmbient()
      if (cam) startWind()
    } catch {
      /* audio unavailable: stay silent */
    }
  }

  function setMuted(v) {
    muted = !!v
    writeMuted(muted)
    if (!master) return
    try {
      const now = ctx.currentTime
      master.gain.cancelScheduledValues(now)
      master.gain.setValueAtTime(master.gain.value, now)
      master.gain.linearRampToValueAtTime(muted ? 0 : MASTER_LEVEL, now + 0.15)
    } catch {
      /* ignore */
    }
  }

  // ---- ambient bed ----
  function startAmbient() {
    if (!ready() || ambientNodes) return
    const src = noiseSource(true)
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 600
    const g = ctx.createGain()
    g.gain.value = 0
    const lfo = ctx.createOscillator()
    const lfoDepth = ctx.createGain()
    lfo.frequency.value = 0.12
    lfoDepth.gain.value = 0.012
    lfo.connect(lfoDepth)
    lfoDepth.connect(g.gain)
    src.connect(lp)
    lp.connect(g)
    g.connect(master)
    const now = ctx.currentTime
    g.gain.setValueAtTime(0, now)
    g.gain.linearRampToValueAtTime(0.03, now + 1)
    src.start(now, Math.random() * 3)
    lfo.start(now)
    ambientNodes = { src, lfo, g, lp, lfoDepth }
  }

  function stopAmbient() {
    if (!ambientNodes) return
    const n = ambientNodes
    ambientNodes = null
    try {
      const now = ctx.currentTime
      n.g.gain.cancelScheduledValues(now)
      n.g.gain.setValueAtTime(n.g.gain.value, now)
      n.g.gain.linearRampToValueAtTime(0, now + 1)
      n.src.stop(now + 1.1)
      n.lfo.stop(now + 1.1)
      autoCleanup(n.src, [n.src, n.lfo, n.lp, n.g, n.lfoDepth])
    } catch {
      /* ignore */
    }
  }

  function ambient(on) {
    ambientWanted = !!on
    if (!ready()) return
    try {
      if (ambientWanted) startAmbient()
      else stopAmbient()
    } catch {
      /* ignore */
    }
  }

  // ---- camera wind ----
  function startWind() {
    if (!ready() || wind) return
    const src = noiseSource(true)
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 250
    filter.Q.value = 0.7
    const gain = ctx.createGain()
    gain.gain.value = 0
    src.connect(filter)
    filter.connect(gain)
    gain.connect(master)
    src.start(ctx.currentTime, Math.random() * 3)
    wind = { src, filter, gain }
  }

  function stopWind() {
    if (!wind) return
    const w = wind
    wind = null
    try {
      const now = ctx.currentTime
      w.gain.gain.cancelScheduledValues(now)
      w.gain.gain.setTargetAtTime(0, now, 0.1)
      w.src.stop(now + 0.6)
      autoCleanup(w.src, [w.src, w.filter, w.gain])
    } catch {
      /* ignore */
    }
  }

  function attachCamera(viewer) {
    if (cam) cam.remove()
    const state = { viewer, lastPos: null, lastT: 0, speed: 0, lastApply: 0, remove: null }
    const onPostRender = () => {
      try {
        if (!viewer || (viewer.isDestroyed && viewer.isDestroyed())) return
        const p = viewer.camera.positionWC
        const t = performance.now()
        if (state.lastPos) {
          const dt = (t - state.lastT) / 1000
          if (dt > 0.001) {
            const dx = p.x - state.lastPos.x
            const dy = p.y - state.lastPos.y
            const dz = p.z - state.lastPos.z
            const inst = Math.sqrt(dx * dx + dy * dy + dz * dz) / dt
            // smooth: fast attack-ish, slower release
            const a = inst > state.speed ? 0.25 : 0.08
            state.speed += (inst - state.speed) * a
          }
        }
        state.lastPos = { x: p.x, y: p.y, z: p.z }
        state.lastT = t
        if (!wind || t - state.lastApply < 50) return
        state.lastApply = t
        // log-scaled so both street-level and orbital flights stay in range
        const norm = clamp(Math.log10(1 + state.speed) / Math.log10(1 + 4000), 0, 1)
        const active = state.speed > 8
        const gain = active ? 0.015 + norm * 0.12 : 0
        const cutoff = 250 + norm * 1750 // capped at 2 kHz: never harsh
        const now = ctx.currentTime
        wind.gain.gain.setTargetAtTime(gain, now, 0.12)
        wind.filter.frequency.setTargetAtTime(cutoff, now, 0.12)
      } catch {
        /* ignore */
      }
    }
    if (!viewer || (viewer.isDestroyed && viewer.isDestroyed())) return () => {}
    const remove = viewer.scene.postRender.addEventListener(onPostRender)
    // render-on-demand: no frames fire once the camera stops, so fade the wind out on silence
    const idle = setInterval(() => {
      if (!state.lastPos || performance.now() - state.lastT < 250) return
      state.speed = 0
      state.lastPos = null
      if (wind && ctx) wind.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.2)
    }, 200)
    state.remove = () => {
      clearInterval(idle)
      try { remove() } catch { /* ignore */ }
      if (cam === state) cam = null
      stopWind()
    }
    cam = state
    if (ready()) startWind()
    return () => state.remove()
  }

  // ---- one-shots ----
  function click() {
    if (!canPlay()) return
    try {
      const t = ctx.currentTime
      const src = noiseSource(false)
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 2400
      bp.Q.value = 1.2
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(0.18, t + 0.003)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03)
      src.connect(bp)
      bp.connect(g)
      g.connect(master)
      src.start(t, Math.random() * 3, 0.05)
      autoCleanup(src, [src, bp, g])
      tone({ freq: 1400, t0: t, dur: 0.03, peak: 0.08, attack: 0.002, freqEnd: 900 })
    } catch {
      /* ignore */
    }
  }

  function toggle(on) {
    if (!canPlay()) return
    try {
      const t = ctx.currentTime
      const [a, b] = on ? [587.33, 880] : [880, 587.33]
      tone({ freq: a, t0: t, dur: 0.09, peak: 0.12, attack: 0.005 })
      tone({ freq: b, t0: t + 0.07, dur: 0.12, peak: 0.12, attack: 0.005 })
    } catch {
      /* ignore */
    }
  }

  function chime() {
    if (!canPlay()) return
    try {
      const t = ctx.currentTime
      const notes = [523.25, 659.25, 783.99] // C5 E5 G5
      notes.forEach((f, i) => {
        const t0 = t + i * 0.13
        tone({ freq: f, type: 'sine', t0, dur: 1.2, peak: 0.16, attack: 0.01 })
        tone({ freq: f * 2, type: 'triangle', t0, dur: 0.9, peak: 0.04, attack: 0.01 })
      })
    } catch {
      /* ignore */
    }
  }

  function rumble() {
    if (!canPlay()) return
    try {
      const t = ctx.currentTime
      const dur = 2.5
      const bus = ctx.createGain()
      bus.gain.setValueAtTime(0.0001, t)
      bus.gain.linearRampToValueAtTime(1, t + 0.5) // swell
      bus.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.6) // slow decay
      bus.connect(master)

      const sub = tone({ freq: 58, type: 'sine', t0: t, dur: dur + 0.5, peak: 0.45, attack: 0.4, freqEnd: 40, dest: bus })
      tone({ freq: 43, type: 'triangle', t0: t, dur: dur + 0.5, peak: 0.2, attack: 0.5, freqEnd: 38, dest: bus })

      // low rumbling noise
      const n1 = noiseSource(false)
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.setValueAtTime(220, t)
      lp.frequency.exponentialRampToValueAtTime(70, t + dur)
      const g1 = ctx.createGain()
      g1.gain.value = 0.9
      n1.connect(lp)
      lp.connect(g1)
      g1.connect(bus)
      n1.start(t, 0, dur + 0.6)

      // crackle: random short bursts, density and level fade out
      const n2 = noiseSource(false)
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 1100
      bp.Q.value = 0.8
      const g2 = ctx.createGain()
      g2.gain.setValueAtTime(0, t)
      for (let i = 0; i < 45; i++) {
        const at = t + 0.1 + Math.random() * (dur - 0.3)
        const amp = (0.05 + Math.random() * 0.14) * (1 - (at - t) / (dur + 0.5))
        g2.gain.setValueAtTime(0, at)
        g2.gain.linearRampToValueAtTime(amp, at + 0.004)
        g2.gain.linearRampToValueAtTime(0, at + 0.02 + Math.random() * 0.03)
      }
      n2.connect(bp)
      bp.connect(g2)
      g2.connect(bus)
      n2.start(t, 0, dur + 0.6)

      // subtle low alarm pulses
      const alarm = ctx.createOscillator()
      const lpA = ctx.createBiquadFilter()
      const gA = ctx.createGain()
      alarm.type = 'square'
      alarm.frequency.value = 190
      lpA.type = 'lowpass'
      lpA.frequency.value = 500
      gA.gain.setValueAtTime(0, t)
      for (let i = 0; i < 4; i++) {
        const at = t + 0.6 + i * 0.55
        gA.gain.setValueAtTime(0, at)
        gA.gain.linearRampToValueAtTime(0.035, at + 0.03)
        gA.gain.linearRampToValueAtTime(0, at + 0.3)
      }
      alarm.connect(lpA)
      lpA.connect(gA)
      gA.connect(bus)
      alarm.start(t)
      alarm.stop(t + dur + 0.6)

      const all = [bus, sub.osc, n1, lp, g1, n2, bp, g2, alarm, lpA, gA]
      n1.onended = () => {
        for (const n of all) {
          try { n.disconnect() } catch { /* ignore */ }
        }
      }
    } catch {
      /* ignore */
    }
  }

  function tourStart() {
    if (!canPlay()) return
    try {
      const t = ctx.currentTime
      const riseDur = 1.5
      const src = noiseSource(false)
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.Q.value = 2
      bp.frequency.setValueAtTime(200, t)
      bp.frequency.exponentialRampToValueAtTime(4000, t + riseDur)
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(0.28, t + riseDur * 0.95)
      g.gain.linearRampToValueAtTime(0, t + riseDur + 0.08)
      src.connect(bp)
      bp.connect(g)
      g.connect(master)
      src.start(t, Math.random() * 2, riseDur + 0.15)
      autoCleanup(src, [src, bp, g])
      // soft sub hit as the riser lands
      tone({ freq: 70, type: 'sine', t0: t + riseDur - 0.05, dur: 0.8, peak: 0.4, attack: 0.02, freqEnd: 34 })
    } catch {
      /* ignore */
    }
  }

  return {
    unlock,
    setMuted,
    get muted() {
      return muted
    },
    attachCamera,
    ambient,
    click,
    toggle,
    chime,
    rumble,
    tourStart,
  }
}
