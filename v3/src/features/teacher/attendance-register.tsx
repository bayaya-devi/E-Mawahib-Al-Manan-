"use client";
import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import "./attendance.css";

type Session = { id: string; start: string; end: string; start_time:string;end_time:string;present: string[] };
type Class = { id: string; name: string; students: { id: string; name: string }[]; sessions: Session[] };
type Register = { now: string; day:string;local_now:string;classes: Class[] };
const months=["يناير","فبراير","مارس","أبريل","ماي","يونيو","يوليوز","غشت","شتنبر","أكتوبر","نونبر","دجنبر"];
export function AttendanceRegister() {
  const [data,setData]=useState<Register|null>(null);
  const [classId,setClassId]=useState("");
  const [start,setStart]=useState(""); const [end,setEnd]=useState("");
  const [present,setPresent]=useState<string[]>([]); const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState(""); const [locked,setLocked]=useState(false);
  const [closed,setClosed]=useState(false);
  const [endInstant,setEndInstant]=useState(0);
  const submitting=useRef(false);
  const serverClock=useRef({now:0,localNow:0});
  const current=data?.classes.find(c=>c.id===classId);
  function choose(c:Class,now:string) {
    setClassId(c.id); const session=c.sessions.find(s=>new Date(s.end)>new Date(now));
    setStart(session?.start_time??""); setEnd(session?.end_time??"");setEndInstant(session?Date.parse(session.end):0);
    setPresent(session?.present??[]); setLocked(Boolean(session)); setClosed(false);setMessage("");
  }
  useEffect(()=>{let active=true; void Promise.resolve(createClient().rpc("get_attendance_register")).then(r=>{
    if(!active)return; if(r.error){setMessage("تعذر تحميل الحضور");return;}
    const value=r.data as unknown as Register;
    setData(value);if(value.classes[0])choose(value.classes[0],value.now);
  }).catch(()=>{if(active)setMessage("تعذر تحميل الحضور");});return()=>{active=false;};},[]);
  const serverTimestamp=data?.now;
  const localTimestamp=data?.local_now;
  useEffect(()=>{
    if(!serverTimestamp||!localTimestamp)return;
    const epoch=new Date(serverTimestamp).getTime();const received=performance.now();
    const localEpoch=Date.parse(localTimestamp+"Z");
    serverClock.current={now:epoch,localNow:localEpoch};
    const timer=setInterval(()=>{const elapsed=performance.now()-received;serverClock.current={now:epoch+elapsed,localNow:localEpoch+elapsed};},1000);
    return()=>clearInterval(timer);
  },[serverTimestamp,localTimestamp]);
  useEffect(()=>{
    if(!locked||!endInstant)return;
    const tick=()=>setClosed(serverClock.current.now>=endInstant);
    tick();const timer=setInterval(tick,1000);return()=>clearInterval(timer);
  },[locked,endInstant]);
  async function handleSave(){
    if(submitting.current||!current)return;submitting.current=true;setBusy(true);setMessage("");
    try{
      if(data&&new Date(serverClock.current.localNow).toISOString().slice(0,10)!==data.day){setMessage("تغير اليوم. أعد فتح الصفحة.");return;}
      const result=await createClient().rpc("save_class_attendance",{target_class:current.id,start_time:start,end_time:end,
        rows:current.students.map(s=>({student_id:s.id,present:present.includes(s.id)}))});
      if(result.error){setMessage(result.error.message.includes("ambiguous")?"تعذر تحديد الحصة":result.error.message.includes("closed")||result.error.message.includes("locked")?"انتهت الحصة":"تعذر الحفظ. تحقق من الحصة وحاول مجددا.");return;}
      if(data)setEndInstant(serverClock.current.now+Date.parse(`${data.day}T${end}:00Z`)-serverClock.current.localNow);
      setLocked(true);setMessage("تم الحفظ بنجاح");
      const refreshed=await Promise.resolve(createClient().rpc("get_attendance_register")).catch(()=>({data:null,error:true}));
      if(!refreshed.error){const value=refreshed.data as unknown as Register;setData(value);
        const session=value.classes.find(c=>c.id===current.id)?.sessions.find(s=>s.id===result.data);
        if(session)setEndInstant(Date.parse(session.end));}
    }catch{setMessage("تعذر الاتصال. حاول مجددا.");}finally{submitting.current=false;setBusy(false);}
  }
  return <section className="attendance-register" dir="rtl"><h1>الحضور والغياب</h1>
    <div className="attendance-heading">{data?<span>{Number(data.day.slice(8))} {months[Number(data.day.slice(5,7))-1]} {data.day.slice(0,4)}</span>:null}
    {data&&data.classes.length>1?<select aria-label="القسم" value={classId} disabled={busy} onChange={e=>{const c=data.classes.find(c=>c.id===e.target.value);if(c)choose(c,data.now);}}>{data.classes.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select>:<span>{current?.name}</span>}</div>
    <div className="attendance-times"><label>بداية الحصة<input type="time" required value={start} disabled={locked||busy} onChange={e=>setStart(e.target.value)}/></label><label>نهاية الحصة<input type="time" required value={end} disabled={locked||busy} onChange={e=>setEnd(e.target.value)}/></label></div>
    <div className="attendance-roster">{current?.students.map(s=><div key={s.id}><span>{s.name}</span><button type="button" aria-pressed={present.includes(s.id)} disabled={busy||closed} onClick={()=>setPresent(p=>p.includes(s.id)?p.filter(id=>id!==s.id):[...p,s.id])}>{present.includes(s.id)?<Check size={16}/>:null}حاضر</button></div>)}</div>
    <Button loading={busy} disabled={!current||!start||!end||end<=start||closed||busy} onClick={handleSave}>حفظ الحضور والغياب</Button>
    {closed?<p role="status">انتهت الحصة</p>:message?<p role="status">{message}</p>:null}
  </section>;
}
