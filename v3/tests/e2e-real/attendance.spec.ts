import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { test,expect,type Browser,type Page,type TestInfo } from "@playwright/test";

const url=process.env.NEXT_PUBLIC_SUPABASE_URL!;
if(!url||!["localhost","127.0.0.1"].includes(new URL(url).hostname))throw Error("Attendance writes require isolated local Supabase.");
const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const service=createClient(url,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});
const password=`${randomBytes(24).toString("base64url")}!Aa1`;
const emails={direction:"attendance-direction@accounts.test.invalid",teacher:"attendance-teacher@accounts.test.invalid",student:"attendance-student@accounts.test.invalid"};
const ids:Record<string,string>={};
let school="";let classroom="";
test.beforeAll(async()=>{
  for(const role of ["direction","teacher","student"] as const){
    const result=await service.auth.admin.createUser({email:emails[role],password,email_confirm:true});
    expect(result.error).toBeNull();ids[role]=result.data.user!.id;
  }
  const bootstrap=await service.rpc("bootstrap_direction_data",{target_user_id:ids.direction,target_login_alias:"t_attendance.admin",target_first_name:"Attendance",target_last_name:"Admin",target_school_name:"Attendance Test",target_school_code:"ATTENDANCE-TEST",target_locale:"ar"});
  expect(bootstrap.error).toBeNull();school=bootstrap.data as string;
  for(const role of ["teacher","student"] as const){
    const provision=await service.rpc("provision_account_data",{target_user_id:ids[role],target_login_alias:`${role==="teacher"?"t":"s"}_attendance.${role}`,target_first_name:"Attendance",target_last_name:role,target_roles:[role],target_school_id:school,actor_user_id:ids.direction,target_locale:"ar"});
    expect(provision.error).toBeNull();
    const activated=await service.rpc("set_account_status",{target_user_id:ids[role],target_status:"active",target_suspension_reason:null,actor_user_id:ids.direction,target_school_id:school});
    expect(activated.error).toBeNull();
  }
  const c=await service.from("classes").insert({school_id:school,name:"Attendance class",capacity:20,status:"active"}).select("id").single();
  expect(c.error).toBeNull();classroom=c.data!.id;
  expect((await service.from("class_enrollments").insert({class_id:classroom,student_id:ids.student,status:"active",created_by:ids.direction})).error).toBeNull();
  expect((await service.from("class_teacher_assignments").insert({class_id:classroom,teacher_id:ids.teacher,status:"active",created_by:ids.direction})).error).toBeNull();
  const second=await service.auth.admin.createUser({email:"attendance-second@accounts.test.invalid",password,email_confirm:true});
  expect(second.error).toBeNull();ids.second=second.data.user!.id;
  expect((await service.rpc("provision_account_data",{target_user_id:ids.second,target_login_alias:"s_attendance.second",target_first_name:"Attendance",target_last_name:"Second",target_roles:["student"],target_school_id:school,actor_user_id:ids.direction,target_locale:"ar"})).error).toBeNull();
  expect((await service.rpc("set_account_status",{target_user_id:ids.second,target_status:"active",target_suspension_reason:null,actor_user_id:ids.direction,target_school_id:school})).error).toBeNull();
  expect((await service.from("class_enrollments").insert({class_id:classroom,student_id:ids.second,status:"active",created_by:ids.direction})).error).toBeNull();
});

async function login(page:Page,role:"direction"|"teacher"|"student"){
  await page.goto("/login");
  await page.getByRole("button",{name:role==="student"?"تلميذ":"أستاذ",exact:true}).click();
  await page.getByLabel("الاسم",{exact:true}).fill("Attendance");
  await page.getByLabel(role==="student"?"الاسم العائلي":"القسم",{exact:true}).fill(role==="direction"?"Admin":role);
  await page.getByLabel("كلمة المرور",{exact:true}).fill(password);
  await page.getByRole("button",{name:"دخول",exact:true}).click();
  await expect(page).toHaveURL(role==="direction"?/\/admin\/students$/:new RegExp(`/${role}$`));
}

