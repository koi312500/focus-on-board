// Injected only on explicit request. No requests, page globals, or hidden data.
;(()=>{
  function pollDelay(eta,now){
    if(!eta)return 30000
    const until=eta-180000-now
    return until<=0?3000:Math.min(30000,Math.max(1000,until))
  }
  function identity(url) {
    const u=new URL(url)
    if(!['https://www.flightradar24.com','https://flightradar24.com'].includes(u.origin)) return null
    const m=u.pathname.match(/^\/([a-z0-9-]{2,12})\/([0-9a-f]{6,12})\/?$/i)
    if(!m) return null
    return {flight:m[1].toUpperCase(),key:m[2].toLowerCase(),url:u.origin+u.pathname}
  }

  function lostSignal(body){
    if(/SIGNAL LOST|LOST SIGNAL|OUT OF COVERAGE|TRACKING LOST|NO SIGNAL|LAST SEEN|STALE DATA|신호 (?:소실|손실|끊김|없음)|수신 중단/.test(body))return true
    return false
  }
  function groundSpeed(body){
    if(lostSignal(body))return null
    const readings=[...body.matchAll(/^(?:GROUND[ \n-]*SPEED|지상\s*속도|대지\s*속도)[ :\n]+(\d{1,4}(?:\.\d+)?)\s*(KTS?|KN(?:OTS?)?|KM\/H|KMH|KPH|MPH|노트)$/gm)]
    if(readings.length!==1)return null
    const [,value,unit]=readings[0]
    return Number(value)/(unit==='MPH'?1.15077945:/^(KM|KPH)/.test(unit)?1.852:1)
  }

  function altitudeFeet(body){
    if(lostSignal(body))return null
    // Prefer explicitly ground-relative height. Do not mix it with sea-level readings.
    const fields=[...body.matchAll(/^(HEIGHT ABOVE GROUND|ALTITUDE AGL|AGL|지상고|지면 고도|(?:CALIBRATED|BAROMETRIC|BARO)[ \n]+ALT(?:ITUDE|\.)?|ALTITUDE|보정 고도|기압 고도|고도)[ :\n]+([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?:[ \n]*(FT|FEET|M|METERS?|METRES?|피트|미터))?(?!\n(?:FT|M)\s*\/)$/gm)]
    const agl=fields.filter(m=>/GROUND|AGL|지상고|지면/.test(m[1]))
    const values=agl.length?agl:fields
    if(values.length!==1)return null
    const [,label,number,unit]=values[0]
    const n=Number(number.replaceAll(',',''))
    if(!Number.isFinite(n) || (!unit && n!==0))return null
    return /^M|미터/.test(unit||'')?n/0.3048:n
  }

  function journey(body){
    const out={}
    const km=n=>Number(n.replaceAll(',',''))
    const flown=[...body.matchAll(/([\d,]+(?:\.\d+)?)\s*KM\s*,?\s*\d{1,2}:[0-5]\d\s*(?:AGO|전)/g)]
    const toGo=[...body.matchAll(/(?:([\d,]+(?:\.\d+)?)\s*KM\s*,?\s*)?(?:\bIN\s+(\d{1,2}):([0-5]\d)\b|(\d{1,2}):([0-5]\d)\s*(?:후|남음))/g)]
    if(flown.length===1 && Number.isFinite(km(flown[0][1])))out.flown=km(flown[0][1])
    if(toGo.length===1){
      const [,distance,h,m,h2,m2]=toGo[0]
      const minutes=Number(h??h2)*60+Number(m??m2)
      if(minutes<=1440)out.remaining=minutes
      if(distance && Number.isFinite(km(distance)))out.left=km(distance)
    }
    return out
  }

  function airportPair(text){
    // Keep lower aircraft details (AGE, GPS, etc.) out of the route.
    text=text.split(/^\s*(?:SCHEDULED|ACTUAL|ESTIMATED|AIRCRAFT TYPE|REGISTRATION|예약|예정 시각)\b/im)[0]
      .replace(/^[ \t]*([a-z]{3})[ \t]+[a-z가-힣][^\n(]*?[ \t]+[a-z]{2,6}\s*\((?:UTC|GMT)[^)]*\)/gim,(_,code)=>code.toUpperCase())
      .replace(/\b[A-Z]{2,6}\s*\(\s*(?:UTC|GMT)[^)]*\)/gi,'')
    const lines=text.split(/\n+/).map(x=>x.trim()).filter(Boolean)
    const pair=text.match(/(?:^|\s)([A-Z]{3})[ \t]*(?:→|➝|➜|✈|->|–|—|-| TO |[ \t]+)[ \t]*([A-Z]{3})(?=\s|$)/m)
    const valid=code=>/^[A-Z]{3}$/.test(code)&&!/^(ETA|ETD|ATA|ATD|UTC|GMT|KTS|KMH|MPH|ADS|MSL|STD|STA|ALT|SPD|GPS|AGO|TAS|IAS|FPM|REG|ACT|EST|NAN|NIL|TOO)$/.test(code)
    if(pair && valid(pair[1]) && valid(pair[2]) && pair[1]!==pair[2])return pair.slice(1)
    const codes=[]
    for(const line of lines){
      const m=line.match(/^(?:(?:FROM|TO|ORIGIN|DESTINATION|DEPARTURE|ARRIVAL|출발지?|도착지?)\s*[:·]?\s*)?([A-Z]{3})$/i)||line.match(/\(([A-Z]{3})\)$/)||line.match(/^([A-Z]{3})\s*\/\s*[A-Z]{4}$/)
      if(m && valid(m[1]) && !codes.includes(m[1]))codes.push(m[1])
    }
    return codes.length===2?codes:null
  }

  function sample(text,flight) {
    const lines=text.toUpperCase().split(/\n+/).map(s=>s.trim().replace(/\s+/g,' ')).filter(Boolean)
    if(!lines.some(l=>l.split(/[^A-Z0-9-]+/).includes(flight))) return null
    const body=lines.join('\n').replace(/[●•🟢]/gu,' ')
    if(/PREVIOUS FLIGHTS|FLIGHT HISTORY|PAST FLIGHTS|이전 항공편/.test(body))return null
    const clock='((?:[01]?\\d|2[0-3]):[0-5]\\d(?: ?(?:AM|PM))?(?: (?:UTC|GMT)(?:[+-]\\d{1,2}(?::\\d{2})?)?)?(?: \\+1)?)'
    const find=label=>[...body.matchAll(new RegExp('^(?:'+label+')[ :\\n]+'+clock+'$','gm'))].map(m=>m[1])
    let times=find('ETA|ESTIMATED ARRIVAL|ESTIMATED TIME OF ARRIVAL|도착 예정(?: 시각| 시간)?|예상 도착')
    if(!times.length && (!/ETD|DEPARTURE|출발 예정/.test(body) || /\bIN\s+\d{1,2}:\d{2}/.test(body))) times=find('ESTIMATED')
    const departures=find('ETD|ESTIMATED DEPARTURE|ESTIMATED TIME OF DEPARTURE|출발 예정(?: 시각| 시간)?|예상 출발')
    const eta=times.length===1?times[0]:''
    const etd=departures.length===1?departures[0]:''
    const speed=groundSpeed(body)
    const altitude=altitudeFeet(body)
    const travel=journey(body)
    const route=airportPair(text)
    if(route)travel.route=route
    let actual=find('ACTUAL DEPARTURE|ACTUAL TIME OF DEPARTURE|ATD|실제 출발(?: 시각| 시간)?')
    const schedule=find('SCHEDULED')
    const arrivals=find('ACTUAL ARRIVAL|ACTUAL TIME OF ARRIVAL|ATA|실제 도착(?: 시각| 시간)?')
    const row=find('ACTUAL')
    if(arrivals.length===1)travel.actualArrival=arrivals[0]
    if(!actual.length && !arrivals.length && !times.length && schedule.length===2 && row.length===2){
      actual=[row[0]]
      travel.actualArrival=row[1]
    }else if(!actual.length && (eta || travel.remaining!=null || schedule.length===2))actual=row
    if(schedule.length===2){
      const offsets=[...body.matchAll(/\(\s*(?:UTC|GMT)\s*([+\-−])\s*(\d{1,2}):([0-5]\d)\s*\)/g)]
        .map(([,sign,h,m])=>(sign==='+'?1:-1)*(Number(h)*60+Number(m)))
      if(offsets.length===2 && offsets.every(x=>Math.abs(x)<=840))travel.offsets=offsets
      if(!actual.length && !arrivals.length && !eta && travel.remaining==null){
        travel.schedule=schedule
        const distances=[...body.matchAll(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*KM\s*,?\s*N\/A\b/g)]
        if(distances.length===2 && !lostSignal(body)){
          ;[travel.flown,travel.left]=distances.map(m=>Number(m[1].replaceAll(',','')))
        }
      }
    }
    if(actual.length===1)travel.actual=actual[0]
    if(speed!=null)travel.speed=speed
    if(altitude!=null)travel.altitude=altitude
    return eta||etd||Object.keys(travel).length?{etd,eta,...travel}:null
  }
  if(typeof module!=='undefined'){module.exports={identity,sample,pollDelay};return}

  function visualRoute(panel){
    // FR24 displays two large, aligned airport codes above the smaller cities.
    const nodes=[]
    for(const el of panel.querySelectorAll('a,span,div,p,strong,b,h1,h2,h3,h4,button')){
      if(el.childElementCount)continue
      const code=el.textContent.trim().toUpperCase()
      if(!/^[A-Z]{3}$/.test(code))continue
      const css=getComputedStyle(el),size=parseFloat(css.fontSize)
      if(size<22 || css.visibility!=='visible' || css.opacity==='0')continue
      const rect=el.getBoundingClientRect()
      if(rect.width && rect.height)nodes.push({code,size,x:rect.left+rect.width/2,y:rect.top+rect.height/2})
    }
    const largest=Math.max(...nodes.map(n=>n.size))
    const row=nodes.filter(n=>n.size===largest).sort((a,b)=>a.x-b.x)
    if(row.length!==2 || Math.abs(row[0].y-row[1].y)>largest/2 || row[1].x-row[0].x<largest*2)return null
    return airportPair(row.map(n=>n.code).join('\n'))
  }

  let cached
  function panel(flight) {
    // Locate a visible callsign, then read only its compact detail card.
    const selectors='h1,h2,h3,h4,strong,b,span,a,[data-testid*="callsign" i],div,p'
    const matches=e=>e?.isConnected && e.childElementCount===0 &&
      e.textContent.trim().toUpperCase()===flight && e.getClientRects().length &&
      getComputedStyle(e).visibility==='visible'
    const anchors=matches(cached)?[cached]:[...document.querySelectorAll(selectors)].filter(matches)
    cached=null
    let fallback=null
    for(const a of anchors) {
      for(let e=a.parentElement;e && e!==document.body;e=e.parentElement){
        const r=e.getBoundingClientRect()
        if(r.width>720 || r.height>4200) break
        if(r.bottom<=0 || r.right<=0 || r.left>=innerWidth || r.top>=innerHeight)continue
        const text=e.innerText
        if(!text || text.length>6000) break
        const result=sample(text,flight)
        if(result){
          const linked=[...e.querySelectorAll('a[href*="/data/airports/"]')]
            .filter(el=>el.getClientRects().length && getComputedStyle(el).visibility==='visible')
            .map(el=>el.innerText.trim().match(/\b[A-Z]{3}\b/)?.[0]).filter(Boolean)
          const pair=[...new Set(linked)]
          const route=visualRoute(e) || (pair.length===2?pair:null) || fallback?.route || result.route
          if(route)result.route=route
          cached=a
          fallback=result
          if(result.remaining!=null && result.flown!=null && result.speed!=null && result.altitude!=null && result.route && result.actual)return result
        }
        if(e.matches('aside,article,[role="dialog"],[data-testid*="flight-panel"]'))break
      }
      if(fallback)return fallback
    }
    return null
  }

  const api=globalThis.browser||chrome
  globalThis.ffConnect=async (goal,id)=>{
    const target=identity(location.href)
    if(!target)return {error:'FR24 실시간 지도에서 항공기 한 대를 선택하세요. 주소에 호출부호와 운항 ID가 필요합니다.'}
    const token=crypto.randomUUID()
    const requestedAt=Date.now()
    let initial=panel(target.flight)
    for(const delay of [250,500,750]){
      if(initial?.route)break
      await new Promise(resolve=>setTimeout(resolve,delay))
      const here=identity(location.href)
      if(here?.key!==target.key || here.flight!==target.flight)return {error:'선택한 항공편이 변경되었습니다.'}
      initial=panel(target.flight)
    }
    const response=await api.runtime.sendMessage({type:'bind',goal,id,token,requestedAt,initial:initial||{}})
    if(response.error)return response
    globalThis.ffDetach?.()
    let card
    function show(state){
      if(!state.showCard){card?.remove();card=null;return}
      if(!card)card=globalThis.ffOverlay(state.session,token)
      else card.update(state.session)
    }
    show(response.state)
    let timer,deadline=response.state.session.eta, busy=false, closed=false
    const cleanup=()=>{
      closed=true
      clearTimeout(timer)
      card?.remove()
      api.storage.onChanged.removeListener(changed)
      window.removeEventListener('pagehide',leave)
    }
    const changed=(changes,area)=>{
      if(area!=='local' || !changes.state)return
      const next=changes.state.newValue?.session
      if(next?.watch?.token!==token)cleanup()
      else {deadline=next.eta;show(changes.state.newValue)}
    }
    const leave=()=>{
      cleanup()
      api.runtime.sendMessage({type:'detach',token}).catch(()=>{})
    }
    async function poll(){
      if(closed || busy)return
      busy=true
      try{
        const here=identity(location.href)
        if(here?.key!==target.key || here.flight!==target.flight){leave();return}
        const data=panel(target.flight)
        const eta=data?.eta||'', etd=data?.etd||''
        // Send unchanged zeros too. A blank field must reset a pending stop.
        const speed=data?.speed??null
        const r=await api.runtime.sendMessage({type:'reading',token,etd,eta,schedule:data?.schedule,offsets:data?.offsets,speed,altitude:data?.altitude??null,route:data?.route,actual:data?.actual,actualArrival:data?.actualArrival,remaining:data?.remaining,flown:data?.flown,left:data?.left})
        if(r?.error || !r?.state?.session)cleanup()
        else deadline=r.state.session.eta
      }catch{leave()}finally{busy=false;if(!closed)schedule()}
    }
    function schedule(){timer=setTimeout(poll,pollDelay(deadline,Date.now()))}
    globalThis.ffDetach=cleanup
    api.storage.onChanged.addListener(changed)
    window.addEventListener('pagehide',leave)
    if(!deadline)await poll()
    else schedule()
    return {ok:true}
  }
})()
