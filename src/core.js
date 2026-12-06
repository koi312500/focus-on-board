// Keep a changed estimate on the calendar day nearest the previous ETA.
function etaTime(text,now,previous=null,offset=null){
  const m=/^(\d{1,2}):([0-5]\d)\s*(AM|PM)?(?:\s+(?:UTC|GMT)(?:([+-])(\d{1,2})(?::(\d{2}))?)?)?( \+1)?$/i.exec(text.trim())
  if(!m)return null
  let h=Number(m[1])
  if(h>23 || (m[3] && (h<1 || h>12)))return null
  if(m[3])h=h%12+(m[3].toUpperCase()==='PM'?12:0)
  if(/UTC|GMT/i.test(text)){
    if(+m[5]>14 || +m[6]>59)return null
    offset=(m[4]==='-'?-1:1)*(Number(m[5]||0)*60+Number(m[6]||0))
  }
  const basis=previous??now
  function candidate(day){
    const d=new Date(basis+(offset??0)*60000)
    if(offset==null){
      d.setDate(d.getDate()+day)
      return d.setHours(h,+m[2],0,0)
    }
    d.setUTCDate(d.getUTCDate()+day)
    return d.setUTCHours(h,+m[2],0,0)-offset*60000
  }
  if(previous!=null)return [-1,0,1].map(candidate).sort((a,b)=>Math.abs(a-basis)-Math.abs(b-basis))[0]
  return candidate(m[7] || candidate(0)<now-59999?1:0)
}
function applyTiming(s,msg,now){
  const scheduled=msg.schedule?.length===2 && !msg.actual && !msg.eta && msg.remaining==null
  const text=msg.eta||(scheduled?msg.schedule[1]:'')
  if(scheduled && (s.actual || ['relative','absolute'].includes(s.timeSource))){
    s.staleClock=s.staleDistance=s.staleEta=true
    return
  }
  if(scheduled)s.scheduledDeparture=msg.schedule[0]
  if(msg.offsets?.length===2 && msg.offsets.every(n=>Number.isInteger(n)&&Math.abs(n)<=840))s.offsets=msg.offsets
  if(Array.isArray(msg.route) && msg.route.length===2 && msg.route.every(x=>/^[A-Z]{3}$/.test(x)))s.route=msg.route
  if(msg.actualArrival){
    s.actualArrival=msg.actualArrival.slice(0,32)
    s.isScheduled=false
  }
  if(msg.actual)s.actual=msg.actual.slice(0,32)
  if(Number.isInteger(msg.remaining) && msg.remaining>=0 && msg.remaining<=1440){
    // The map rounds the countdown to minutes. Do not add 30s on every poll.
    const candidate=now+msg.remaining*60000
    if(s.timeSource!=='relative' || (msg.remaining!==s.lastMinutes &&
        (Math.abs(candidate-s.eta)>45000 || msg.remaining===0))){
      setDeadline(s,candidate)
    }
    s.lastMinutes=msg.remaining
    s.timeSource='relative'
    s.staleEta=false
  }else if(scheduled){
    // The two local clocks can refer to different calendar days.
    if(s.offsets){
      const dep=etaTime(msg.schedule[0],now,now,s.offsets[0])
      const arrival=dep==null?null:etaTime(text,dep,null,s.offsets[1])
      if(arrival!=null && arrival>dep && arrival-dep<=20*3600000){
        setDeadline(s,arrival)
        s.timeSource='scheduled'
      }
    }else if(!s.timeSource)setDeadline(s,null)
    s.staleEta=s.timeSource!=='scheduled'
  }else if(text && (/UTC|GMT/i.test(text) || s.offsets)){
    if(text!==s.screenEta || s.timeSource!=='absolute'){
      const date=etaTime(text,now,s.eta,s.offsets?.[1])
      if(date!=null){setDeadline(s,date);s.timeSource='absolute'}
    }
    s.staleEta=false
  }else{
    if(!s.timeSource && !s.start)setDeadline(s,null)
    s.staleEta=true
  }
  if(scheduled || text || msg.remaining!=null)s.isScheduled=scheduled
  if(text)s.screenEta=text.slice(0,32)
  s.staleClock=!text
  if(Number.isFinite(msg.flown))s.flown=msg.flown
  if(Number.isFinite(msg.left))s.left=msg.left
  if(Number.isFinite(msg.left) && Number.isFinite(msg.flown))s.totalKm=Math.round(msg.left+msg.flown)
  s.staleDistance=!(Number.isFinite(msg.flown) || Number.isFinite(msg.left))
}
function hookURL(raw){
  let u
  try{u=new URL(raw)}catch{throw Error('HTTPS 웹훅 주소를 확인하세요.')}
  if(u.protocol!=='https:' || u.username || u.password || u.hash ||
     /(^|\.)flightradar24\.com\.?$/i.test(u.hostname) || u.hostname.includes('*') || u.port)
    throw Error('FR24 이외의 표준 HTTPS 웹훅 주소를 입력하세요.')
  return u
}
function isDiscord(u){return /^(?:(?:canary|ptb)\.)?discord(?:app)?\.com$/.test(u.hostname)}
function restTime(s,now){
  return (s.restMs||0)+(s.pausedAt?Math.max(0,now-s.pausedAt):0)
}
function studyTime(s,now){
  return s.start?Math.max(0,now-s.start-restTime(s,now)):0
}
function distanceSinceStart(s){
  if(Number.isFinite(s.startKm) && Number.isFinite(s.flown) && s.flown>=s.startKm)
    return Math.round((s.flown-s.startKm)*10)/10
  if(Number.isFinite(s.startLeft) && Number.isFinite(s.left) && s.startLeft>=s.left)
    return Math.round((s.startLeft-s.left)*10)/10
  return null
}
// Only the focus display and badge get the full arrival minute.
function focusDeadline(s){
  if(s.eta==null)return s.end??null
  if(!s.timeSource)return s.eta
  let minute=Math.floor(s.eta/60000)
  // The relative counter may be rounded a minute either way. Match the
  // displayed minute without treating the airport clock as device time.
  const clock=s.screenEta?.match(/^\d{1,2}:(\d\d)/)
  if(s.timeSource==='relative' && clock){
    const delta=(Number(clock[1])-minute%15+22)%15-7
    if(Math.abs(delta)<=1)minute+=delta
  }
  return (minute+1)*60000
}
// Display only. Keep the original readings for session distance deltas.
function flightDistances(s){
  if(s.isScheduled && !s.actual && !s.landed){
    const totalKm=s.totalKm??(Number.isFinite(s.flown)&&Number.isFinite(s.left)?Math.round(s.flown+s.left):s.left)
    return {flown:0,left:totalKm,totalKm}
  }
  return {flown:s.flown,left:s.left,totalKm:s.totalKm}
}
globalThis.ffTime={restTime,studyTime,distanceSinceStart,focusDeadline,flightDistances}
function hookPermission(u){
  const permission={origins:[u.origin+'/*']}
  if(globalThis.browser?.runtime?.getBrowserInfo)permission.data_collection=isDiscord(u)?['technicalAndInteraction','websiteContent','browsingActivity']:['technicalAndInteraction']
  return permission
}
function setDeadline(s,eta){
  s.eta=eta
  if(s.start && eta!=null){
    s.end=eta
    s.goal=Math.max(0,Math.ceil((eta-s.start)/60000))
  }
}

