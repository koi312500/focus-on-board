const {test}=require('node:test'),a=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs')
test('restart, concurrent actions, goal alarm and exactly two notification requests',async()=>{
 let state,alarm,badge,now=1800000000000
 const notes=[], event={addListener(){}}
 const api={
  runtime:{onMessage:event,onStartup:event,onInstalled:event,getURL:x=>x},
  storage:{local:{get:async()=>({state}),set:async v=>{state=v.state}}},
  action:{setBadgeText:v=>{badge=v.text},setBadgeBackgroundColor(){}},
  alarms:{create:(n,v)=>{alarm=v.when},clear:()=>{alarm=null},onAlarm:event},
  notifications:{create:(id,v)=>notes.push(v.title)}
 }
 function boot(){
   const ctx=vm.createContext({browser:api,URL,structuredClone,crypto,Date:class extends Date{static now(){return now}}})
   for(const f of ['core','bg'])vm.runInContext(fs.readFileSync('src/'+f+'.js','utf8'),ctx)
   return ctx.enqueue
 }
 let send=boot()
 await send({type:'pin',data:{goal:1,flight:'AB',eta:null}})
 const id=state.session.id
 await Promise.all([send({type:'start',id}),send({type:'start',id})])
 alarm=null
 send=boot()
 now+=5000
 await send({type:'restore'})
 a.equal(alarm,now+55000)
 now+=60000
 await send({type:'restore'})
 a.equal(badge,'✓')
 a.equal(state.session.id,id)
 a.deepEqual(notes,['집중 시작'])
 await Promise.all([send({type:'stop',id}),send({type:'stop',id})])
 a.deepEqual(notes,['집중 시작','🪂 긴급 탈출 선언!!'])
 a.equal(state.history.length,1)
 a.equal(alarm,null)
})

test('ETA updates reschedule the alarm and survive lost readings and restart',async()=>{
 let state,alarm,now=Date.UTC(2026,11,6,19,0)
 const event={addListener(){}},notes=[]
 const api={
  runtime:{onMessage:event,onStartup:event,onInstalled:event,getURL:x=>x},
  storage:{local:{get:async()=>({state:structuredClone(state)}),set:async v=>{state=structuredClone(v.state)}}},
  action:{setBadgeText(){},setBadgeBackgroundColor(){}},
  alarms:{create:(n,v)=>{alarm=v.when},clear:()=>{alarm=null},onAlarm:event},
  notifications:{create:(id,v)=>notes.push(v)}
 }
 function boot(){
  const ctx=vm.createContext({browser:api,URL,structuredClone,crypto,Date:class extends Date{static now(){return now}}})
  for(const f of ['core','bg'])vm.runInContext(fs.readFileSync('src/'+f+'.js','utf8'),ctx)
  return ctx.enqueue
 }
 let send=boot()
 const target={tab:2,url:'https://www.flightradar24.com/AAR360/3abc1234',token:'test'}
 await send({...target,type:'bind',goal:50,initial:{eta:'7:31 PM UTC',flown:641}})
 const id=state.session.id
 a.equal(state.session.start,now)
 a.equal(state.session.startKm,641)
 a.equal(notes.length,1)
 await send({type:'pause',id})
 await send({...target,type:'bind',goal:50,id,initial:{eta:'7:31 PM UTC'}})
 a.equal(state.session.pausedAt,now)
 a.equal(notes.length,1)
 await send({type:'resume',id})
 const read=eta=>send({...target,type:'reading',eta})
 await read('7:31 PM UTC')
 await send({type:'start',id})
 a.equal(alarm,now+32*60000)
 a.match(notes[0].message,/31분/)
 await read('7:45 PM UTC')
 a.equal(alarm,now+46*60000)
 await read('7:25 PM UTC')
 a.equal(alarm,now+26*60000)
 await read('')
 a.equal(alarm,now+26*60000)
 alarm=null
 send=boot()
 await send({type:'gone'})
 await send({type:'restore'})
 a.equal(alarm,now+26*60000)
 now+=26*60000
 await send({type:'restore'})
 a.equal(state.session.id,id)
 a.equal(alarm,null)
 a.equal(notes.length,1)
})

