// @vitest-environment jsdom
import { cleanup,fireEvent,render,screen,waitFor } from "@testing-library/react";
import { afterEach,describe,expect,it,vi } from "vitest";
import { AbsenceHistory,AdminAbsenceDialog } from "./absence-history";
const rpc=vi.fn();
vi.mock("@/lib/supabase/client",()=>({createClient:()=>({rpc,auth:{getUser:async()=>({data:{user:{id:"self"}}})}})}));
afterEach(()=>{cleanup();rpc.mockReset();});
const row={id:"absence-a",start:"2026-12-15T17:00:00Z",end:"2026-12-15T19:00:00Z",day:"2026-12-15",start_time:"18:00",end_time:"20:00"};
describe("read-only absence history",()=>{
  it("requests only the signed-in student's absences and paginates by ten",async()=>{
    rpc.mockResolvedValue({data:{rows:[row],total:11},error:null});
    render(<AbsenceHistory/>);await screen.findByText("غياب");
    expect(rpc).toHaveBeenCalledWith("get_student_absences",{page_number:1});
    expect(screen.getByText("—")).toBeTruthy();expect(screen.getByText("1/2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:"التالي"}));
    await waitFor(()=>expect(rpc).toHaveBeenLastCalledWith("get_student_absences",{page_number:2}));
    expect(screen.queryByRole("textbox")).toBeNull();
  });
  it("shows only the empty-state message without pagination",async()=>{
    rpc.mockResolvedValue({data:{rows:[],total:0},error:null});
    render(<AbsenceHistory/>);await screen.findByText("لا توجد غيابات");
    expect(screen.queryByRole("table")).toBeNull();expect(screen.queryByRole("button")).toBeNull();
  });
  it("opens and closes a compact French administration history",async()=>{
    rpc.mockResolvedValue({data:{rows:[row],total:1},error:null});
    render(<AdminAbsenceDialog studentId="student-a" name="سعد" className="1A"/>);
    fireEvent.click(screen.getByRole("button",{name:"Voir les absences"}));await screen.findByText("Absent");
    expect(screen.getByRole("dialog")).toHaveClass("absence-dialog");
    expect(screen.getAllByRole("columnheader").map(e=>e.textContent)).toEqual(["Date","Séance","Statut"]);
    fireEvent.click(screen.getByRole("button",{name:"Fermer"}));
    await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull());
  });
});