function compare({etd,eta,goal}) {
  for (const value of [etd,eta]) {
    if (value != null && (!Number.isSafeInteger(value) || isNaN(new Date(value)))) throw Error('날짜를 확인해 주세요.')
  }
  if (etd == null || eta == null) return null
  if (eta <= etd) throw Error('도착은 출발보다 늦어야 합니다. 날짜를 확인하세요.')
  return Math.round((eta-etd)/60000)-goal
}

// A motion observation belongs only to the currently connected flight.
function checkStop(s,reading,now){
  const w=s.watch
  w.speed=Number.isFinite(reading.speed) && reading.speed>=0?reading.speed:null
  w.altitude=Number.isFinite(reading.altitude)?reading.altitude:null
  if(s.timeSource==='scheduled' && !s.actual && !(w.altitude>=1000 || w.speed>=60 || w.wasHigh || w.moved)){
    delete w.heightZeros
    delete w.speedZeros
    return false
  }
  if(w.speed>=60)w.moved=true
  if(w.altitude>=1000)w.wasHigh=true
  const near=!!s.start && !!s.eta && now>=s.eta-20*60000
  const fast=near && s.eta-now<=180000
  function count(key,valid){
    if(!valid){delete w[key];return 0}
    const last=w[key],gap=last?now-last.at:Infinity
    if(!last || gap<0 || gap>90000)w[key]={n:1,at:now}
    else if(gap>=(fast?2500:25000))w[key]={n:last.n+1,at:now}
    return w[key].n
  }
  const height=count('heightZeros',near && w.wasHigh && w.altitude===0)
  const speed=count('speedZeros',near && w.moved && w.speed===0)
  w.stopReason=height>=2?'altitude':speed>=3?'speed':null
  return height>=2 || speed>=3
}

