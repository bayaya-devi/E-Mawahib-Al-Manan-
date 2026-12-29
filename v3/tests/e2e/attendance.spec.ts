import { test,expect } from "@playwright/test";
test("teacher register stays compact and preserves validated attendance",async({page},info)=>{
  const now=new Date("2026-12-29T12:00:00Z");let saved=false;
  const start=new Date("2026-12-29T00:00:00Z");
  const end=new Date("2026-12-29T23:59:00Z");
  await page.route("**/rest/v1/rpc/get_attendance_register",r=>r.fulfill({json:{now:now.toISOString(),day:"2026-12-29",local_now:"2026-12-29T12:00:00",classes:[{
    id:"20000000-0000-4000-8000-000000000001",name:"1A",students:[{id:"a",name:"عبد الرحمن"},{id:"b",name:"سعد"}],
    sessions:saved?[{id:"session-a",start:start.toISOString(),end:end.toISOString(),start_time:"00:00",end_time:"23:59",present:["a"]}]:[]}]}}));
  await page.route("**/rest/v1/rpc/save_class_attendance",async r=>{
    expect(r.request().postDataJSON().rows).toEqual([{student_id:"a",present:true},{student_id:"b",present:false}]);
    saved=true;await r.fulfill({json:"session-a"});
  });
  await page.goto("/teacher/attendance");
  await expect(page.getByText("عبد الرحمن",{exact:true})).toBeVisible();
  await page.screenshot({path:info.outputPath("teacher-before.png"),fullPage:true});
  await expect(page.getByRole("button",{name:"حفظ الحضور والغياب"})).toBeDisabled();
  await page.getByLabel("بداية الحصة").fill("00:00");await page.getByLabel("نهاية الحصة").fill("23:59");
  await page.getByRole("button",{name:"حاضر",exact:true}).first().click();
  await expect(page.getByRole("button",{name:"حاضر",exact:true}).first()).toHaveAttribute("aria-pressed","true");
  await page.screenshot({path:info.outputPath("teacher-selected.png"),fullPage:true});
  await page.getByRole("button",{name:"حفظ الحضور والغياب"}).click();
  await expect(page.getByText("تم الحفظ بنجاح")).toBeVisible();
  await expect(page.getByLabel("بداية الحصة")).toBeDisabled();
  await page.screenshot({path:info.outputPath("teacher-saved.png"),fullPage:true});
  await page.reload();await expect(page.getByLabel("بداية الحصة")).toBeDisabled();
  await expect(page.getByRole("button",{name:"حاضر",exact:true}).first()).toHaveAttribute("aria-pressed","true");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test("student absence history is read-only, paginated and compact",async({page},info)=>{
  await page.route("**/rest/v1/rpc/get_student_absences",async route=>{
    const request=route.request().postDataJSON();
    expect(request.target_student).toBeUndefined();
    const pageNumber=request.page_number;
    await route.fulfill({json:{total:12,rows:Array.from({length:pageNumber===1?10:2},(_,i)=>({
      id:`absence-${pageNumber}-${i}`,start:"2026-12-15T17:00:00Z",end:"2026-12-15T19:00:00Z",day:"2026-12-15",start_time:"18:00",end_time:"20:00"
    }))}});
  });
  await page.goto("/student/absences");
  await expect(page.getByRole("heading",{name:"غياباتي"})).toBeVisible();
  await expect(page.getByRole("cell",{name:"غياب",exact:true})).toHaveCount(10);
  await expect(page.getByText("1/2",{exact:true})).toBeVisible();
  await page.screenshot({path:info.outputPath("student-absences.png"),fullPage:true});
  await page.getByRole("button",{name:"التالي"}).click();
  await expect(page.getByRole("cell",{name:"غياب",exact:true})).toHaveCount(2);
  await expect(page.getByRole("button",{name:"التالي"})).toBeDisabled();
  await expect(page.locator("main input,main textarea")).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