async function compareNavigation(browser:Browser,info:TestInfo){
  test.skip(!process.env.ATTENDANCE_BASELINE_URL,"Baseline server is enabled by the isolated CI workflow.");
  test.setTimeout(480000);
  const results:Record<string,unknown>[]=[];
  for(const version of ["before","after"] as const)for(const mobile of [false,true])for(const role of ["direction","teacher","student"] as const){
    const context=await browser.newContext({baseURL:version==="before"?process.env.ATTENDANCE_BASELINE_URL!:"http://127.0.0.1:3001",viewport:{width:mobile?360:1440,height:900},isMobile:mobile,hasTouch:mobile,serviceWorkers:"block"});
    try{
      const page=await context.newPage();page.setDefaultTimeout(20000);const cdp=await context.newCDPSession(page);
      if(mobile){await cdp.send("Network.enable");await cdp.send("Network.emulateNetworkConditions",{offline:false,latency:80,downloadThroughput:4*1024*1024/8,uploadThroughput:1024*1024/8,connectionType:"cellular4g"});await cdp.send("Emulation.setCPUThrottlingRate",{rate:4});}
      await login(page,role);
      await cdp.send("Network.setCacheDisabled",{cacheDisabled:true});
      const homeReady=role==="student"?".student-home":"main h1";
      const coldStart=performance.now();await page.reload();await page.locator(homeReady).first().waitFor();await page.waitForLoadState("networkidle");
      const coldMs=Math.round(performance.now()-coldStart);
      await cdp.send("Network.setCacheDisabled",{cacheDisabled:false});
      const home=role==="direction"?"/admin/students":`/${role}`;
      const target=role==="direction"?"/admin/classes":role==="teacher"?"/teacher/students":"/student/follow-up";
      const destinationTitle=role==="direction"?"Classes":role==="teacher"?"الطلاب":"متابعة الحفظ";
      const samples:number[]=[];
      for(let iteration=0;iteration<3;iteration++){
        const link=page.locator(`a[href="${target}"]`).filter({visible:true}).first();await expect(link).toBeVisible();
        const started=performance.now();await link.click();await page.waitForURL(`**${target}`);await page.getByRole("heading",{name:destinationTitle,exact:true}).waitFor();
        samples.push(Math.round(performance.now()-started));
        await page.goto(home);await page.locator(homeReady).first().waitFor();
      }
      results.push({version,role,device:mobile?"360px-4G-CPU4x":"1440px-desktop",coldReloadIncludingNetworkIdleMs:coldMs,navigationSamplesMs:samples,medianNavigationMs:[...samples].sort((a,b)=>a-b)[1]});
    }finally{await context.close();}
  }
  await info.attach("comparable-role-performance.json",{body:JSON.stringify({baselineSha:"02dc6527a438f1bf7f4c4a398e1b82643c0853f7",candidateSha:process.env.GITHUB_SHA,kind:"isolated laboratory; fictional data; not field Web Vitals",results},null,2),contentType:"application/json"});
}

