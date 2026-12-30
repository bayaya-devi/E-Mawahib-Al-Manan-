import {test,expect} from "@playwright/test";
test("attendance fits a 320px screen with long names",async({page})=>{
  await page.setViewportSize({width:1280,height:900});
  await page.route("**/rest/v1/rpc/get_attendance_register",r=>r.fulfill({json:{now:"2026-12-29T10:00:00Z",day:"2026-12-29",local_now:"2026-12-29T10:00:00",classes:[{id:"c",name:"Attendance class",students:[{id:"s",name:"Attendance student"}],sessions:[]}]}}));
  await page.goto("/teacher/attendance");await expect(page.getByText("Attendance student",{exact:true})).toBeVisible();
  await page.locator(".teacher-shell-identity strong").evaluate(e=>{e.textContent="أستاذ(ة) Attendance teacher";});
  await page.setViewportSize({width:320,height:900});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth),{message:"Responsive layout must settle after the viewport transition"}).toBeLessThanOrEqual(320);
  const layout=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,overflow:[...document.querySelectorAll("body *")].map(e=>({tag:e.tagName,class:e.className,left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right})).filter(e=>e.right>innerWidth+1||e.left< -1)}));
  expect(layout.scroll,JSON.stringify(layout)).toBeLessThanOrEqual(layout.width);
});
