'use strict'
const $=s=>document.querySelector(s), audio=$('audio'), shelf=$('#shelf')
const tell=s=>$('#message').textContent=s
let book, current=-1, image, lastSave=0
const db=new Promise((resolve,reject)=>{
  const r=indexedDB.open('folio',1)
  r.onupgradeneeded=()=>r.result.createObjectStore('books')
  r.onsuccess=()=>resolve(r.result)
  r.onerror=()=>reject(r.error)
})
async function store(method,...args){
  const conn=await db
  return new Promise((resolve,reject)=>{
    const tx=conn.transaction('books',method.startsWith('get')?'readonly':'readwrite')
    const r=tx.objectStore('books')[method](...args)
    tx.oncomplete=()=>resolve(r.result)
    tx.onabort=()=>reject(tx.error)
  })
}
async function unpack(blob){
  const bad=()=>{throw Error('Invalid or incomplete .listen file.')}
  const prefix=new DataView(await blob.slice(0,8).arrayBuffer())
  if(prefix.byteLength!==8||prefix.getUint32(0)!==0x4c535431)bad()
  const end=8+prefix.getUint32(4)
  if(end>16777224||end>blob.size)bad()
  const b=JSON.parse(await blob.slice(8,end).text())
  if(!/^[a-z0-9-]{1,80}$/.test(b.id)||typeof b.id!=='string'||typeof b.title!=='string'||!b.title.trim()||
     !Number.isFinite(b.duration)||b.duration<=0||!Array.isArray(b.captions)||!Array.isArray(b.sizes)||
     b.sizes.length!==b.captions.length+1||!Array.isArray(b.cues)||b.cues[0]?.at!==0)bad()
  let offset=end
  b.parts=b.sizes.map((n,i)=>{
    if(!Number.isSafeInteger(n)||n<=0||offset+n>blob.size)bad()
    const part=blob.slice(offset,offset+n,i?'image/png':'audio/mp4')
    offset+=n
    return part
  })
  if(offset!==blob.size||await b.parts[0].slice(4,8).text()!=='ftyp')bad()
  b.cues.forEach(({at,text,figure},i)=>{
    if(!Number.isFinite(at)||at>=b.duration||(i&&at<=b.cues[i-1].at)||typeof text!=='string'||!text.trim()||
      (figure!=null&&(!Number.isInteger(figure)||figure<0||figure>=b.captions.length)))bad()
  })
  return b
}
function save(){
  if(book&&audio.readyState) localStorage.setItem('at-'+book.id,String(audio.ended?0:audio.currentTime))
}
function sync(){
  if(!book)return
  const cues=book.cues
  let lo=0,hi=cues.length
  while(lo+1<hi){const m=(lo+hi)>>1;if(cues[m].at<=audio.currentTime)lo=m;else hi=m}
  if(current===lo)return
  const c=cues[lo]
  $('#text').textContent=c.text
  $('#chapter').textContent=c.chapter||'LISTENING SAMPLE'
  $('#position').textContent=(c.page?'PDF '+c.page+' · ':'')+(lo+1)+' / '+cues.length
  $('#jump').value=c.chapter||''
  if(current<0||cues[current].figure!==c.figure){
    if(image)URL.revokeObjectURL(image)
    $('figure').hidden=c.figure==null
    if(c.figure!=null){
      image=URL.createObjectURL(book.parts[1+c.figure])
      $('figure img').src=image
      $('dialog img').src=image
      $('figcaption').textContent=book.captions[c.figure]+' · Tap to enlarge'
    }
  }
  current=lo
}
async function show(id){
  const next=await unpack(await store('get',id))
  save();audio.pause()
  if(audio.src)URL.revokeObjectURL(audio.src)
  book=next;current=-1
  localStorage.setItem('last',id)
  shelf.value=id
  $('article').hidden=false
  $('h1').textContent=book.title
  $('#jump').replaceChildren()
  for(const name of new Set(book.cues.map(c=>c.chapter).filter(Boolean)))$('#jump').add(new Option(name,name))
  $('#jump').hidden=!$('#jump').length
  const resume=Number(localStorage.getItem('at-'+id))
  audio.onloadedmetadata=()=>{
    audio.playbackRate=Number($('#speed').value)
    if(resume>0&&resume<audio.duration)audio.currentTime=resume
    sync()
  }
  audio.src=URL.createObjectURL(book.parts[0])
  sync()
  if('mediaSession' in navigator && window.MediaMetadata)
    navigator.mediaSession.metadata=new MediaMetadata({title:book.title,artist:'Folio'})
}
async function refresh(id){
  const keys=await store('getAllKeys')
  shelf.replaceChildren()
  for(const k of keys)shelf.add(new Option(k.replaceAll('-',' '),k))
  if(keys.length)await show(keys.includes(id)?id:keys[0])
  else{shelf.add(new Option('My library',''));$('article').hidden=true}
}
$('#file').onchange=async e=>{
  const f=e.target.files[0]
  if(!f)return
  e.target.value=''
  try{
    tell('Checking book…')
    const blob=f.slice(0,f.size,'application/octet-stream')
    const b=await unpack(blob)
    if((await store('getKey',b.id))&& !confirm('Replace the saved copy of this book?'))return tell('Import cancelled.')
    await store('put',blob,b.id)
    await refresh(b.id)
    tell('Saved on this device. Keep the original package as a backup.')
    navigator.storage?.persist?.().catch(()=>{})
  }catch(err){tell('Import failed. '+err.message)}
}
$('#remove').onclick=async()=>{
  if(!confirm('Remove this local book and its listening position?'))return
  const id=book.id
  await store('delete',id)
  audio.pause();book=null
  URL.revokeObjectURL(audio.src);audio.removeAttribute('src');audio.load()
  if(image)URL.revokeObjectURL(image)
  localStorage.removeItem('at-'+id)
  await refresh();tell('Removed from this device.')
}
shelf.onchange=()=>show(shelf.value).catch(e=>tell(e.message))
audio.ontimeupdate=()=>{sync();if(Date.now()-lastSave>3000){save();lastSave=Date.now()}}
audio.onpause=audio.onended=audio.onseeked=save
audio.onerror=()=>tell('Audio unavailable. Check the original package.')
window.addEventListener('pagehide',save)
document.addEventListener('visibilitychange',save)
$('#prev').onclick=()=>audio.currentTime=book.cues[Math.max(0,current-1)].at
$('#forward').onclick=()=>audio.currentTime=book.cues[Math.min(book.cues.length-1,current+1)].at
$('#jump').onchange=e=>audio.currentTime=book.cues.find(c=>c.chapter===e.target.value).at
$('#back').onclick=()=>audio.currentTime=Math.max(0,audio.currentTime-15)
$('#next').onclick=()=>audio.currentTime=Math.min(audio.duration,audio.currentTime+15)
$('#speed').onchange=e=>audio.playbackRate=Number(e.target.value)
$('#zoom').onclick=()=>$('dialog').showModal()
$('#close').onclick=()=>$('dialog').close()
if('serviceWorker' in navigator){
  navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready)
    .then(()=>$('#offline').textContent='Player cached').catch(()=>$('#offline').textContent='Offline cache failed')
}else $('#offline').textContent='Offline cache unavailable'
refresh(localStorage.getItem('last')).catch(e=>tell('Library unavailable. '+e.message))
