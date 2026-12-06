function detectedClock(at,offset){
  if(!Number.isFinite(at))return null
  const minutes=Number.isInteger(offset) && Math.abs(offset)<=840?offset:0
  const pad=n=>String(n).padStart(2,'0')
  const d=new Date(at+minutes*60000)
  const abs=Math.abs(minutes)
  const zone=minutes?(minutes<0?'-':'+')+pad(Math.floor(abs/60))+':'+pad(abs%60):''
  return pad(d.getUTCHours())+':'+pad(d.getUTCMinutes())+' UTC'+zone
}

// Local, data-driven boarding pass. Fonts and drawing primitives only.
async function ticketImage(s,event){
  const c=new OffscreenCanvas(1080,464)
  const g=c.getContext('2d')
  const ink='#f3f8ff',soft='#b3cdd4',mint=event==='stop'?(s.landed?'#ffca86':'#ff9b87'):'#86f2cc'
  const bg=g.createLinearGradient(0,0,1080,464)
  bg.addColorStop(0,'#0d2239');bg.addColorStop(1,'#104750')
  g.fillStyle=bg;g.fillRect(0,0,1080,464)
  const text=(value,x,y,size,color=ink,align='left',weight=600,width=990)=>{
    g.font=weight+' '+size+'px "Segoe UI", Arial, sans-serif'
    g.textAlign=align;g.fillStyle=color;g.fillText(value,x,y,width)
  }
  function dot(x,y,r,color){
    g.fillStyle=color;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill()
  }
  function line(x,y,u,v,color,width=2){
    g.strokeStyle=color;g.lineWidth=width;g.beginPath();g.moveTo(x,y);g.lineTo(u,v);g.stroke()
  }
  g.save()
  g.globalAlpha=.085
  for(let x=10;x<1080;x+=18)for(let y=0;y<335;y+=18){
    if(Math.sin(x/66+y/90)+Math.cos(y/53-x/100)>.48)dot(x,y,2,'#c5e9eb')
  }
  g.restore()
  g.fillStyle=mint;g.fillRect(0,0,1080,7)
  text('FOCUS  ON  BOARD',48,62,25,mint,'left',700)
  line(324,40,324,65,'#547381')
  text(s.flight,350,63,30,ink,'left',700,320)
  text(event==='stop'?(s.landed?'LANDED':'EARLY  EXIT'):'FOCUS  SESSION',1032,61,22,soft,'right',600)
  line(48,92,1032,92,'#ffffff26')
  const arrived=event==='stop' && s.landed===true
  const arrivalLabel=arrived?(s.actualArrival?'ACTUAL ARRIVAL':'LANDING DETECTED'):
    (s.isScheduled?'SCHEDULED ARRIVAL':'ESTIMATED ARRIVAL')
  const arrivalTime=arrived?(s.actualArrival||detectedClock(s.detectedAt,s.offsets?.[1])):s.screenEta
  const codes=s.route||['—','—']
  for(const i of [0,1]){
    const x=i?1032:48, align=i?'right':'left'
    text(i?'TO':'FROM',x,144,21,soft,align)
    text(codes[i],x,240,106,ink,align,700,275)
    text(i?arrivalLabel:(!s.actual && s.scheduledDeparture?'SCHEDULED DEPARTURE':'ACTUAL DEPARTURE'),x,287,19,mint,align)
    text((i?arrivalTime:s.actual||s.scheduledDeparture)||'—',x,330,34,ink,align,600,375)
  }
  const beforeDeparture=s.isScheduled && !s.actual && !arrived
  const known=arrived || beforeDeparture || (Number.isFinite(s.flown)&&Number.isFinite(s.left)&&s.flown+s.left>0)
  const ratio=arrived?1:beforeDeparture?0:known?s.flown/(s.flown+s.left):.5
  const point=t=>[332+t*416,217-244*t*(1-t)]
  for(let i=0;i<=80;i++){
    const [x,y]=point(i/80)
    dot(x,y,i===0||i===80?7:2.05,known&&i/80<=ratio?mint:'#7899a8')
  }
  const [px,py]=point(ratio)
  g.save();g.translate(px,py);g.rotate(Math.atan((ratio*2-1)*244/416))
  dot(0,0,34,'#123548')
  g.fillStyle=mint
  const shape=[[30,0],[24,-4],[9,-5],[-8,-29],[-14,-29],[-6,-5],[-22,-4],[-28,-12],[-31,-12],[-28,0],[-31,12],[-28,12],[-22,4],[-6,5],[-14,29],[-8,29],[9,5],[24,4]]
  g.beginPath();for(const [x,y] of shape)g.lineTo(x,y);g.closePath();g.fill();g.restore()
  if(known)text(Math.round(ratio*100)+'% FLOWN',540,250,21,soft,'center')
  g.fillStyle='#071c2d77';g.fillRect(0,362,1080,102)
  g.setLineDash([7,7]);line(0,362,1080,362,'#7d9ba7');g.setLineDash([])
  const km=n=>Number.isFinite(n)?n.toLocaleString('en-US')+' km':'—'
  const finalKm=Number.isFinite(s.flown)?s.flown:s.totalKm
  const dist=globalThis.ffTime.flightDistances(s)
  const data=[[s.isScheduled?'MOVED':'FLOWN',km(arrived?finalKm:dist.flown)],['REMAINING',km(arrived?0:dist.left)],[arrived?'TOTAL':'EST. TOTAL',km(arrived?finalKm:dist.totalKm)]]
  data.forEach(([key,val],i)=>{
    const x=48+345*i
    if(i)line(x-30,385,x-30,443,'#ffffff33')
    text(key,x,399,18,soft)
    text(val,x,440,32,i===1?mint:ink,'left',650,294)
  })
  return c.convertToBlob({type:'image/png'})
}
