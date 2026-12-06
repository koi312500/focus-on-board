if (typeof importScripts === 'function') importScripts('core.js','ticket.js')
const api = globalThis.browser || chrome
const alarm = 'focus-goal'
function flightAt(url) {
  const m=/^https:\/\/(?:www\.)?flightradar24\.com\/([a-z0-9-]{2,12})\/([0-9a-f]{6,12})\/?(?:[?#].*)?$/i.exec(url||'')
  return m && {flight:m[1].toUpperCase(),key:m[2].toLowerCase(),url:url.split(/[?#]/)[0]}
}
async function save(state){
  await api.storage.local.set({state})
  return {state}
}
async function sync(s) {
  const running = Boolean(s?.start && s.end!=null)
  const deadline=running?focusDeadline(s):null
  const due = running && Date.now() >= deadline
  if (running && !due) await api.alarms.create(alarm,{when:deadline})
  else await api.alarms.clear(alarm)
  await api.action.setBadgeBackgroundColor({color:'#146555'})
  await api.action.setBadgeText({text:s?.pausedAt?'Ⅱ':due?'✓':s?.start?'ON':s?'PIN':''})
}
function human(ms){
  const sec=Math.floor(ms/1000)
  return [Math.floor(sec/3600)?Math.floor(sec/3600)+'시간':'',Math.floor(sec/60)%60?Math.floor(sec/60)%60+'분':'',sec%60 || sec===0?sec%60+'초':''].filter(Boolean).join(' ')
}
function discordBody(event,at,s){
  const test=event==='test',start=event==='start'
  const field=(name,value,inline=true)=>({name,value,inline})
  const km=n=>Number.isFinite(n)?n.toLocaleString('en-US')+' km':'확인 불가'
  const flight=flightAt(s.map)
  const embed={
    author:{name:'Focus On Board  /  '+(test?'연결 확인':start?'BOARDING':s.landed?'ARRIVAL':'EARLY EXIT')},
    color:test?0x7289da:start?0x29b8a5:s.landed?0xf3b561:0xf07b63,
    title:test?'✈  Discord 연결 테스트':(start?'✈  집중 시작':s.landed?'🛬  착륙했어요!!':'🪂  긴급 탈출 선언!!')+'  ·  '+s.flight,
    timestamp:new Date(at).toISOString(),
    footer:{text:test?'실제 집중 기록에는 포함되지 않습니다.':'Focus On Board  •  '+(start?'집중 세션':s.landed?(s.watch?.stopReason==='altitude'?'고도 0 연속 확인':'지상 속도 0 연속 확인'):'직접 종료')}
  }
  if(test){
    embed.description='이 메시지가 보이면 Focus On Board 웹훅이 정상적으로 연결된 것입니다.'
  }else{
    if(flight){
      embed.url=flight.url
      embed.description='[Flightradar24에서 항공편 보기 ↗]('+flight.url+')'
    }
    const route=s.route?s.route.join(' → '):'노선 미확인'
    embed.title+='  |  '+route
    if(s.isScheduled)embed.title+=' (예상)'
    const dist=flightDistances(s)
    const info=[
      field((!s.actual && s.scheduledDeparture?'출발 (예상) · ':'실제 출발 · ')+(s.route?.[0]||'출발지'),s.actual||s.scheduledDeparture||'미확인'),
      field((s.isScheduled?'도착 (예상) · ':'도착 예정 · ')+(s.route?.[1]||'도착지'),s.screenEta||'미확인'),
      field('예상 총거리',km(dist.totalKm)),
      field(s.isScheduled?'현재 이동 거리':'출발 후 비행',km(dist.flown)),
      field('남은 거리',km(dist.left))
    ]
    embed.fields=start?[...info,
      field(s.isScheduled?'도착까지 (예상)':'남은 비행 시간',s.end==null?'확인 중':human(Math.max(0,s.end-at))+'  ·  <t:'+Math.floor(s.end/1000)+':R>')
    ]:[
      field('📚 순집중 시간',human(studyTime(s,at))),
      field('🍱 기내식 시간',human(restTime(s,at))),
      field('세션 중 이동',km(distanceSinceStart(s))+(s.staleDistance && distanceSinceStart(s)!=null?' (마지막 확인)':''))
    ]
    if(start && s.staleDistance)embed.footer.text+='  ·  마지막 확인 거리'
    if(!start){
      delete embed.author
      delete embed.description
      delete embed.footer
      delete embed.timestamp
    }
  }
  return {username:'Focus On Board',embeds:[embed],allowed_mentions:{parse:[]}}
}
async function postEvent(u,event,at,s){
  const discord=isDiscord(u)
  const data={event,timestamp:new Date(at).toISOString(),elapsedSeconds:Math.floor(studyTime(s,at)/1000)}
  if(discord)u.searchParams.set('wait','true')
  const payload=discord?discordBody(event,at,s):data
  let body=JSON.stringify(payload),headers={'Content-Type':'application/json'}
  if(discord && !['test'].includes(event) && typeof OffscreenCanvas!=='undefined'){
    try{
      const blob=await ticketImage(s,event)
      const file='focus-on-board.png'
      const form=new FormData()
      const card=structuredClone(payload)
      card.embeds[0].image={url:'attachment://'+file}
      card.attachments=[{id:0,filename:file,description:'Focus On Board '+s.flight+' · '+(s.route?.join(' → ')||'노선 미확인')}]
      form.append('payload_json',JSON.stringify(card))
      form.append('files[0]',blob,file)
      body=form
      headers={}
    }catch{ /* Text fields still contain the full flight summary. */ }
  }
  let result
  try{
    result=await fetch(u.href,{method:'POST',headers,
      body,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
      cache:'no-store',signal:AbortSignal.timeout(8000)})
  }catch{throw Error('전송 확인 실패 · 네트워크 또는 시간 초과')}
  if(!result.ok)throw Error('전송 실패 · HTTP '+result.status)
  if(!discord)return null
  const receipt=await result.json().catch(()=>null)
  if(!/^\d{15,22}$/.test(receipt?.id)||!/^\d{15,22}$/.test(receipt?.channel_id))
    throw Error('전송 확인 실패 · 메시지 ID 없음')
  let guild=receipt.guild_id
  if(!guild){
    try{
      const info=await fetch(u.origin+u.pathname,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(4000)})
      if(info.ok)guild=(await info.json()).guild_id
    }catch{}
  }
  return {id:receipt.id,channel:receipt.channel_id,guild:/^\d{15,22}$/.test(guild)?guild:null}
}

async function handle(msg) {
  const {state={}} = await api.storage.local.get('state')
  const s=state.session
  const w=s?.watch
  if(msg.type==='card'){
    if(!w || msg.token!==w.token || msg.tab!==w.tab || s.id!==msg.id)throw Error('연결이 종료됐습니다.')
    if(msg.command==='mini'){
      await api.windows.create({type:'popup',url:api.runtime.getURL('index.html#mini'),width:400,height:640})
      return {ok:true}
    }
    if(!['start','stop','pause','resume'].includes(msg.command))throw Error('지원하지 않는 동작입니다.')
    msg={type:msg.command,id:s.id}
  }
  if(msg.type==='testHook'){
    const {endpoint}=await api.storage.local.get('endpoint')
    if(!endpoint || !state.hookHost)throw Error('먼저 웹훅 주소를 저장하세요.')
    const u=hookURL(endpoint)
    if(!isDiscord(u))throw Error('테스트 전송은 Discord 전용입니다.')
    if(!await api.permissions.contains(hookPermission(u)))throw Error('전송 권한을 허용하세요.')
    try{
      state.hookReceipt=await postEvent(u,'test',Date.now(),{})
      state.hookStatus='테스트 확인 완료'
    }catch(e){state.hookStatus=e.message;delete state.hookReceipt}
    return save(state)
  }
  if(msg.type==='display'){
    state.showCard=msg.enabled===true
    return save(state)
  }
  if(msg.type==='hook'){
    const u=msg.url?hookURL(msg.url):null
    if(u && !await api.permissions.contains(hookPermission(u)))throw Error('웹훅 권한을 확인하세요.')
    const {endpoint}=await api.storage.local.get('endpoint')
    await api.storage.local.set({endpoint:u?.href||''})
    if(endpoint && new URL(endpoint).origin!==u?.origin){
      await api.permissions.remove({origins:[new URL(endpoint).origin+'/*']}).catch(()=>{})
    }
    state.hookHost=u?.hostname||''
    state.hookStatus=''
    delete state.hookReceipt
    return save(state)
  }
  if(msg.type==='unbind' || msg.type==='detach' || msg.type==='gone'){
    if(!w || (msg.type==='unbind' && msg.id!==s.id) ||
       (msg.type==='detach' && msg.token!==w.token) ||
       (msg.type==='gone' && msg.tab!=null && msg.tab!==w.tab))return {state}
    delete s.watch
    s.disconnected=true
    return save(state)
  }
  if(msg.type==='bind'){
    const target=flightAt(msg.url)
    if(!target || !msg.tab || !msg.token)throw Error('실시간 항공편 탭을 확인하세요.')
    if(s && (s.id!==msg.id || flightAt(s.map)?.key!==target.key || flightAt(s.map)?.flight!==target.flight))
      throw Error('고정한 항공편과 다릅니다. 원래 항공편을 선택하세요.')
    if(!s && msg.id)throw Error('이미 종료된 세션입니다.')
    const next=s?state:change(state,{type:'pin',data:{...target,goal:msg.goal,eta:null,etd:null}},Date.now())
    if(!next.session.timeSource && !next.session.start)next.session.eta=null
    next.session.followEta=true
    next.session.watch={tab:msg.tab,token:msg.token}
    next.session.disconnected=false
    const first=msg.initial||{}
    const now=Date.now()
    const linkedAt=Number.isFinite(msg.requestedAt)?Math.max(now-2500,Math.min(now,msg.requestedAt)):now
    applyTiming(next.session,first,next.session.start?now:linkedAt)
    next.session.timeChanged=now
    checkStop(next.session,first,now)
    if(next.session.start){
      await save(next)
      await sync(next.session)
      return {state:next}
    }
    state.session=next.session
    msg={type:'start',id:next.session.id,linked:true,requestedAt:linkedAt}
  }
  if(msg.type==='reading'){
    const target=flightAt(msg.url)
    if(!w || w.tab!==msg.tab || w.token!==msg.token || !target ||
       target.key!==flightAt(s.map)?.key || target.flight!==flightAt(s.map)?.flight)
      throw Error('연결이 종료됐습니다.')
    applyTiming(s,msg,Date.now())
    if(msg.etd)s.screenEtd=msg.etd.slice(0,32)
    s.staleEtd=!msg.etd
    s.timeChanged=Date.now()
    if(checkStop(s,msg,s.timeChanged)){
      msg={type:'stop',id:s.id,auto:true}
    }else{
      await save(state)
      await sync(s)
      return {state}
    }
  }
  if (msg.type==='restore') {
    await sync(state.session)
    return {state}
  }
  const at=Date.now()
  const startAt=msg.type==='start' && msg.linked && Number.isFinite(msg.requestedAt) && msg.requestedAt>=at-3000 && msg.requestedAt<=at?msg.requestedAt:at
  const next = change(state,msg,startAt)
  await api.storage.local.set({state:next})
  const warnings=[]
  try { await sync(next.session) } catch(e) { warnings.push('목표 배지 갱신 실패') }
  if (['start','stop'].includes(msg.type)) {
    const start = msg.type==='start'
    const s = start?next.session:state.session
    try {
      await api.notifications.create('focus-'+s.id+msg.type,{
        type:'basic', iconUrl:api.runtime.getURL('icon.png'),
        title:start?'집중 시작':msg.auto?'🛬 착륙했어요!!':'🪂 긴급 탈출 선언!!',
        message:s.flight+' · '+(start?(s.end==null?'ETA 확인 중':'목표 '+next.session.goal+'분'):Math.floor(next.history[0].studyMs/60000)+'분 집중')
      })
    } catch(e) { warnings.push('시스템 알림 권한을 확인하세요.') }
    if(next.hookHost){
      const at=start?s.start:next.history[0].stop
      try{
        const {endpoint}=await api.storage.local.get('endpoint')
        const u=hookURL(endpoint)
        if(u.hostname!==next.hookHost || !await api.permissions.contains(hookPermission(u)))throw Error()
        next.hookReceipt=await postEvent(u,msg.type,at,{...s,landed:msg.auto===true,detectedAt:msg.auto?s.timeChanged??at:null})
        next.hookStatus=(start?'시작':'종료')+' 전송 완료'
      }catch(e){
        delete next.hookReceipt
        next.hookStatus=(start?'시작':'종료')+' · '+(e.message?.startsWith('전송')?e.message:'권한 확인 필요')
        warnings.push('웹훅 전송 실패 · 주소와 권한을 확인하세요.')
      }
      await save(next)
    }
  }
  return {state:next,warning:warnings.join(' · ')}
}
// Serialize edits from the toolbar and independent windows.
let queue = Promise.resolve()
function enqueue(msg) {
  queue=queue.then(()=>handle(msg)).catch(e=>({error:e.message}))
  return queue
}
// Run outside the state queue: the injected reader sends its own bind message.
async function reconnect(id){
  const {state}=await api.storage.local.get('state')
  const s=state?.session
  if(!s || s.id!==id || !flightAt(s.map))throw Error('고정한 항공편을 확인하세요.')
  const address=s.map
  const expected=flightAt(address)
  const same=url=>{
    const target=flightAt(url)
    return target && target.flight===expected.flight && target.key===expected.key
  }
  const [active]=await api.tabs.query({active:true,lastFocusedWindow:true})
  let tab=same(active?.url)?active:null
  if(!tab){
    const origin=new URL(address).origin+'/*'
    if(!await api.permissions.contains({origins:[origin]}))throw Error('지도 탭에서 다시 연결하세요.')
    const candidates=await api.tabs.query({url:origin})
    tab=candidates.find(t=>same(t.url))
    if(!tab)tab=await api.tabs.create({url:address,active:true})
  }
  await api.tabs.update(tab.id,{active:true})
  await api.windows.update(tab.windowId,{focused:true})
  const until=Date.now()+20000
  do{
    const current=await api.tabs.get(tab.id)
    if(current.status==='complete' && same(current.url)){
      const target={tabId:tab.id}
      await api.scripting.executeScript({target,files:['core.js','overlay.js','reader.js']})
      const [r]=await api.scripting.executeScript({target,func:(goal,id)=>globalThis.ffConnect(goal,id),args:[s.goal,id]})
      if(!r?.result?.ok)throw Error(r?.result?.error||'지도를 다시 확인하세요.')
      return {ok:true}
    }
    await new Promise(resolve=>setTimeout(resolve,300))
  }while(Date.now()<until)
  throw Error('항공편을 열지 못했습니다. 지도에서 직접 선택해 주세요.')
}
let pending
api.runtime.onMessage.addListener((msg,sender,reply)=>{
  if(sender.id!==api.runtime.id) return false
  if(['bind','reading','detach','card'].includes(msg.type)){
    if(sender.frameId!==0 || !sender.tab)return false
    msg={...msg,tab:sender.tab.id,url:sender.tab.url||sender.url}
  }else if(!sender.url?.startsWith(api.runtime.getURL('')))return false
  if(msg.type==='reconnect'){
    if(!pending)pending=reconnect(msg.id).catch(e=>({error:e.message})).finally(()=>{pending=null})
    pending.then(reply)
    return true
  }
  enqueue(msg).then(reply)
  return true
})
const restore=()=>enqueue({type:'restore'})
function startup(){enqueue({type:'gone'});restore()}
api.runtime.onStartup.addListener(startup)
api.runtime.onInstalled.addListener(startup)
api.tabs?.onRemoved.addListener(tab=>enqueue({type:'gone',tab}))
api.tabs?.onUpdated.addListener((tab,info)=>{
  if(info.status==='loading')enqueue({type:'gone',tab})
})
api.alarms.onAlarm.addListener(a=>{if(a.name===alarm) restore()})
