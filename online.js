// Two-player invite rooms. Only the host resolves turns and rolls dice.
// The fragment key stays in the browsers. The relay sees a random topic and ciphertext.
const online = (() => {
  let seat = -1, client, topic, key, self, peer, connected=false, lastSeen=0
  let ready=false, otherReady=false, live=false, pending=false, rev=0, lastRequest=0
  let outgoing=Promise.resolve(), incoming=Promise.resolve(), timerId, lastNotice='', startedAt
  const byId=id=>document.getElementById(id)
  const randomHex=length=>Array.from(crypto.getRandomValues(new Uint8Array(length)),n=>n.toString(16).padStart(2,'0')).join('')
  const decodeHex=str=>new Uint8Array(str.match(/../g).map(x=>parseInt(x,16)))
  const encoder=new TextEncoder(),decoder=new TextDecoder()
  const here=()=>connected && !!peer && Date.now()-lastSeen<18000
  const canPlay=()=>live&&here()&&!pending&&seat===side
  const cleanRoster=(s,r)=>Array.isArray(r)&&r.length===lists[s].length&&r.every((n,j)=>Number.isInteger(n)&&n>=0&&n<=lists[s][j][6])&&sum(r)>0&&sum(r)<=16&&spent(s,r)<=140
  function send(data){
    if(!connected)return
    const plain=encoder.encode(JSON.stringify({...data,from:self,to:peer,seat}))
    outgoing=outgoing.then(async()=>{
      const iv=crypto.getRandomValues(new Uint8Array(12))
      const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,plain)
      const packet=new Uint8Array(12+encrypted.byteLength)
      packet.set(iv);packet.set(new Uint8Array(encrypted),12)
      if(connected)client.publish(topic,packet,{qos:0,retain:false})
    }).catch(()=>{lastSeen=0;status()})
  }
  function status(){
    if(seat<0)return
    byId('buildButton').textContent='Leave room';const paired=here()
    const state=!connected?'Connecting to relay…':paired?'Friend connected':peer?'Connection lost · waiting to reconnect…':seat?'Waiting for host…':'Waiting for your friend…'
    const label=sides[seat]+' · '+state
    byId('roomStatus').textContent=label
    byId('netStatus').textContent=label
    byId('netHelp').textContent=lastNotice||(!paired&&Date.now()-startedAt>18000?
      (seat?'Keep this tab open. Check that the host still has this room open.':'Keep this tab open. If your friend cannot connect, try the alternate relay.') :
      (live?'Keep this tab open until the battle ends.':paired?(otherReady?'Your friend is ready.':'Choose your army, then click Ready.') :
      seat?'Your army is Ember Brood. Keep the invitation private.':'Copy this link and send it to one friend. Keep this tab open.'))
    byId('altRelay').hidden=!!seat||!!peer||Date.now()-startedAt<18000
    if(live){
      if(!busy&&!over){
        end.disabled=!canPlay()
        brace.disabled=!canPlay()||!sel.a
      }
      return
    }
    byId('copyInvite').disabled=!connected
    launch.textContent=ready?'Ready ✓ · Undo':'Ready →'
    launch.disabled=!ready&&(!paired||!sum(draft[seat]))
    rows.inert=ready
    byId('balanced').disabled=byId('clearArmy').disabled=ready
    byId('budgets').textContent=sum(draft[seat])+' / 16 units · '+(140-spent(seat,draft[seat]))+' points left'
  }
  function pulse(){
    if(!connected)return
    send({type:'pulse',ready,roster:ready?draft[seat]:null,live,rev})
  }
  function tick(){
    const wasWaiting=pending
    if(pending&&Date.now()-lastRequest>12000){pending=false;send({type:'sync'})}
    status();pulse()
    if(live&&!busy&&!over&&(!here()||wasWaiting!==pending))draw()
  }
  function toggle(){
    if(live||(!ready&&!here())||!cleanRoster(seat,draft[seat]))return
    sound.start()
    ready=!ready
    status();pulse();tryStart()
  }
  function tryStart(){
    if(seat!==0||live||!ready||!otherReady||!here())return
    live=true
    chosen=draft.map(a=>a.slice())
    byId('netBar').hidden=false
    sound.play('deploy')
    start(3);status();snapshot()
  }
  function snapshot(event=null){
    if(seat!==0||!live||busy)return
    send({type:'state',rev,chosen,units,side,round,points,feed:feed.slice(0,14),over,
      result:over?[outcome.textContent,summary.textContent]:null,event})
  }
  // Send sampled rigid body transforms so the remote dice show the host's actual throw.
  function pack(roll){
    if(!roll)return null
    return {values:roll.values,frames:roll.frames.filter((_,i,a)=>i%4===0||i===a.length-1)
      .map(frame=>frame.map(([p,q])=>[...p,...q].map(v=>Math.round(v*10000))))}
  }
  function unpack(roll,count){
    if(!roll||!Array.isArray(roll.values)||roll.values.length!==count||
      !roll.values.every(v=>Number.isInteger(v)&&v>=1&&v<=6)||
      !Array.isArray(roll.frames)||!roll.frames.length||roll.frames.length>100)return null
    const frames=roll.frames.map(frame=>{
      if(frame.length!==count)throw Error('bad dice')
      return frame.map(row=>{
        if(row.length!==7||!row.every(Number.isFinite))throw Error('bad position')
        const [x,y,z,a,b,c,d]=row.map(v=>v/10000)
        return [new V(x,y,z),new T.Quaternion(a,b,c,d).normalize()]
      })
    })
    return {frames,values:roll.values}
  }
  function legal(i,k){
    const u=at(i)
    return Number.isInteger(i)&&Number.isInteger(k)&&k>=0&&k<187&&u&&u.s===side&&u.a>0&&
      (i===k||moves(u).includes(k)||shot(u,at(k)))
  }
  async function execute(i,k){
    if(!live||busy||over||seat!==0)return
    if(k===-1){pass();rev++;snapshot();return}
    if(!legal(i,k)){snapshot();return}
    if(inspecting)view(0)
    sel=at(i)
    const target=at(k)
    let roll=null
    if(target&&target!==sel){
      for(let j=0;j<32&&!roll;j++)roll=toss(sel.d)
      if(!roll){snapshot();return}
    }
    await act(k,roll)
    rev++
    snapshot({i,k,roll:pack(roll)})
  }
  function command(k){
    if(seat<0)return k===-1?pass():act(k)
    if(!canPlay()||over||busy)return
    if(!seat)return execute(sel.i,k)
    pending=true;lastRequest=Date.now()
    send({type:'order',rev,i:sel.i,k})
    draw()
  }
  function validState(m){
    return Number.isInteger(m.rev)&&m.rev>=0&&[0,1].includes(m.side)&&Number.isInteger(m.round)&&m.round>=1&&m.round<=8&&
      [0,1].every(s=>cleanRoster(s,m.chosen[s]))&&Array.isArray(m.points)&&m.points.length===2&&m.points.every(Number.isInteger)&&
      Array.isArray(m.feed)&&m.feed.every(f=>typeof f==='string')&&Array.isArray(m.units)&&m.units.length>0&&m.units.length<=32&&
      new Set(m.units.map(u=>u.i)).size===m.units.length&&m.units.every(u=>{
        if(![0,1].includes(u.s)||!Number.isInteger(u.i)||u.i<0||u.i>=187||walls.includes(u.i))return false
        const spec=lists[u.s].find(r=>r[0]===u.n)
        return spec&&Number.isInteger(u.h)&&u.h>0&&u.h<=spec[2]&&u.max===spec[2]&&u.v===spec[3]&&u.r===spec[4]&&u.d===spec[5]&&[0,1,2].includes(u.a)&&
          (u.yaw===undefined||Number.isFinite(u.yaw))
      })
  }
  async function receiveState(m){
    if(!validState(m)||m.rev<rev)return
    if(live&&m.rev===rev){if(pending){pending=false;draw()}return}
    const initial=!live,prevSide=side
    if(initial){
      live=true;chosen=m.chosen;ready=true
      byId('netBar').hidden=false
      sound.play('deploy');start(3)
    }
    const e=m.event
    if(inspecting)view(0)
    if(!initial&&m.rev===rev+1&&e&&legal(e.i,e.k)&&!document.hidden){
      sel=at(e.i)
      const dice=unpack(e.roll,sel.d)
      if(!at(e.k)||e.i===e.k||dice)await act(e.k,dice)
    }
    rev=m.rev;pending=false
    units=m.units;side=m.side;points=m.points;round=m.round;feed=m.feed;over=!!m.over
    sel=team(side).find(u=>u.a)||team(side)[0]||units[0]
    if(!initial&&prevSide!==side)sound.play('turn')
    draw();status()
    if(over&&m.result&&!result.open){
      outcome.textContent=m.result[0];summary.textContent=m.result[1];result.showModal()
    }
  }
  async function receive(m){
    if(!m||m.seat!==1-seat||typeof m.from!=='string'||(m.to&&m.to!==self))return
    if(peer&&peer!==m.from)return
    if(!peer&&m.type!=='pulse'&&m.type!=='state')return
    const wasHere=here(),first=!peer
    peer=m.from;lastSeen=Date.now()
    if(first||!wasHere){lastNotice='';status();pulse();if(live&&!busy)draw()}
    if(m.type==='pulse'){
      if(!live){
        otherReady=!!m.ready&&cleanRoster(1-seat,m.roster)
        if(otherReady)draft[1-seat]=m.roster
        status();tryStart()
      }
      if(!seat&&live&&(!m.live||m.rev!==rev))snapshot()
      if(seat&&m.live&&(!live||m.rev>rev))send({type:'sync'})
    }else if(!seat&&m.type==='sync')snapshot()
    else if(!seat&&m.type==='order'&&live){
      if(m.rev===rev&&side===1&&!over&&!busy)await execute(m.i,m.k)
      else snapshot()
    }else if(seat&&m.type==='state')await receiveState(m)
    else if(m.type==='leave'){lastSeen=0;lastNotice='Your friend left this room.';status();if(live&&!busy)draw()}
  }
  async function openRoom(invite,relay=0){
    if(seat>=0)return
    if(!globalThis.mqtt||!globalThis.crypto?.subtle){
      byId('netError').textContent='Online play needs a secure connection. Reload the public game and try again.'
      return
    }
    seat=invite?1:0
    startedAt=Date.now()
    const token=invite||relay+randomHex(16)+randomHex(32)
    const code=token.slice(1,33)
    topic='riftfall/v1/'+code
    self=randomHex(16)
    if(seat)try{
      const id='riftfall.join.'+code
      self=sessionStorage.getItem(id)||self;sessionStorage.setItem(id,self)
    }catch{}
    byId('inviteURL').value=location.href.split('#')[0]+'#join='+token
    for(const el of [match,f0,f1,cancelArmy,byId('inviteFriend')])el.hidden=true
    byId('inviteTools').hidden=!!seat
    byId('netLobby').hidden=false
    byId('buildTitle').textContent=seat?'Join battle':'Invite a friend'
    chooseArmy(seat);status()
    key=await crypto.subtle.importKey('raw',decodeHex(token.slice(33)),'AES-GCM',false,['encrypt','decrypt'])
    client=mqtt.connect(['wss://broker.emqx.io:8084/mqtt','wss://broker.hivemq.com:8884/mqtt'][+token[0]],{
      clientId:'rf'+randomHex(10),protocolVersion:4,reconnectPeriod:2500,connectTimeout:9000,
      clean:true,keepalive:25,resubscribe:false,queueQoSZero:false
    })
    client.on('connect',()=>client.subscribe(topic,{qos:0},(err,grants)=>{
      if(err||grants?.[0]?.qos===128)return
      connected=true;status();pulse()
    }))
    client.on('error',()=>{connected=false;status()})
    client.on('close',()=>{connected=false;status();if(live&&!busy)draw()})
    client.on('message',(name,packet)=>{
      if(name!==topic||packet.length<29||packet.length>80000)return
      incoming=incoming.then(async()=>{
        const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:packet.slice(0,12)},key,packet.slice(12))
        await receive(JSON.parse(decoder.decode(bytes)))
      }).catch(()=>{})
    })
    timerId=setInterval(tick,4000)
    window.addEventListener('pagehide',()=>{send({type:'leave'})})
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)pulse()})
  }
  async function copy(){
    const input=byId('inviteURL')
    try{await navigator.clipboard.writeText(input.value);byId('copyInvite').textContent='Copied ✓'}
    catch{input.focus();input.select();byId('copyInvite').textContent='Select & copy'}
  }
  function leave(){
    if(!over&&live&&!confirm('Leave this battle and return to the army builder?'))return
    send({type:'leave'})
    clearInterval(timerId)
    outgoing.finally(()=>{client?.end(true);history.replaceState(null,'',location.pathname+location.search);location.reload()})
  }
  function init(){
    const m=location.hash.match(/^#join=([01][a-f0-9]{96})$/)
    if(m)openRoom(m[1])
    else if(location.hash==='#alternate'){history.replaceState(null,'',location.pathname+location.search);openRoom(null,1)}
  }
  return {init,openRoom,copy,leave,status,toggle,command,canPlay,
    get active(){return seat>=0},get me(){return seat},get waiting(){return pending||!here()}}
})()