test('opt-in webhook sends only two study events without flight or URL; opt out persists',async()=>{
 let db={},now=Date.UTC(2026,11,6,12),fail=false
 const requests=[],event={addListener(){}}
 const api={
  runtime:{onMessage:event,onStartup:event,onInstalled:event,getURL:x=>x},
  storage:{local:{get:async k=>({[k]:structuredClone(db[k])}),set:async v=>Object.assign(db,structuredClone(v))}},
  action:{setBadgeText(){},setBadgeBackgroundColor(){}},
  permissions:{contains:async()=>true,remove:async()=>true},
  alarms:{create(){},clear(){},onAlarm:event},
  notifications:{create:async()=>{}}
 }
 const ctx=vm.createContext({browser:api,URL,AbortSignal,structuredClone,crypto,Date:class extends Date{static now(){return now}},
  fetch:async(url,opts)=>{requests.push({url,opts});return {ok:!fail}}})
 for(const f of ['core','bg'])vm.runInContext(fs.readFileSync('src/'+f+'.js','utf8'),ctx)
 const send=ctx.enqueue
 const cycle=async()=>{
  await send({type:'pin',data:{flight:'AAR360',goal:15}})
  const id=db.state.session.id
  await send({type:'start',id})
  await send({type:'start',id})
  await send({type:'restore'})
  now+=65000
  await send({type:'stop',id,auto:true})
  await send({type:'stop',id})
 }
 await cycle()
 a.equal(requests.length,0)
 for(const url of ['http://example.org','https://www.flightradar24.com/test','https://user@example.org'])
  a.ok((await send({type:'hook',url})).error)
 const url='https://example.org/secret'
 await send({type:'hook',url})
 a.ok(!JSON.stringify(db.state).includes('secret'))
 await cycle()
 a.equal(requests.length,2)
 for(const {url:to,opts} of requests){
  a.equal(to,url)
  a.equal(opts.redirect,'error')
  a.equal(opts.credentials,'omit')
  a.deepEqual(Object.keys(JSON.parse(opts.body)).sort(),['elapsedSeconds','event','timestamp'])
 }
 a.equal(JSON.parse(requests[0].opts.body).event,'start')
 a.equal(JSON.parse(requests[1].opts.body).elapsedSeconds,65)
 fail=true
 await send({type:'hook',url:'https://discord.com/api/webhooks/a/b'})
 await cycle()
 a.match(db.state.hookStatus,/실패/)
 const first=JSON.parse(requests[2].opts.body),last=JSON.parse(requests[3].opts.body)
 a.ok(first.embeds[0].title.includes('AAR360'))
 a.match(last.embeds[0].title,/착륙했어요!!/)
 a.ok(first.embeds[0].fields.some(f=>f.name.includes('도착 예정')))
 a.ok(first.embeds[0].fields.some(f=>f.value.includes('<t:')))
 a.deepEqual(last.embeds[0].fields.map(f=>f.value),['1분 5초','0초','확인 불가'])
 a.deepEqual(last.allowed_mentions.parse,[])
 a.ok(!JSON.stringify(last).includes('/api/webhooks/'))
 a.equal(db.state.session,null)
 await send({type:'hook',url:''})
 await cycle()
 a.equal(requests.length,4)
 a.equal(db.endpoint,'')
})
test('immediate link, airports and clocks, preserved break, one receipt per event and no duplicate webhook',async()=>{
 let now=Date.UTC(2026,11,6,13,53),db={},calls=[]
 const event={addListener(){}}
 const api={runtime:{onMessage:event,onStartup:event,onInstalled:event,getURL:x=>x},
  storage:{local:{get:async k=>({[k]:structuredClone(db[k])}),set:async v=>Object.assign(db,structuredClone(v))}},
  action:{setBadgeText(){},setBadgeBackgroundColor(){}},permissions:{contains:async()=>true},
  alarms:{create(){},clear(){},onAlarm:event},notifications:{create:async()=>{}}}
 const ctx=vm.createContext({browser:api,URL,AbortSignal,structuredClone,crypto,Date:class extends Date{static now(){return now}},
  fetch:async(url,opts)=>{
    a.equal(new URL(url).searchParams.get('wait'),'true')
    calls.push(JSON.parse(opts.body))
    return {ok:true,json:async()=>({id:'123456789012345678',channel_id:'223456789012345678',guild_id:'323456789012345678'})}
  }})
 for(const f of ['core','bg'])vm.runInContext(fs.readFileSync('src/'+f+'.js','utf8'),ctx)
 const send=ctx.enqueue
 await send({type:'hook',url:'https://discord.com/api/webhooks/example/secret'})
 const target={type:'bind',tab:3,url:'https://www.flightradar24.com/AAR360/3abc1234',token:'sample',goal:50,initial:{remaining:315,flown:641,left:4061,route:['ICN','NRT'],actual:'7:02 PM',eta:'12:08 AM'}}
 await send(target)
 const id=db.state.session.id
 a.equal(db.state.session.start,now)
 a.equal(calls.length,1)
 a.equal(calls[0].embeds[0].url,target.url)
 a.doesNotMatch(JSON.stringify(calls[0]),/시각은 지도 표시 기준/)
 a.equal(calls[0].embeds[0].fields[0].value,'7:02 PM')
 a.equal(calls[0].embeds[0].fields[1].value,'12:08 AM')
 a.equal(calls[0].embeds[0].fields[2].value,'4,702 km')
 a.match(calls[0].embeds[0].title,/ICN → NRT/)
 now+=60000
 await send({type:'pause',id})
 await send({...target,id})
 now+=30000
 await send({type:'resume',id})
 await send({...target,type:'reading',flown:700,remaining:314})
 await send({type:'stop',id})
 a.equal(calls.length,2)
 a.match(calls[1].embeds[0].title,/긴급 탈출 선언!!/)
 const summary=calls[1].embeds[0]
 a.deepEqual(summary.fields.map(f=>f.value),['1분','30초','59 km'])
 a.deepEqual(summary.fields.map(f=>f.name),['📚 순집중 시간','🍱 기내식 시간','세션 중 이동'])
 a.ok(summary.fields.every(f=>f.inline))
 a.equal(summary.url,target.url)
 a.ok(!summary.description && !summary.author && !summary.footer)
 a.equal(db.state.hookReceipt.id,'123456789012345678')
 await send({type:'testHook'})
 a.equal(calls.length,3)
 a.match(calls[2].embeds[0].title,/연결 테스트/)
 a.equal(db.state.history.length,1)
})