function motionText(w){
  const value=n=>n!=null?(n!==0 && Math.abs(n)<1?n.toFixed(2):Math.round(n).toLocaleString('en-US')):'—'
  const pending=[w.heightZeros?'고도 재확인 중 '+w.heightZeros.n+'/2':'',w.speedZeros?'속도 재확인 중 '+w.speedZeros.n+'/3':''].filter(Boolean)
  const speed=Number.isFinite(w.speed)?value(w.speed)+' kt ('+value(w.speed*1.852)+' km/h)':'— kt'
  const km=Number.isFinite(w.altitude)?Number((w.altitude*0.0003048).toFixed(2)):null
  const height=km==null?'— ft':value(w.altitude)+' ft ('+(km===0 && w.altitude!==0?(w.altitude<0?'>−0.01':'<0.01'):km)+' km)'
  return '고도 '+height+' · 지상 속도 '+speed+(pending.length?' · '+pending.join(' · '):'')
}
globalThis.ffTime.motionText=motionText

function change(previous, msg, now) {
  const state = structuredClone(previous)
  const s = state.session
  const invalid = () => { throw Error('세션 상태가 바뀌었습니다. 다시 확인하세요.') }
  if (msg.type === 'clear') return {...state, history:[]}
  if (msg.type === 'pin') {
    if (s) invalid()
    const {flight,goal,etd,eta,url} = msg.data
    if (!flight.trim() || flight.length>32) throw Error('항공편을 입력하세요.')
    if (!Number.isInteger(goal) || goal<1 || goal>1440) throw Error('목표는 1~1440분 사이의 정수로 입력하세요.')
    compare(msg.data)
    let map = 'https://www.flightradar24.com/'
    if (url) {
      const u = new URL(url)
      if (!['https://www.flightradar24.com','https://flightradar24.com'].includes(u.origin) ||
          u.protocol!=='https:' || u.username || u.password || url.length>2048) throw Error('FR24 지도 주소만 입력하세요.')
      map = u.href
    }
    state.session = {id:crypto.randomUUID(),flight:flight.trim(),goal,etd,eta,map,manualGoal:goal}
    state.goal = goal
    return state
  }
  if (!s || s.id !== msg.id) invalid()
  switch(msg.type) {
    case 'cancel':
      if (s.start) invalid()
      state.session=null
      break
    case 'start':
      if (s.start) invalid()
      if(!msg.linked && s.eta!=null && focusDeadline(s)<=now)throw Error('ETA가 지났습니다. 도착 예정 시각을 확인하세요.')
      if(!msg.linked && s.followEta && s.eta==null)throw Error('ETA가 아직 없습니다. 남은 비행 시간 표시를 확인하세요.')
      s.start=now
      s.restMs=0
      s.startKm=s.flown
      s.startLeft=s.left
      if(s.eta!=null)setDeadline(s,s.eta)
      else if(s.followEta){s.end=null;s.goal=null}
      else s.end=now+s.goal*60000
      break
    case 'pause':
      if(!s.start || s.pausedAt)invalid()
      s.pausedAt=now
      break
    case 'resume':
      if(!s.pausedAt)invalid()
      s.restMs=restTime(s,now)
      delete s.pausedAt
      break
    case 'eta':
      compare({...s,eta:msg.eta})
      if(msg.eta==null && s.followEta)throw Error('도착 예정 시각을 입력하세요.')
      if(msg.eta==null && s.start){
        s.goal=s.manualGoal||s.goal
        s.end=s.start+s.goal*60000
      }
      setDeadline(s,msg.eta)
      delete s.screenEta
      break
    case 'stop':
      if (!s.start) invalid()
      const {flight,start,goal}=s
      state.history=[{flight,start,goal,route:s.route,actual:s.actual,screenEta:s.screenEta,auto:msg.auto===true,reason:s.watch?.stopReason,totalKm:s.totalKm,studyMs:studyTime(s,now),breakMs:restTime(s,now),sessionKm:distanceSinceStart(s),flown:s.flown,stop:Math.max(start,now)},...state.history||[]].slice(0,100)
      state.session=null
      break
    default: invalid()
  }
  return state
}
if (typeof module!=='undefined') module.exports={change,compare,etaTime,checkStop,applyTiming,hookURL}
