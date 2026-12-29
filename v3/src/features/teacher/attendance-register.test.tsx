// @vitest-environment jsdom
import { cleanup,fireEvent,render,screen,waitFor } from "@testing-library/react";
import { afterEach,describe,expect,it,vi } from "vitest";
import { AttendanceRegister } from "./attendance-register";
const rpc=vi.fn();
vi.mock("@/lib/supabase/client",()=>({createClient:()=>({rpc})}));
afterEach(()=>{cleanup();rpc.mockReset();});
const data={now:"2026-12-16T12:00:00Z",day:"2026-12-16",local_now:"2026-12-16T12:00:00",classes:[{id:"class-a",name:"1A",students:[{id:"a",name:"عبد الرحمن"},{id:"b",name:"سعد"}],sessions:[]}]};
describe("compact attendance register",()=>{
  it("uses authoritative local dates and hours even when client timezone data differs",async()=>{
    rpc.mockResolvedValue({error:null,data:{...data,now:"2026-12-16T23:30:00Z",day:"2026-12-17",local_now:"2026-12-17T00:30:00",classes:[{...data.classes[0],sessions:[{id:"saved",start:"2026-12-16T23:00:00Z",end:"2026-12-17T01:00:00Z",start_time:"00:00",end_time:"02:00",present:["a"]}]}]}});
    render(<AttendanceRegister/>);await screen.findByText("17 دجنبر 2026");
    expect(screen.getByLabelText("بداية الحصة")).toHaveValue("00:00");
    expect(screen.getByLabelText("نهاية الحصة")).toHaveValue("02:00");
    expect(screen.getByLabelText("بداية الحصة")).toBeDisabled();
    expect(screen.queryByText("انتهت الحصة")).toBeNull();
    expect(screen.getAllByRole("button",{name:"حاضر"})[0]).toHaveAttribute("aria-pressed","true");
  });
  it("keeps draft toggles local and saves the complete roster once",async()=>{
    rpc.mockImplementation(async(name:string)=>({data:name==="get_attendance_register"?data:"session-a",error:null}));
    render(<AttendanceRegister/>);await screen.findByText("عبد الرحمن");
    const save=screen.getByRole("button",{name:"حفظ الحضور والغياب"});expect(save).toBeDisabled();
    const toggles=screen.getAllByRole("button",{name:"حاضر"});
    expect(toggles[0]).toHaveAttribute("aria-pressed","false");
    fireEvent.click(toggles[0]!);expect(toggles[0]).toHaveAttribute("aria-pressed","true");
    fireEvent.click(toggles[0]!);expect(toggles[0]).toHaveAttribute("aria-pressed","false");
    fireEvent.click(toggles[0]!);expect(rpc).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText("بداية الحصة"),{target:{value:"00:00"}});
    fireEvent.change(screen.getByLabelText("نهاية الحصة"),{target:{value:"23:59"}});
    fireEvent.click(save);await screen.findByText("تم الحفظ بنجاح");
    expect(rpc).toHaveBeenCalledWith("save_class_attendance",{target_class:"class-a",start_time:"00:00",end_time:"23:59",rows:[{student_id:"a",present:true},{student_id:"b",present:false}]});
    expect(screen.getByLabelText("بداية الحصة")).toBeDisabled();
  });
  it("retains the draft after a failed request without claiming success",async()=>{
    rpc.mockResolvedValueOnce({data,error:null}).mockRejectedValue(Error("offline"));
    render(<AttendanceRegister/>);await screen.findByText("سعد");
    fireEvent.change(screen.getByLabelText("بداية الحصة"),{target:{value:"00:00"}});
    fireEvent.change(screen.getByLabelText("نهاية الحصة"),{target:{value:"23:59"}});
    fireEvent.click(screen.getByRole("button",{name:"حفظ الحضور والغياب"}));
    await waitFor(()=>expect(screen.getByRole("status")).toHaveTextContent("تعذر الاتصال"));
    expect(screen.queryByText("تم الحفظ بنجاح")).toBeNull();
    expect(screen.getByLabelText("بداية الحصة")).not.toBeDisabled();
  });
});
