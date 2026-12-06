// Isolated timer card. Does not insert flight text into the map's light DOM.
globalThis.ffOverlay=(initial,token)=>{
  const api=globalThis.browser||chrome
  let s=initial,pip,drag,small=false,disposed=false
  const host=document.createElement('flight-focus-card')
  const root=host.attachShadow({mode:'closed'})
  const element=(tag,parent,txt='',cls='')=>{
    const el=document.createElement(tag)
    el.textContent=txt
    el.className=cls
    parent.append(el)
    return el
  }
  element('style',root,`
    :host {all:initial;position:fixed;right:18px;top:90px;z-index:2147483646;display:block;
      width:min(312px,96vw);font:13px/1.45 system-ui,sans-serif;color:#e9f8ff;color-scheme:dark}
    *{box-sizing:border-box}section{border-radius:18px;padding:14px 16px;background:linear-gradient(120deg,#122c44,#104552);
      box-shadow:0 7px 26px #071e3540;border:1px solid #ffffff28}
    header,div,footer{display:flex;align-items:center;justify-content:space-between;gap:6px}
    header{touch-action:none;cursor:move;user-select:none}b{font-size:18px;flex:1;overflow:hidden;text-overflow:ellipsis}
    button{font:inherit;font-weight:600;color:#fff;background:#ffffff18;padding:5px 9px;cursor:pointer;border:0;border-radius:8px}
    button:hover{background:#ffffff36}button:disabled{opacity:.55;cursor:default}
    strong{display:block;font-size:39px;line-height:1.4;letter-spacing:1px;font-variant-numeric:tabular-nums}
    em{font:inherit;color:#99f4d2}span{font-variant-numeric:tabular-nums}div{font-size:12px}
    progress{width:100%;height:6px;margin:10px 0;accent-color:#6ce3c0}footer{margin-top:12px}
    footer button{flex:1;padding:8px 3px}footer button:first-child{background:#91edcd;color:#123a39}
    p{font-size:12px;margin:7px 0 0;color:#bfdae2}p:empty,[hidden]{display:none!important}
    :host(.pip){position:static;width:100%;height:100%}:host(.pip) section{min-height:100%;border-radius:0;box-shadow:none}
  `)
  const card=element('section',root)
  const bar=element('header',card)
  element('b',bar,s.flight)
  const state=element('em',bar)
  const fold=element('button',bar,'−')
  fold.title='접기 / 펼치기'
  const body=element('main',card)
  const clock=element('strong',body)
  const line=element('div',body)
  const label=element('span',line,'순집중 시간')
  const left=element('span',line)
  const progress=element('progress',body)
  progress.max=1
  const bottom=element('div',body)
  const goal=element('span',bottom)
  const eta=element('span',bottom)
  const airports=element('p',body)
  const route=element('p',body)
  const detail=element('p',body)
  detail.style.whiteSpace='pre-line'
  const actions=element('footer',body)
  const start=element('button',actions)
  const pause=element('button',actions)
  const float=element('button',actions,window.documentPictureInPicture?'항상 위에 ↗':'미니 창 ↗')
  const error=element('p',body)
  const fmt=ms=>{
    const n=Math.max(0,Math.floor(ms/1000))
    return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(v=>String(v).padStart(2,'0')).join(':')
  }
  function draw(){
    const now=Date.now(),end=globalThis.ffTime.focusDeadline(s),elapsed=s.start?now-s.start:0
    const remain=end==null?'ETA 확인 중':end<=now?'목표 시각 경과':fmt(Math.ceil((end-now)/1000)*1000)
    state.textContent=s.pausedAt?'🍱 기내식 먹는 중…':small?remain:s.start?(end!=null && end<=now?'목표 시각 경과':'집중 중'):'시작 대기'
    const time=globalThis.ffTime
    clock.textContent=fmt(time.studyTime(s,now))
    label.textContent=time.restTime(s,now)?'기내식 '+fmt(time.restTime(s,now)):'순집중 시간'
    airports.textContent=(s.route?s.route.join(' → '):'노선 확인 중')+(s.actual?' · 출발 '+s.actual:s.scheduledDeparture?' · 출발(예상) '+s.scheduledDeparture:'')
    pause.hidden=!s.start
    pause.textContent=s.pausedAt?'집중 재개':'🍱 기내식'
    left.textContent='남은 시간 '+remain
    progress.value=s.start && end!=null?elapsed/Math.max(1,end-s.start):0
    goal.textContent=end==null?'시각 확인 중':'목표 '+(s.start?s.goal:Math.max(0,Math.ceil((end-now)/60000)))+'분'
    eta.textContent=(s.staleClock?'이전 ':'')+(s.isScheduled?'도착(예상) ':'현지 ETA ')+(s.screenEta||'—')
    const dist=globalThis.ffTime.flightDistances(s)
    route.textContent=[dist.totalKm!=null?'총 '+dist.totalKm.toLocaleString('en-US')+' km':'',dist.flown!=null?'비행 '+dist.flown.toLocaleString('en-US')+' km':'',dist.left!=null?'남음 '+dist.left.toLocaleString('en-US')+' km':''].filter(Boolean).join(' · ')
    detail.textContent=time.motionText(s.watch).replace(' · 지상 속도','\n지상 속도')
    start.textContent=s.start?'집중 종료':'집중 시작'
    start.disabled=!s.start && (!end || end<=now)
  }
  async function action(type){
    try{
      const r=await api.runtime.sendMessage({type:'card',command:type,token,id:s.id})
      error.textContent=r?.error||r?.warning||''
    }catch{error.textContent='확장 아이콘에서 다시 연결하세요.'}
  }
  pause.onclick=e=>{if(e.isTrusted)action(s.pausedAt?'resume':'pause')}
  start.onclick=e=>{if(e.isTrusted)action(s.start?'stop':'start')}
  function place(x,y){
    host.style.left=Math.max(0,Math.min(x,innerWidth-host.offsetWidth))+'px'
    host.style.top=Math.max(0,Math.min(y,innerHeight-host.offsetHeight))+'px'
    host.style.right='auto'
  }
  function clamp(){if(!pip)place(host.offsetLeft,host.offsetTop)}
  fold.onclick=()=>{small=!small;body.hidden=small;fold.textContent=small?'+':'−';draw();clamp()}
  bar.onpointerdown=e=>{
    if(pip || e.target===fold || e.button!==0)return
    drag=[e.clientX-host.offsetLeft,e.clientY-host.offsetTop]
    bar.setPointerCapture(e.pointerId)
  }
  bar.onpointermove=e=>{if(drag)place(e.clientX-drag[0],e.clientY-drag[1])}
  bar.onlostpointercapture=()=>{drag=null}
  for(const type of ['click','pointerdown','mousedown','wheel','dblclick'])card.addEventListener(type,e=>e.stopPropagation())
  float.onclick=async e=>{
    if(!e.isTrusted)return
    if(!window.documentPictureInPicture)return action('mini')
    if(pip){pip.close();return}
    try{
      const win=await window.documentPictureInPicture.requestWindow({width:328,height:356})
      if(disposed){win.close();return}
      pip=win
      win.document.body.style.cssText='margin:0;background:#122c44'
      win.document.body.append(host)
      host.className='pip'
      float.textContent='지도로 복귀'
      fold.hidden=true
      win.addEventListener('pagehide',()=>{
        pip=null
        if(disposed)return
        document.body.append(host)
        host.className=''
        float.textContent='항상 위에 ↗'
        fold.hidden=false
        clamp()
      },{once:true})
    }catch{action('mini')}
  }
  document.body.append(host)
  draw()
  clamp()
  window.addEventListener('resize',clamp)
  const timer=setInterval(draw,1000)
  return {
    update(next){s=next;draw()},
    remove(){disposed=true;clearInterval(timer);window.removeEventListener('resize',clamp);host.remove();pip?.close()}
  }
}
