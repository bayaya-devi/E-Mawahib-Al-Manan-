"use client";
import { useEffect,useState } from "react";
import { Button,Dialog } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import "./attendance.css";
type Absence={id:string;start:string;end:string};
export function AbsenceHistory({studentId,french=false}:{studentId?:string;french?:boolean}){
  const [page,setPage]=useState(1);const [rows,setRows]=useState<Absence[]>([]);
  const [busy,setBusy]=useState(true);const [error,setError]=useState(false);
  const [total,setTotal]=useState(0);
  function changePage(next:number){setBusy(true);setError(false);setPage(next);}
  useEffect(()=>{let active=true;
    async function load(){try{const client=createClient();
      const result=await client.rpc("get_student_absences",{...(studentId?{target_student:studentId}:{}),page_number:page});
      if(result.error)throw Error();if(active){const value=result.data as unknown as {rows:Absence[];total:number};setRows(value.rows);setTotal(value.total);}
    }catch{if(active)setError(true);}finally{if(active)setBusy(false);}}
    void load();return()=>{active=false;};},[studentId,page]);
  const date=(value:string)=>new Intl.DateTimeFormat("fr-MA",{timeZone:"Africa/Casablanca",day:"2-digit",month:"2-digit",year:"numeric"}).format(new Date(value));
  const time=(value:string)=>new Intl.DateTimeFormat("en-GB",{timeZone:"Africa/Casablanca",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(value));
  return <div dir={french?"ltr":"rtl"} aria-busy={busy}>
    {error?<p role="alert">{french?"Chargement impossible.":"تعذر تحميل الغيابات"}</p>:busy?<p role="status">{french?"Chargement…":"جار التحميل"}</p>:!rows.length?<p>{french?"Aucune absence":"لا توجد غيابات"}</p>:<>
    <table className="absence-table"><thead><tr>{!french?<th>الحالة</th>:null}<th>{french?"Date":"التاريخ"}</th><th>{french?"Séance":"التوقيت"}</th>{french?<th>Statut</th>:<th>السبب</th>}</tr></thead><tbody>{rows.map(r=><tr key={r.id}>{!french?<td className="absence-status">غياب</td>:null}<td dir="ltr">{date(r.start)}</td><td dir="ltr">{time(r.start)}–{time(r.end)}</td>{french?<td className="absence-status">Absent</td>:<td className="absence-reason">—</td>}</tr>)}</tbody></table>
    {total>10?<div className="absence-pagination"><Button disabled={busy||page===1} onClick={()=>changePage(page-1)}>{french?"Précédent":"السابق"}</Button><span dir="ltr">{page}/{Math.ceil(total/10)}</span><Button disabled={busy||page*10>=total} onClick={()=>changePage(page+1)}>{french?"Suivant":"التالي"}</Button></div>:null}</>}
  </div>;
}
export function AdminAbsenceDialog({studentId,name,className}:{studentId:string;name:string;className?:string|null}){
  return <Dialog title="Absences" closeLabel="Fermer" description={`${name}${className?` — ${className}`:""}`} trigger={<Button variant="quiet">Voir les absences</Button>}><AbsenceHistory studentId={studentId} french/></Dialog>;
}
