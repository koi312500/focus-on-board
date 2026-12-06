const {test}=require('node:test'),assert=require('node:assert/strict')
test('JJA141 scheduled panel uses destination offset, then live data without a second start',()=>{
 const {applyTiming,checkStop}=require('./src/core.js')
 const text='JJA141\nGMP\nSEOUL\nKST (UTC +09:00)\nCJU\nJEJU\nKST (UTC +09:00)\nSCHEDULED 8:25 PM\nSCHEDULED 9:40 PM\n1 km, N/A\n450 km, N/A\nBAROMETRIC ALT. 0 ft\nGROUND SPEED 3 kts'
 const now=Date.UTC(2026,11,6,11,33),s={start:now,watch:{}}
 const m=sample(text,'JJA141')
 applyTiming(s,m,now)
 assert.equal(s.scheduledDeparture,'8:25 PM')
 assert.equal(s.screenEta,'9:40 PM')
 assert.equal(s.actual,undefined)
 assert.equal(s.eta,Date.UTC(2026,11,6,12,40))
 assert.equal(s.totalKm,451)
 assert.equal(s.left,450)
 assert.equal(s.goal,67)
 for(let i=0;i<4;i++)assert.equal(checkStop(s,{speed:0,altitude:0},s.eta+i*3000),false)
 const noZone={}
 applyTiming(noZone,sample(text.replaceAll('KST (UTC +09:00)',''),'JJA141'),now)
 assert.equal(noZone.eta,null)
 assert.equal(noZone.screenEta,'9:40 PM')
 const midnight={}
 applyTiming(midnight,sample(text.replace('9:40 PM','12:40 AM').replace('CJU\nJEJU\nKST (UTC +09:00)','CJU\nJEJU\nUTC (UTC +08:00)'),'JJA141'),now)
 assert.equal(midnight.eta,Date.UTC(2026,11,6,16,40))
 const live=sample(text.replace('1 km, N/A\n450 km, N/A','ACTUAL 8:41 PM\nESTIMATED 9:50 PM\n20 km, 00:02 ago\n435 km, in 01:07'),'JJA141')
 applyTiming(s,live,now+600000)
 assert.equal(s.timeSource,'relative')
 assert.equal(s.actual,'8:41 PM')
 assert.equal(s.screenEta,'9:50 PM')
 assert.equal(s.start,now)
 applyTiming(s,m,now+630000)
 assert.equal(s.screenEta,'9:50 PM')
 assert.equal(s.flown,20)
})
const {sample,identity}=require('./src/reader.js')
test('arrival clocks require an explicit label or a paired actual row',()=>{
 const read=t=>sample('FF024\nGMP\nCJU\nSCHEDULED 8:25 PM\nSCHEDULED 9:40 PM\n'+t,'FF024')
 for(const label of ['ACTUAL ARRIVAL','ATA','실제 도착','Actual time of arrival']){
   const result=read('ACTUAL 8:25 PM\n'+label+' 9:37 PM')
   assert.equal(result.actualArrival,'9:37 PM')
   assert.equal(result.schedule,undefined)
 }
 const pair=read('ACTUAL 8:25 PM\nACTUAL 9:37 PM')
 assert.equal(pair.actual,'8:25 PM')
 assert.equal(pair.actualArrival,'9:37 PM')
 assert.equal(read('ACTUAL 8:25 PM\nESTIMATED 9:40 PM').actualArrival,undefined)
 assert.equal(read('ACTUAL 8:25 PM').actualArrival,undefined)
 const s={}
 require('./src/core.js').applyTiming(s,pair,Date.now())
 assert.equal(s.actualArrival,'9:37 PM')
})
test('KAL1314 abbreviated barometric altitude, not vertical speed or locked GPS',()=>{
 const read=x=>sample('KAL1314\nBAROMETRIC ALT.\n'+x+'\nVERTICAL SPEED\n-1,088 fpm\nGPS ALTITUDE\n🔒\nTRACK\n315°\nGROUND SPEED\n231 kts','KAL1314')
 assert.equal(read('5,400 ft').altitude,5400)
 assert.equal(read('5,400 ft').speed,231)
 assert.equal(read('0 ft').altitude,0)
 for(const x of ['—','N/A','0 fpm','0 ft\nSignal lost','Ground','🔒'])assert.equal(read(x)?.altitude,undefined)
})
test('TWB810 airport columns stay separate from time zones and registration',()=>{
 const read=route=>sample('TWB810\nTW810\nB738\nTrinity Airways\n'+route+'\nSCHEDULED 7:15 PM\nSCHEDULED 8:20 PM\nACTUAL 7:56 PM\nESTIMATED 8:37 PM\n292 km, 00:26 ago\n42 km, in 00:14\nREGISTRATION\nHL8329\nUSA','TWB810')
 for(const route of ['CJU\nJEJU\nKST\n(UTC +09:00)\nTAE\nDAEGU\nKST\n(UTC +09:00)','cju Jeju KST (UTC +09:00)\ntae Daegu KST (UTC +09:00)','CJU\nJEJU\nKST (UTC +09:00)\nTAE\nDAEGU\nKST (UTC +09:00)']){
   assert.deepEqual(read(route).route,['CJU','TAE'])
 }
 assert.equal(read('CJU\nJEJU\nKST\n(UTC +09:00)').route,undefined)
 assert.equal(read('CJU\nTAE\nPUS').route,undefined)
})
test('one flight path only, no history or ambiguous URLs',()=>{
 assert.equal(identity('https://www.flightradar24.com/KAL123/3abc1234?x=1').flight,'KAL123')
 for(const u of ['https://evil.com/KAL123/3abc1234','https://www.flightradar24.com/data/flights/ke123','https://www.flightradar24.com/'])assert.equal(identity(u),null)
})
test('only times, no status interpretation',()=>{
 assert.deepEqual(sample('KAL123\nETD 11:00\nEstimated arrival\n12:15 UTC\nAirborne','KAL123'),{etd:'11:00',eta:'12:15 UTC'})
 assert.deepEqual(sample('KAL123\n도착 예정 11:55\n착륙 완료','KAL123'),{etd:'',eta:'11:55'})
 assert.equal(sample('KAL123\nEstimated\n11:20\nEstimated\n12:00','KAL123'),null)
 assert.equal(sample('KAL1234\nETA 12:15','KAL123'),null)
 assert.equal(sample('KAL123\nLanded 12:14','KAL123'),null)
 assert.equal(sample('KAL123\nETA 25:19','KAL123'),null)
})
test('adaptive text check without network calls or status detection',()=>{
 const code=require('node:fs').readFileSync('src/reader.js','utf8')
 assert.match(code,/setTimeout\(poll,pollDelay/)
 assert.doesNotMatch(code,/MutationObserver|fetch\(|XMLHttpRequest|airborne|landed|phase/i)
})
test('altitude units, labels and explicit zero only',()=>{
 const parse=t=>sample('KAL123\n'+t,'KAL123')?.altitude??null
 assert.equal(parse('Calibrated altitude\n35,000 ft'),35000)
 assert.equal(parse('고도 0 m'),0)
 assert.equal(parse('Barometric altitude 0 ft'),0)
 assert.equal(parse('Altitude 0'),0)
 assert.equal(parse('Altitude 0.1 ft'),0.1)
 assert.equal(parse('Altitude 0 ft\nGround speed 140 kt'),0)
 assert.ok(Math.abs(parse('보정 고도 304.8 미터')-1000)<0.0001)
 assert.equal(parse('GPS altitude 0 ft\nCalibrated altitude 500 ft'),500)
 assert.equal(parse('Height above ground 0 m\nCalibrated altitude 500 ft'),0)
 for(const x of ['Ground speed 0 kt','Vertical speed 0 ft/min','Altitude —','Altitude N/A','Altitude 0 ft\nSignal lost','Altitude 0 ft\nAltitude 300 ft','Altitude Ground','Altitude 0 fpm','Altitude 0 ft/min','Altitude 0\nft/min'])assert.equal(parse(x),null,x)
})
test('connection mounts an overlay and host permissions are optional',()=>{
 const fs=require('node:fs')
 for(const name of ['chrome','firefox']){
  const m=JSON.parse(fs.readFileSync(name+'.json','utf8'))
  assert.deepEqual(m.optional_host_permissions,['https://*/*'])
  assert.equal(m.host_permissions,undefined)
 }
 assert.match(fs.readFileSync('src/reader.js','utf8'),/ffOverlay/)
 assert.match(fs.readFileSync('src/overlay.js','utf8'),/attachShadow/)
})
test('screenshot: distance flown, remaining and time to arrival',()=>{
 const value=sample('AAR360\nACTUAL 7:02 PM\nESTIMATED ● 12:08 AM\n641 km, 00:50 ago\n4,061 km, in 05:15','AAR360')
 assert.equal(value.eta,'12:08 AM')
 assert.equal(value.remaining,315)
 assert.equal(value.flown,641)
 assert.equal(value.left,4061)
 assert.equal(sample('AAR360\nETD 12:00 UTC\nESTIMATED 12:08 AM\n4,061 km, in 05:15','AAR360').eta,'12:08 AM')
 assert.equal(sample('AAR360\n641 km, 00:50 ago','AAR360')?.remaining,undefined)
 assert.equal(sample('AAR360\n4,061 km,\nin 05:15','AAR360').remaining,315)
})
test('panel airport pair and actual departure, no schedule substitution',()=>{
 for(const route of ['ICN\nSeoul\nNRT\nTokyo','ICN → NRT','Seoul (ICN)\nTokyo (NRT)','FROM ICN\nTO NRT']){
  const v=sample('AAR360\n'+route+'\nSCHEDULED 6:50 PM\nACTUAL 7:02 PM\nESTIMATED 12:08 AM\n641 km, 00:50 ago\n4,061 km, in 05:15','AAR360')
  assert.deepEqual(v.route,['ICN','NRT'])
  assert.equal(v.actual,'7:02 PM')
  assert.equal(v.left,4061)
 }
 const v=sample('AAR360\nETA 12:08 AM\nETD 7:00 PM\nUTC\nKTS','AAR360')
 assert.equal(v.route,undefined)
 assert.equal(v.actual,undefined)
 assert.equal(sample('AAR360\nACTUAL 7:02 PM\nACTUAL 12:08 AM\nETA 12:08 AM','AAR360').actual,undefined)
})
test('faster only within three minutes of ETA, delayed flight backs off',()=>{
 const {pollDelay}=require('./src/reader.js')
 assert.equal(pollDelay(null,1000),30000)
 assert.equal(pollDelay(601000,1000),30000)
 assert.equal(pollDelay(191000,1000),10000)
 assert.equal(pollDelay(181000,1000),3000)
 assert.equal(pollDelay(100,1000),3000)
})