test("real teacher register synchronizes student and administration without notifications",async({browser},info)=>{
  test.setTimeout(240000);
  const teacherContext=await browser.newContext();const studentContext=await browser.newContext();const directionContext=await browser.newContext();
  try{
    const teacher=await teacherContext.newPage();const student=await studentContext.newPage();const direction=await directionContext.newPage();
    await login(teacher,"teacher");await teacher.goto("/teacher/attendance");
    await expect(teacher.getByText("Attendance student",{exact:true})).toBeVisible();
    await captureVariants(teacher,info,"teacher-before");
    const teacherClient=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
    expect((await teacherClient.auth.signInWithPassword({email:emails.teacher,password})).error).toBeNull();
    const register=await teacherClient.rpc("get_attendance_register");expect(register.error).toBeNull();
    const ends=new Date(Date.parse(register.data.local_now+"Z")+120000);
    const endTime=`${String(ends.getUTCHours()).padStart(2,"0")}:${String(ends.getUTCMinutes()).padStart(2,"0")}`;
    await teacher.getByLabel("بداية الحصة").fill("00:00");await teacher.getByLabel("نهاية الحصة").fill(endTime);
    expect((await service.from("attendance_records").select("id").eq("student_id",ids.student)).data).toHaveLength(0);
    await teacher.getByRole("button",{name:"حفظ الحضور والغياب"}).click();await expect(teacher.getByText("تم الحفظ بنجاح")).toBeVisible();
    const persisted=await service.from("course_sessions").select("attendance_starts_at,attendance_ends_at").eq("class_id",classroom).single();
    expect(persisted.error).toBeNull();
    const attendanceRows=await service.from("attendance_records").select("id").eq("student_id",ids.student);
    expect(attendanceRows.error).toBeNull();expect(attendanceRows.data).toHaveLength(1);
    const notifications=await service.from("notification_events").select("id").in("entity_id",attendanceRows.data!.map(row=>row.id));
    expect(notifications.error).toBeNull();expect(notifications.data).toHaveLength(0);
    const savedRegister=await teacherClient.rpc("get_attendance_register");expect(savedRegister.error).toBeNull();
    const savedSession=savedRegister.data.classes.find((c:{id:string})=>c.id===classroom).sessions[0];
    expect(savedSession.start_time).toBe("00:00");expect(savedSession.end_time).toBe(endTime);
    const repeated=await Promise.all([0,1].map(()=>teacherClient.rpc("save_class_attendance",{target_class:classroom,start_time:"00:00",end_time:endTime,rows:[ids.student,ids.second].map(student_id=>({student_id,present:false}))})));
    for(const result of repeated){expect(result.error).toBeNull();expect(result.data).toBe(savedSession.id);}
    expect((await service.from("course_sessions").select("id").eq("class_id",classroom)).data).toHaveLength(1);
    expect((await service.from("attendance_records").select("id").eq("session_id",savedSession.id)).data).toHaveLength(2);
    await captureVariants(teacher,info,"teacher-real-saved");
    await login(student,"student");await student.goto("/student/absences");
    await expect(student.getByRole("cell",{name:"غياب",exact:true})).toBeVisible();
    await captureVariants(student,info,"student-real-absence");
    await login(direction,"direction");
    await direction.getByRole("listitem").filter({hasText:"Attendance student"}).getByRole("button",{name:"فتح الملف"}).click();
    await captureVariants(direction,info,"admin-real-student");
    await direction.getByRole("button",{name:"Voir les absences"}).click();await expect(direction.getByRole("cell",{name:"Absent",exact:true})).toBeVisible();
    await expect(direction.locator(".absence-dialog")).toHaveCSS("z-index","110");
    await expect(direction.locator(".absence-dialog")).toHaveCSS("direction","ltr");
    await expect(direction.locator(".absence-dialog")).toHaveCSS("background-color",/^rgb\(/);
    await captureVariants(direction,info,"admin-real-absence");
    await direction.getByRole("button",{name:"Fermer"}).click();await expect(direction.getByRole("button",{name:"Voir les absences"})).toBeVisible();
    await teacher.bringToFront();await teacher.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve())));
    const toggleMs=await teacher.getByRole("button",{name:"حاضر",exact:true}).first().evaluate(async element=>{
      const started=performance.now();(element as HTMLButtonElement).click();
      await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));return performance.now()-started;
    });
    await expect(teacher.getByRole("button",{name:"حاضر",exact:true}).first()).toHaveAttribute("aria-pressed","true");
    await teacher.getByRole("button",{name:"حاضر",exact:true}).nth(1).click();
    await info.attach("attendance-interaction.json",{body:JSON.stringify({toggleToNextFrameMs:toggleMs}),contentType:"application/json"});
    await captureVariants(teacher,info,"teacher-selected");
    await teacher.getByRole("button",{name:"حفظ الحضور والغياب"}).click();
    await expect(teacher.getByText("تم الحفظ بنجاح")).toBeVisible();
    await student.reload();await expect(student.getByText("لا توجد غيابات")).toBeVisible();
    const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
    expect((await client.auth.signInWithPassword({email:emails.direction,password})).error).toBeNull();
    expect((await client.rpc("save_class_attendance",{target_class:classroom,start_time:"00:00",end_time:"23:59",rows:[]})).error).not.toBeNull();
    await expect(teacher.getByText("انتهت الحصة",{exact:true})).toBeVisible({timeout:140000});
    await expect(teacher.getByRole("button",{name:"حفظ الحضور والغياب"})).toBeDisabled();
    await captureVariants(teacher,info,"teacher-locked");
    expect((await teacherClient.rpc("save_class_attendance",{target_class:classroom,start_time:"00:00",end_time:endTime,rows:[{student_id:ids.student,present:false}]})).error).not.toBeNull();
  }finally{await teacherContext.close();await studentContext.close();await directionContext.close();}
});

test("compares existing role navigation against the released build",async({browser},info)=>{
  await compareNavigation(browser,info);
});

async function captureVariants(page:Page,info:TestInfo,name:string){
  for(const width of [320,1920]) for(const colorScheme of ["light","dark"] as const){
    await page.setViewportSize({width,height:900});await page.emulateMedia({colorScheme});
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),{message:"Responsive layout must settle without horizontal overflow"}).toBe(true);
    await page.screenshot({path:info.outputPath(`${name}-${width}-${colorScheme}.png`),fullPage:true,animations:"disabled"});
  }
}
