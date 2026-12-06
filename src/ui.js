const api=globalThis.browser || chrome
const $=id=>document.getElementById(id)
const pad=n=>String(n).padStart(2,'0')
const duration=ms=>{
  const n=Math.max(0,Math.floor(ms/1000))
  return [Math.floor(n/3600), Math.floor(n/60)%60,n%60].map(pad).join(':')
}
const local=t=>{
  if(t==null) return ''
  const d=new Date(t)
  return new Date(t-d.getTimezoneOffset()*60000).toISOString().slice(0,16)
}
let session,activeUrl,hookHost
api.tabs.query({active:true,currentWindow:true}).then(([t])=>{activeUrl=t?.url})
if(location.hash==='#mini'){
  document.body.className='mini'
  $('mini').hidden=true
}
function tick(){
  const s=session
  if(!s) return
  const now=Date.now()
  const end=focusDeadline(s)??(s.start?s.end:s.followEta?null:now+s.goal*60000)
  const due=end!=null && now>=end
  const total=end==null?0:Math.max(0,end-(s.start||now))
  $('clock').textContent=duration(studyTime(s,now))
  $('studyLabel').textContent=restTime(s,now)?'기내식 '+duration(restTime(s,now)):'순집중 시간'
  $('pause').hidden=!s.start
  $('pause').textContent=s.pausedAt?'▶ 집중 재개':'🍱 기내식 먹기'
  $('pause').classList.toggle('resting',!!s.pausedAt)
  $('progress').value=s.start && end!=null?(due?1:(now-s.start)/Math.max(1,total)):0
  $('remain').textContent=end==null?'ETA 확인 중':due?(s.start?'목표 달성':'ETA 지남'):'남은 시간 '+duration(Math.ceil((end-now)/1000)*1000)
  $('target').textContent=end==null?'도착 예정 시각 대기':(s.eta!=null && !s.start?'ETA까지 ':'목표 ')+(s.start?s.goal:Math.ceil(total/60000))+'분'
  $('status').textContent=s.pausedAt?'🍱 기내식 먹는 중…':s.start?(due?'목표 시각 경과':'집중 중'):'시작 대기'
  $('action').disabled=!s.start && (end==null || due)
  $('motion').hidden=!s.watch
  if(s.watch){
    $('mode').textContent=(s.eta && s.eta-now<=180000?'3초':'30초')+'마다 화면 확인 · 고도 0 두 번 또는 속도 0 세 번이면 자동 종료'
    const w=s.watch
    $('motion').textContent=motionText(w)
    const info=s.isScheduled?(s.eta==null?'도착지 시간대 확인 중 · 시간표의 현지 시각만 표시합니다.':'시간표 기준 예상 시각입니다. 운항 정보가 뜨면 자동으로 갱신합니다.'):s.eta==null?'남은 시간(in HH:MM) 또는 UTC 표시가 필요합니다.':
      s.staleEta?'마지막으로 확인한 종료 목표를 유지합니다.':due?'목표 시각 경과 · 고도·속도 확인 중':
      '도착까지 남은 비행 시간 기준 · 휴식 중에도 비행은 계속됩니다.'
    $('hint').textContent=info
    return
  }
  if(s.disconnected){
    $('hint').textContent='시각 갱신 꺼짐 · 자동 종료 꺼짐 · 예정 시각 다시 연결을 누르세요.'
    return
  }
  $('hint').textContent=s.eta && due?'ETA가 지났습니다. 실제 도착 여부를 확인하세요.':
    s.start?'목표나 ETA가 지나도 직접 종료할 때까지 계속됩니다.':'이륙을 확인하면 집중을 시작하세요.'
}
function render(state){
  const s=state.session, history=state.history||[]
  hookHost=state.hookHost
  $('testRow').hidden=!hookHost||!isDiscord({hostname:hookHost})
  const receipt=state.hookReceipt
  $('receipt').hidden=!receipt?.guild
  if(receipt?.guild)$('receipt').href='https://discord.com/channels/'+receipt.guild+'/'+receipt.channel+'/'+receipt.id
  else $('receipt').removeAttribute('href')
  $('result').textContent=(state.hookStatus||'')+(receipt?' · ID '+receipt.id:'')
  $('overlay').checked=!!state.showCard
  $('enabled').textContent=state.hookHost?'· 켜짐 '+(state.hookStatus||''):'· 꺼짐'
  $('destination').textContent=state.hookHost?'전송 대상 · '+state.hookHost:''
  $('forget').hidden=!state.hookHost
  session=s
  $('connect').hidden=(location.hash==='#mini' && !s)||!!s?.watch||!!(s&&!s.disconnected)
  $('link').textContent=s?'예정 시각 다시 연결':'항공편 연결하고 바로 시작'
  $('notice').textContent=s?'고정한 지도 탭을 찾고, 없으면 저장한 주소를 엽니다. 다른 탭에서 연결하려면 FR24 사이트 권한이 필요합니다.':'FR24에서 항공편을 선택하세요. 남은 비행 시간으로 집중 목표를 정합니다. FR24의 명시적 허용은 확인되지 않았습니다.'
  $('unlink').hidden=!s?.watch
  $('mode').textContent=s?.watch?'30초마다 확인 · 고도 또는 속도로 자동 종료':location.hash==='#mini'?'시각 갱신은 FR24 탭의 확장 아이콘에서 켜세요.':'지도 탭을 열어 두면 30초마다 확인합니다.'
  $('active').hidden=!s
  if(s){
    $('name').textContent=s.flight
    $('arrival').textContent=s.screenEta?(s.staleClock?'이전 ':'')+(s.isScheduled?'도착(예상) ':'현지 ETA ')+s.screenEta:'현지 ETA 미표시'
    $('route').textContent=(s.route?s.route.join('  →  '):'노선 확인 중')+(s.actual?'   ·   출발 '+s.actual:s.scheduledDeparture?' · 출발(예상) '+s.scheduledDeparture:'')
    const dist=globalThis.ffTime.flightDistances(s)
    const distance=[dist.totalKm!=null?'총 '+dist.totalKm.toLocaleString('en-US')+' km':'',dist.flown!=null?'비행 '+dist.flown.toLocaleString('en-US')+' km':'',dist.left!=null?'남음 '+dist.left.toLocaleString('en-US')+' km':''].filter(Boolean).join(' · ')
    $('distance').hidden=!distance
    $('distance').textContent=(s.staleDistance?'이전 ':'')+distance
    $('action').textContent=s.start?'집중 종료':'집중 시작'
    $('cancel').hidden=!!s.start
    tick()
  }
  $('outcome').hidden=!!s||!history.length
  if(!s && history.length){
    const h=history[0]
    $('outcome').textContent=(h.auto?'🛬 착륙했어요!!':'🪂 긴급 탈출 선언!!')+'  ·  '+h.flight+'  ·  '+duration(h.studyMs??h.stop-h.start)
  }
  $('count').textContent='내 집중 기록 · '+history.length+'건'
  $('clear').hidden=!history.length
  document.querySelector('ol').replaceChildren(...history.map(h=>{
    const li=document.createElement('li')
    li.textContent=local(h.start).replace('T',' ')+' · '+h.flight+(h.route?' '+h.route.join(' → '):'')+' · 순집중 '+duration(h.studyMs??h.stop-h.start)+' · 기내식 '+duration(h.breakMs||0)+(h.sessionKm!=null?' · 이동 '+h.sessionKm.toLocaleString('en-US')+' km':h.flown!=null?' · 누적 '+h.flown.toLocaleString('en-US')+' km':'')+(h.auto?' · 착륙했어요!!'+(h.reason==='altitude'?' (고도 0)':h.reason==='speed'?' (속도 0)':''):' · 긴급 탈출 선언!!')
    return li
  }))
  document.querySelector('main').hidden=false
}
async function send(type,extra={}){
  try{
    const r=await api.runtime.sendMessage({type,id:session?.id,...extra})
    if(r.error) throw Error(r.error)
    render(r.state)
    $('error').textContent=r.warning||''
    return true
  }catch(e){
    document.querySelector('main').hidden=false
    $('error').textContent=e.message
  }
}
$('testHook').onclick=async()=>{
  $('testHook').disabled=true
  try{
    if(!await api.permissions.request(hookPermission(new URL('https://'+hookHost))))throw Error('Discord 권한을 허용하세요.')
    $('result').textContent='Discord 응답 확인 중…'
    await send('testHook')
  }catch(e){$('error').textContent=e.message}
  finally{$('testHook').disabled=false}
}
$('pause').onclick=()=>send(session.pausedAt?'resume':'pause')
$('overlay').onchange=()=>send('display',{enabled:$('overlay').checked})
$('hookForm').onsubmit=async e=>{
  e.preventDefault()
  try{
    const u=hookURL($('endpoint').value.trim())
    if(!await api.permissions.request(hookPermission(u)))throw Error('전송 권한이 허용되지 않았습니다.')
    if(await send('hook',{url:u.href}))$('endpoint').value=''
  }catch(err){$('error').textContent=err.message}
}
$('forget').onclick=async()=>{if(await send('hook',{url:''}))$('endpoint').value=''}
$('unlink').onclick=()=>send('unbind')
$('link').onclick=async()=>{
  $('link').disabled=true
  try{
    if(!session && hookHost && isDiscord({hostname:hookHost})){
      const ok=await api.permissions.request(hookPermission(new URL('https://'+hookHost)))
      if(!ok)$('error').textContent='Discord 권한이 없어 전송 없이 시작합니다.'
    }
    if(session?.disconnected){
      const id=session.id
      const origin=new URL(session.map).origin+'/*'
      if(activeUrl?.split(/[?#]/)[0]!==session.map && !await api.permissions.request({origins:[origin]})){
        $('error').textContent='권한을 허용하지 않았습니다. 지도 열기 후 그 탭에서 확장 아이콘으로 다시 연결하세요.'
        return
      }
      const result=await api.runtime.sendMessage({type:'reconnect',id})
      if(result?.error)throw Error(result.error)
      return
    }
    const [tab]=await api.tabs.query({active:true,currentWindow:true})
    if(!/^https:\/\/(www\.)?flightradar24\.com\//i.test(tab?.url||''))throw Error('FR24 지도 탭에서 항공기를 선택한 뒤 확장 아이콘을 눌러 주세요.')
    const target={tabId:tab.id}
    await api.scripting.executeScript({target,files:['core.js','overlay.js','reader.js']})
    const [r]=await api.scripting.executeScript({target,func:(goal,id)=>globalThis.ffConnect(goal,id),args:[50,session?.id||null]})
    if(!r?.result?.ok)throw Error(r?.result?.error||'화면을 연결하지 못했습니다. 지도에서 항공편을 다시 선택하세요.')
    await send('restore')
  }catch(e){$('error').textContent=e.message}
  finally{$('link').disabled=false}
}
$('cancel').onclick=()=>send('cancel')
$('action').onclick=()=>send(session.start?'stop':'start')
$('map').onclick=()=>api.tabs.create({url:session.map})
$('mini').onclick=()=>api.windows.create({type:'popup',url:api.runtime.getURL('index.html#mini'),width:400,height:640})
$('clear').onclick=()=>{if(confirm('저장한 집중 기록을 모두 지울까요?')) send('clear')}
api.storage.onChanged.addListener((changes,area)=>{
  if(area==='local' && changes.state) render(changes.state.newValue||{})
})
setInterval(tick,1000)

send('restore')
