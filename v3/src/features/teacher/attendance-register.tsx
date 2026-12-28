"use client";
import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import "./attendance.css";

type Session = { id: string; start: string; end: string; present: string[] };
type Class = { id: string; name: string; students: { id: string; name: string }[]; sessions: Session[] };
type Register = { now: string; classes: Class[] };
const clock = (date: string) => new Intl.DateTimeFormat("en-GB", {timeZone:"Africa/Casablanca",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(date));
export function AttendanceRegister() {
  const [data,setData]=useState<Register|null>(null);
  const [classId,setClassId]=useState("");
  const [start,setStart]=useState(""); const [end,setEnd]=useState("");
  const [present,setPresent]=useState<string[]>([]); const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState(""); const [locked,setLocked]=useState(false);
  const [closed,setClosed]=useState(false);
  const submitting=useRef(false);
  const serverClock=useRef({now:0});
  const current=data?.classes.find(c=>c.id===classId);
  function choose(c:Class,now:string) {
    setClassId(c.id); const session=c.sessions.find(s=>new Date(s.end)>new Date(now));
    setStart(session?clock(session.start):""); setEnd(session?clock(session.end):"");
    setPresent(session?.present??[]); setLocked(Boolean(session)); setClosed(false);setMessage("");
  }
  useEffect(()=>{let active=true; void Promise.resolve(createClient().rpc("get_attendance_register")).then(r=>{
    if(!active)return; if(r.error){setMessage("تعذر تحميل الحضور");return;}
    const value=r.data as unknown as Register;
    setData(value);if(value.classes[0])choose(value.classes[0],value.now);
  }).catch(()=>{if(active)setMessage("تعذر تحميل الحضور");});return()=>{active=false;};},[]);
  const serverTimestamp=data?.now;
  useEffect(()=>{
    if(!serverTimestamp)return;
    const epoch=new Date(serverTimestamp).getTime();const received=performance.now();
    serverClock.current.now=epoch;
    const timer=setInterval(()=>{serverClock.current.now=epoch+performance.now()-received;},1000);
    return()=>clearInterval(timer);
  },[serverTimestamp]);
  useEffect(()=>{
    if(!locked||!end)return;
    const day=new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Casablanca",year:"numeric",month:"2-digit",day:"2-digit"});
    const tick=()=>{
      const now=new Date(serverClock.current.now);
      setClosed(clock(now.toISOString())>=end||Boolean(serverTimestamp&&day.format(now)!==day.format(new Date(serverTimestamp))));
    };
    tick();const timer=setInterval(tick,1000);return()=>clearInterval(timer);
  },[locked,end,serverTimestamp]);
  async function handleSave(){
    if(submitting.current||!current)return;submitting.current=true;setBusy(true);setMessage("");
    try{
      const dateFormat=new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Casablanca",year:"numeric",month:"2-digit",day:"2-digit"});
      const estimatedNow=new Date(serverClock.current.now);
      if(data&&dateFormat.format(estimatedNow)!==dateFormat.format(new Date(data.now))){setMessage("تغير اليوم. أعد فتح الصفحة.");return;}
      const result=await createClient().rpc("save_class_attendance",{target_class:current.id,start_time:start,end_time:end,
        rows:current.students.map(s=>({student_id:s.id,present:present.includes(s.id)}))});
      if(result.error){setMessage(result.error.message.includes("ambiguous")?"تعذر تحديد الحصة":result.error.message.includes("closed")||result.error.message.includes("locked")?"انتهت الحصة":"تعذر الحفظ. تحقق من الحصة وحاول مجددا.");return;}
      setLocked(true);setMessage("تم الحفظ بنجاح");
      const refreshed=await Promise.resolve(createClient().rpc("get_attendance_register")).catch(()=>({data:null,error:true}));
      if(!refreshed.error){const value=refreshed.data as unknown as Register;setData(value);}
    }catch{setMessage("تعذر الاتصال. حاول مجددا.");}finally{submitting.current=false;setBusy(false);}
  }
  return <section className="attendance-register" dir="rtl"><h1>الحضور والغياب</h1>
    <div className="attendance-heading">{data?<span>{new Intl.DateTimeFormat("ar-MA",{timeZone:"Africa/Casablanca",day:"numeric",month:"long",year:"numeric"}).format(new Date(data.now))}</span>:null}
    {data&&data.classes.length>1?<select aria-label="القسم" value={classId} disabled={busy} onChange={e=>{const c=data.classes.find(c=>c.id===e.target.value);if(c)choose(c,data.now);}}>{data.classes.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select>:<span>{current?.name}</span>}</div>
    <div className="attendance-times"><label>بداية الحصة<input type="time" required value={start} disabled={locked||busy} onChange={e=>setStart(e.target.value)}/></label><label>نهاية الحصة<input type="time" required value={end} disabled={locked||busy} onChange={e=>setEnd(e.target.value)}/></label></div>
    <div className="attendance-roster">{current?.students.map(s=><div key={s.id}><span>{s.name}</span><button type="button" aria-pressed={present.includes(s.id)} disabled={busy||closed} onClick={()=>setPresent(p=>p.includes(s.id)?p.filter(id=>id!==s.id):[...p,s.id])}>{present.includes(s.id)?<Check size={16}/>:null}حاضر</button></div>)}</div>
    <Button loading={busy} disabled={!current||!start||!end||end<=start||closed||busy} onClick={handleSave}>حفظ الحضور والغياب</Button>
    {closed?<p role="status">انتهت الحصة</p>:message?<p role="status">{message}</p>:null}
  </section>;
}
