const {test}=require('node:test'), a=require('node:assert/strict')
const {change,compare}=require('./src/core.js')
test('only a confirmed arrival displays zero remaining without changing measured distance',async()=>{
 const vm=require('node:vm'),fs=require('node:fs')
 const labels=[],points=[]
 const ctx=new Proxy({fillText:t=>labels.push(t),translate:x=>points.push(x),createLinearGradient:()=>({addColorStop(){}})},{get:(o,k)=>o[k]??(()=>{})})
 const env=vm.createContext({OffscreenCanvas:class{getContext(){return ctx} convertToBlob(){}}})
 for(const f of ['core','ticket'])vm.runInContext(fs.readFileSync('src/'+f+'.js','utf8'),env)
 const flight=Object.freeze({flight:'KAL1314',route:['CJU','GMP'],flown:451,left:1,totalKm:452,startKm:441,landed:true})
 for(const flown of [1,12,null]){
   labels.length=0
   await env.ticketImage({isScheduled:true,scheduledDeparture:'8:25 PM',flown,left:450,totalKm:451},'start')
   a.deepEqual(labels.slice(-6),['MOVED','0 km','REMAINING','451 km','EST. TOTAL','451 km'])
   a.ok(labels.includes('0% FLOWN'))
   a.ok(labels.includes('SCHEDULED DEPARTURE'))
   a.equal(points.pop(),332)
 }
 await env.ticketImage({flown:100,left:300},'start')
 a.ok(labels.includes('25% FLOWN'))
 a.equal(points.pop(),436)
 await env.ticketImage(flight,'stop')
 a.ok(labels.includes('100% FLOWN'))
 a.deepEqual(labels.slice(-6),['FLOWN','451 km','REMAINING','0 km','TOTAL','451 km'])
 a.equal(points.pop(),748)
 a.equal(globalThis.ffTime.distanceSinceStart(flight),10)
 labels.length=0
 await env.ticketImage({...flight,actualArrival:'9:37 PM',screenEta:'9:40 PM'},'stop')
 a.ok(labels.includes('ACTUAL ARRIVAL') && labels.includes('9:37 PM') && !labels.includes('9:40 PM'))
 labels.length=0
 await env.ticketImage({...flight,detectedAt:Date.UTC(2026,11,6,15,2),offsets:[540,540],screenEta:'9:40 PM'},'stop')
 a.ok(labels.includes('LANDING DETECTED') && labels.includes('00:02 UTC+09:00') && !labels.includes('9:40 PM'))
 labels.length=0
 await env.ticketImage({...flight,detectedAt:Date.UTC(2026,11,6,15,2)},'stop')
 a.ok(labels.includes('15:02 UTC'))
 await env.ticketImage({...flight,landed:false},'stop')
 a.equal(labels.at(-3),'1 km')
 a.ok(points.pop()<748)
 await env.ticketImage({...flight,flown:null,left:null},'stop')
 a.equal(labels.at(-3),'0 km')
 a.equal(points.pop(),748)
})
test('ground speed in knots and km/h without treating missing speed as zero',()=>{
 const show=speed=>globalThis.ffTime.motionText({altitude:1375,speed})
 a.equal(show(148),'고도 1,375 ft (0.42 km) · 지상 속도 148 kt (274 km/h)')
 a.match(show(0),/0 kt \(0 km\/h\)/)
 a.match(show(400/1.852),/216 kt \(400 km\/h\)/)
 a.doesNotMatch(show(null),/km\/h|0 kt/)
})
test('minute ETA covers its last second without shifting the original ETA',()=>{
 const {focusDeadline,motionText}=globalThis.ffTime
 const eta=Date.UTC(2026,11,6,20,31)
 const s={eta,timeSource:'absolute',end:eta}
 a.equal(focusDeadline(s),eta+60000)
 a.ok(focusDeadline(s)>eta+59999)
 a.equal(focusDeadline({end:eta}),eta)
 a.equal(focusDeadline({eta:null,end:null}),null)
 a.equal(focusDeadline({eta:Date.UTC(2026,11,6,23,59),timeSource:'absolute'}),Date.UTC(2026,11,7))
 const relative={start:eta-600000}
 const read=(at,n)=>require('./src/core.js').applyTiming(relative,{remaining:n,eta:'8:31 PM'},at)
 read(eta-90000,1)
 a.equal(focusDeadline(relative),eta+60000)
 read(eta-15000,0)
 read(eta+59999,0)
 a.equal(focusDeadline(relative),eta+60000)
 a.match(motionText({altitude:35000,speed:0}),/10.67 km/)
 a.doesNotMatch(motionText({altitude:null,speed:null}),/km/)
 a.match(motionText({altitude:0,speed:0}),/0 ft \(0 km\)/)
})
const t=1800000000000, data={flight:'KE 1',goal:60,eta:t+3600000,etd:t,url:''}
const pin=()=>change({}, {type:'pin',data},t)
const act=(s,type,time=t,extra={})=>change(s,{type,id:s.session?.id,...extra},time)
test('overnight and time difference',()=>{
 a.equal(compare(data),0)
 a.equal(compare({...data,eta:t+3900000}),5)
 a.throws(()=>compare({...data,eta:t-1}))
})
test('only HTTPS FR24 links',()=>{
 for(const url of ['https://www.flightradar24.com.evil.org','javascript:alert(1)','https://evil.org@flightradar24.com/'])a.throws(()=>change({},{type:'pin',data:{...data,url}},t))
})
test('pin lock, duplicate start and stale stop',()=>{
 const p=pin(),s=act(p,'start')
 a.throws(()=>act(s,'start'))
 a.throws(()=>act(s,'pin',t,{data}))
 a.throws(()=>act(s,'stop',t,{id:'old'}))
 a.equal(s.session.end,t+3600000)
})
test('ETA changes and overdue goal never stop session',()=>{
 const s=act(pin(),'start'), later=act(s,'eta',t+7200000,{eta:t+7500000})
 a.equal(later.session.start,t)
 const done=act(later,'stop',t+7800000)
 a.equal(done.history[0].stop-t,7800000)
 a.equal(done.session,null)
 a.equal(act(done,'clear').history.length,0)
})
test('optional times, invalid goals, cancel',()=>{
 a.equal(act(pin(),'cancel').session,null)
 for(const goal of [0,1.1,NaN,1441])a.throws(()=>change({},{type:'pin',data:{...data,goal}},t))
 a.equal(compare({eta:null,etd:null,goal:45}),null)
})
const {etaTime}=require('./src/core.js')
test('AAR360 7:31 PM is the study deadline, including before start',()=>{
 const now=new Date(2026,11,6,19,0).getTime()
 const eta=etaTime('7:31 PM',now)
 a.equal(eta-now,31*60000)
 const p=change({},{type:'pin',data:{...data,goal:50,etd:null,eta}},now)
 const s=act(p,'start',now+60000)
 a.equal(s.session.end,eta)
 a.equal(s.session.goal,30)
 const later=act(s,'eta',now+120000,{eta:eta+600000})
 a.equal(later.session.end,eta+600000)
 a.equal(later.session.goal,40)
 a.equal(later.session.start,s.session.start)
})
test('midnight, timezone, earlier updates and rollover',()=>{
 const now=Date.UTC(2026,11,6,23,50)
 a.equal(etaTime('12:05 AM UTC',now),now+15*60000)
 a.equal(etaTime('12:05 PM UTC',now),now+(12*60+15)*60000)
 a.equal(etaTime('08:05 UTC+8',now),now+15*60000)
 a.equal(etaTime('08:05',now,null,480),now+15*60000)
 a.equal(etaTime('23:49 UTC',now,now+60000),now-60000)
 a.equal(etaTime('7:31 PM UTC +1',now),Date.UTC(2026,11,7,19,31))
})
const {checkStop}=require('./src/core.js')
test('arrival needs flight altitude, ETA proximity and two explicit zeros',()=>{
 const s={start:t,eta:t+3600000,watch:{}}
 const read=(altitude,sec)=>checkStop(s,{altitude},t+sec*1000)
 a.equal(read(0,0),false)
 a.equal(read(0,30),false)
 a.equal(read(12,60),false)
 a.equal(read(0,90),false)
 a.equal(read(35000,120),false)
 a.equal(read(0,150),false)
 a.equal(read(0,180),false)
 a.equal(read(0,3300),false)
 a.equal(read(null,3330),false)
 a.equal(read(0,3360),false)
 a.equal(read(3,3390),false)
 a.equal(read(0,3420),false)
 a.equal(read(0,3421),false)
 a.equal(read(0,3600),false)
 a.equal(read(0,3630),true)
})
test('duration wins over local ETA and does not drift while screen is unchanged',()=>{
 const {applyTiming}=require('./src/core.js')
 const s={}
 applyTiming(s,{eta:'12:08 AM',remaining:315},t)
 a.equal(s.eta,t+315*60000)
 applyTiming(s,{eta:'12:08 AM',remaining:315},t+30000)
 a.equal(s.eta,t+315*60000)
 applyTiming(s,{eta:'12:08 AM',remaining:314},t+60000)
 a.equal(s.eta,t+315*60000)
 applyTiming(s,{eta:'12:18 AM',remaining:324},t+60000)
 a.equal(s.eta,t+325*60000)
 applyTiming(s,{eta:'12:18 AM'},t+90000)
 a.equal(s.eta,t+325*60000)
 const unknown={}
 applyTiming(unknown,{eta:'12:08 AM'},t)
 a.equal(unknown.eta,null)
})
test('meal breaks survive reload and stop excludes an open break; session km from displayed delta',()=>{
 const p=pin();p.session.flown=641
 const s=act(p,'start')
 const b=act(s,'pause',t+60000)
 a.throws(()=>act(b,'pause',t+61000))
 const resumed=act(JSON.parse(JSON.stringify(b)),'resume',t+90000)
 a.equal(resumed.session.end,s.session.end)
 a.throws(()=>act(resumed,'resume',t+91000))
 const again=act(resumed,'pause',t+150000)
 again.session.flown=812
 const h=act(again,'stop',t+200000,{auto:true}).history[0]
 a.equal(h.studyMs,120000)
 a.equal(h.breakMs,80000)
 a.equal(h.sessionKm,171)
 a.equal(h.auto,true)
})
test('missing distance is never reported as zero',()=>{
 const s=act(pin(),'start')
 s.session.flown=1234
 a.equal(act(s,'stop',t+30000).history[0].sessionKm,null)
})
test('two actual zeros in fast mode, missing altitude resets',()=>{
 const s={start:t,eta:t+120000,watch:{}}
 a.equal(checkStop(s,{altitude:1200},t),false)
 a.equal(checkStop(s,{altitude:0},t+3000),false)
 a.equal(checkStop(s,{altitude:null},t+6000),false)
 a.equal(checkStop(s,{altitude:0},t+9000),false)
 a.equal(checkStop(s,{altitude:0},t+12000),true)
})

test('surface speed and low positive altitude never arm a stop',()=>{
 const s={start:t,eta:t+60000,watch:{moved:true,speed:0}}
 for(const [i,v] of [0,0,200,0,0,999,0,0,1000,0,0.1,0,-3,0].entries())a.equal(checkStop(s,{altitude:v},t+i*3000),false)
 a.equal(checkStop(s,{altitude:0},t+42000),true)
})
test('altitude OR ground speed independently completes the session',()=>{
 const run=(initial,values)=>{
  const s={start:t,eta:t+60000,watch:{}}
  checkStop(s,initial,t)
  return values.map((data,i)=>checkStop(s,data,t+(i+1)*3000))
 }
 const high={altitude:35000,speed:400},low={altitude:0,speed:110},still={altitude:450,speed:0}
 a.deepEqual(run(high,[low,low]),[false,true])
 a.deepEqual(run(high,[still,still,still]),[false,false,true])
 a.deepEqual(run({speed:120},[{speed:0},{speed:0},{speed:0}]),[false,false,true])
 a.deepEqual(run(high,[low,still,low,still,{},still,still]),Array(7).fill(false))
 a.deepEqual(run({},[still,still,still]),[false,false,false])
})
