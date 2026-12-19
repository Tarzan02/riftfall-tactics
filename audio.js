// Riftfall: Ash District. Original synth score and procedural foley.
const sound = (() => {
  const prefs = { music: 32, effects: 65, mute: false }
  const key = 'riftfall.audio.v1'
  try {
    const saved = JSON.parse(localStorage.getItem(key))
    if (saved) {
      for (const id of ['music','effects']) {
        if (Number.isFinite(saved[id])) prefs[id] = Math.min(100,Math.max(0,saved[id]))
      }
      prefs.mute = saved.mute === true
    }
  } catch {}
  let ac, master, music, effects, noise, next, index=0
  const get = id => document.getElementById(id)
  function sync() {
    for (const id of ['music','effects']) {
      get(id+'Level').value = prefs[id]
      get(id+'Value').textContent = prefs[id]+'%'
    }
    get('muteAll').checked = prefs.mute
    document.querySelectorAll('.audioButton').forEach(b => {
      b.textContent = prefs.mute || !(prefs.music || prefs.effects) ? '♪ Muted' : '♪ Audio'
    })
    if (!ac) return
    const now = ac.currentTime
    music.gain.setTargetAtTime(prefs.music/100,now,.035)
    effects.gain.setTargetAtTime(prefs.effects/100,now,.018)
    master.gain.setTargetAtTime(prefs.mute ? 0 : .8,now,.012)
  }
  function start() {
    if (!ac) {
      try {
        ac = new AudioContext()
        master = ac.createGain()
        music = ac.createGain()
        effects = ac.createGain()
        const limit = ac.createDynamicsCompressor()
        limit.threshold.value = -12
        limit.ratio.value = 6
        music.connect(master)
        effects.connect(master)
        master.connect(limit).connect(ac.destination)
        noise = ac.createBuffer(1,ac.sampleRate*2,ac.sampleRate)
        const data = noise.getChannelData(0)
        for (let i=0;i<data.length;i++) data[i] = 2*Math.random()-1
        for (const bus of [music,effects,master]) bus.gain.value = 0
        sync()
        next = ac.currentTime+.06
        setInterval(schedule,80)
        schedule()
      } catch {
        get('audioHelp').textContent = 'Audio unavailable in this browser.'
        return
      }
    }
    if (!document.hidden && ac.state==='suspended') ac.resume().catch(()=>{})
  }
  function voice(bus,t,type,hz,end,duration,level,attack=.004) {
    const env = ac.createGain()
    let src
    if (type==='noise') {
      src = ac.createBufferSource()
      src.buffer = noise
      const filter=ac.createBiquadFilter()
      filter.type='bandpass'
      filter.Q.value=.67
      filter.frequency.setValueAtTime(hz,t)
      filter.frequency.exponentialRampToValueAtTime(end,t+duration)
      src.connect(filter).connect(env)
    } else {
      src=ac.createOscillator()
      src.type=type
      src.frequency.setValueAtTime(hz,t)
      src.frequency.exponentialRampToValueAtTime(end,t+duration)
      src.connect(env)
    }
    env.gain.setValueAtTime(0,t)
    env.gain.linearRampToValueAtTime(level,t+attack)
    env.gain.exponentialRampToValueAtTime(.0001,t+duration)
    env.connect(bus)
    src.start(t)
    src.stop(t+duration+.01)
  }

  // 80 BPM, sixteen bars. Low fifths, interlocking pulses and a delayed lead.
  const roots=[38,38,34,34,41,41,36,36,38,38,34,31,33,33,36,36]
  const theme=[69,72,74,76,77,76,72,67,69,65,62,65,64,69,67,64]
  const pitch = n=>440*2**((n-69)/12)
  function schedule() {
    if (document.hidden || ac.state==='closed') return
    if (next<ac.currentTime) next=ac.currentTime+.02
    while (next<ac.currentTime+.25) {
      const bar=Math.floor(index/8)%16, beat=index%8, root=roots[bar], t=next
      const note=(n,delay,dur,vol,attack=.01,type='sine')=>{
        const f=pitch(n)
        voice(music,t+delay,type,f,f*1.002,dur,vol,attack)
      }
      if (!beat) {
        note(root,0,4.7,.28,.19,'triangle')
        note(root+12,.02,5.7,.16,.65)
        note(root+19,.09,5.1,.113,.86)
        note(root+24,.23,4.7,.06,.67)
      }
      if ([0,3,6].includes(beat)) {
        voice(music,t,'sine',116,39,.47,beat?.105:.21)
        note(root+(beat===3?19:12),.03,.56,.075,.018,'triangle')
      }
      if (beat===4 || (bar%4===3 && beat===7)) {
        voice(music,t,'noise',1280,220,.43,.083)
        voice(music,t,'triangle',152,68,.32,.065)
      }
      if (bar>=4 && beat%2===1) voice(music,t,'noise',6200,3400,.108,.031)
      if (beat===2 || (bar%2===0 && beat===6)) {
        const n=theme[bar]+(beat===6?-12:0)
        note(n,0,2.5,.081,.09,'triangle')
        note(n,.563,2.2,.041,.13)
        note(n+12,.005,.79,.019)
      }
      index=(index+1)%128
      next+=.375
    }
  }
  function play(id,u) {
    if (!ac || prefs.mute || !prefs.effects || document.hidden) return
    const t=ac.currentTime+.008
    const tone=(f,end,d,v,delay=0,w='sine')=>voice(effects,t+delay,w,f,end,d,v)
    const hiss=(f,end,d,v,delay=0)=>tone(f,end,d,v,delay,'noise')
    const boom=(v)=>{tone(132,31,.84,v);hiss(1450,94,1.1,v);hiss(4600,480,.19,v*.65)}
    switch (id) {
      case 'select': tone(620,830,.108,.105);break
      case 'brace': hiss(2600,900,.18,.32);tone(380,168,.24,.2,.07,'triangle');break
      case 'turn': tone(330,330,.36,.13);tone(494,494,.5,.12,.13);break
      case 'deploy': [147,220,294,440].forEach((f,i)=>tone(f,f,.94,.15,i*.095,'triangle'));break
      case 'finish': [220,294,349,440,587].forEach((f,i)=>tone(f,f,1.65,.22,i*.16,'triangle'));break
      case 'step':
        if (u.n==='Razorwing') hiss(470,1800,.5,.32)
        else if (tank(u.n)) {tone(83,46,.33,.235,0,'triangle');hiss(1200,260,.23,.29);hiss(2400,750,.13,.16,.09)}
        else {tone(u.max>10?84:138,49,.23,u.max>10?.46:.22);hiss(u.s?2900:1350,280,.186,.26)}
        break
      case 'dice': {
        const f=950+Math.random()*880
        hiss(4300,1750,.059,.4)
        tone(f,f*.72,.063,.147,0,'triangle')
        tone(f*.38,f*.28,.083,.17)
        break
      }
      case 'melee': hiss(440,4100,.23,.55);tone(285,56,.35,.32,.053,'triangle');break
      case 'fire':
        if (u.s) {hiss(3000,410,.6,.46);tone(710,74,.49,.22,0,'triangle')}
        else if (tank(u.n)||u.n==='Mortar Crew') boom(.82)
        else for(let j=0;j<(u.n==='Longshot'?1:3);j++){
          hiss(3900,170,.345,.57,j*.077)
          tone(222,49,.24,.38,j*.077,'triangle')
        }
        break
      case 'miss': hiss(3800,850,.27,.23);break
      case 'hit': hiss(2160,118,.46,.46);tone(128,42,.37,.4);tone(768,490,.24,.096,.025);break
      case 'kill': boom(.76);hiss(5000,750,.73,.27,.13);break
    }
  }
  function set(id,v) {
    prefs[id]=v
    try { localStorage.setItem(key,JSON.stringify(prefs)) } catch {}
    sync()
    start()
  }
  document.addEventListener('visibilitychange',()=>{
    if (!ac) return
    if (document.hidden) ac.suspend().catch(()=>{})
    else ac.resume().catch(()=>{})
  })
  sync()
  return {start,play,set,open(){start();get('audioPanel').showModal()}}
})()
