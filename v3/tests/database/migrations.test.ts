import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const users = {
  studentA: "00000000-0000-4000-8000-000000000001",
  studentB: "00000000-0000-4000-8000-000000000002",
  parentA: "00000000-0000-4000-8000-000000000003",
  teacherA: "00000000-0000-4000-8000-000000000004",
  teacherB: "00000000-0000-4000-8000-000000000005",
  adminA: "00000000-0000-4000-8000-000000000006",
  direction: "00000000-0000-4000-8000-000000000007",
} as const;

const schools = {
  first: "10000000-0000-4000-8000-000000000001",
  second: "10000000-0000-4000-8000-000000000002",
} as const;

const classes = {
  first: "20000000-0000-4000-8000-000000000001",
  second: "20000000-0000-4000-8000-000000000002",
} as const;

const provisionedUsers = {
  student: "30000000-0000-4000-8000-000000000001",
  forbiddenAdmin: "30000000-0000-4000-8000-000000000002",
} as const;

const supabasePrelude = `
  create role anon nologin noinherit;
  create role authenticated nologin noinherit;
  create role service_role nologin noinherit bypassrls;
  create schema auth;
  create table auth.users (
    id uuid primary key,
    email text unique,
    created_at timestamptz not null default now()
  );
  create function auth.uid()
  returns uuid
  language sql
  stable
  as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
  $$;
`;

let database: PGlite;
let databaseDirectory: string;

async function applyMigrations() {
  const migrationsDirectory = path.resolve(
    import.meta.dirname,
    "../../supabase/migrations",
  );
  const migrationFiles = (await readdir(migrationsDirectory))
    .filter((fileName) => fileName.endsWith(".sql"))
    .sort();

  for (const migrationFile of migrationFiles) {
    const sql = await readFile(path.join(migrationsDirectory, migrationFile), "utf8");
    await database.exec(sql);
  }
}

async function runSqlContractTests() {
  const testsDirectory = path.resolve(import.meta.dirname, "../../supabase/tests");
  const testFiles = (await readdir(testsDirectory))
    .filter((fileName) => fileName.endsWith(".sql"))
    .sort();

  for (const testFile of testFiles) {
    const sql = await readFile(path.join(testsDirectory, testFile), "utf8");
    await database.exec(sql);
  }
}

async function seedSecurityScenarios() {
  const userIds = Object.values(users)
    .map((id, index) => `('${id}', 'user${index}@example.test')`)
    .join(",");

  await database.exec(`
    insert into auth.users (id, email) values ${userIds};

    insert into public.profiles (id, display_name, first_name, last_name, status)
    values
      ('${users.studentA}', 'Student A', 'Student', 'A', 'active'),
      ('${users.studentB}', 'Student B', 'Student', 'B', 'active'),
      ('${users.parentA}', 'Parent A', 'Parent', 'A', 'active'),
      ('${users.teacherA}', 'Teacher A', 'Teacher', 'A', 'active'),
      ('${users.teacherB}', 'Teacher B', 'Teacher', 'B', 'active'),
      ('${users.adminA}', 'Admin A', 'Admin', 'A', 'active'),
      ('${users.direction}', 'Direction', 'School', 'Direction', 'active');

    insert into public.user_roles (user_id, role) values
      ('${users.studentA}', 'student'),
      ('${users.studentB}', 'student'),
      ('${users.parentA}', 'parent'),
      ('${users.teacherA}', 'teacher'),
      ('${users.teacherB}', 'teacher'),
      ('${users.adminA}', 'admin'),
      ('${users.direction}', 'direction');

    insert into public.schools (id, name, code) values
      ('${schools.first}', 'First School', 'FIRST'),
      ('${schools.second}', 'Second School', 'SECOND');

    insert into public.school_memberships (school_id, user_id, status) values
      ('${schools.first}', '${users.studentA}', 'active'),
      ('${schools.first}', '${users.parentA}', 'active'),
      ('${schools.first}', '${users.teacherA}', 'active'),
      ('${schools.first}', '${users.adminA}', 'active'),
      ('${schools.first}', '${users.direction}', 'active'),
      ('${schools.second}', '${users.studentB}', 'active'),
      ('${schools.second}', '${users.teacherB}', 'active');

    insert into public.student_profiles (user_id) values
      ('${users.studentA}'), ('${users.studentB}');
    insert into public.parent_profiles (user_id) values ('${users.parentA}');
    insert into public.teacher_profiles (user_id) values
      ('${users.teacherA}'), ('${users.teacherB}');
    insert into public.admin_profiles (user_id) values
      ('${users.adminA}'), ('${users.direction}');

    insert into public.family_relationships (parent_id, student_id, relationship)
    values ('${users.parentA}', '${users.studentA}', 'guardian');

    insert into public.classes (id, school_id, name) values
      ('${classes.first}', '${schools.first}', 'Class A'),
      ('${classes.second}', '${schools.second}', 'Class B');

    insert into public.class_enrollments (class_id, student_id) values
      ('${classes.first}', '${users.studentA}'),
      ('${classes.second}', '${users.studentB}');

    insert into public.class_teacher_assignments (class_id, teacher_id) values
      ('${classes.first}', '${users.teacherA}'),
      ('${classes.second}', '${users.teacherB}');

    insert into public.audit_logs (actor_id, school_id, action, entity_type, entity_id)
    values
      ('${users.adminA}', '${schools.first}', 'test.first', 'profile', '${users.studentA}'),
      ('${users.direction}', '${schools.second}', 'test.second', 'profile', '${users.studentB}');
  `);
}

async function asUser<Row extends Record<string, unknown>>(
  userId: string,
  sql: string,
): Promise<Row[]> {
  await database.query("select set_config('request.jwt.claim.sub', $1, false)", [userId]);
  await database.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: userId, aal: "aal2" })]);
  await database.exec("set role authenticated");
  try {
    const result = await database.query<Row>(sql);
    return result.rows;
  } finally {
    await database.exec("reset role");
    await database.query("select set_config('request.jwt.claim.sub', '', false)");
    await database.query("select set_config('request.jwt.claims', '', false)");
  }
}

async function runAsUser(userId: string, sql: string): Promise<void> {
  await database.query("select set_config('request.jwt.claim.sub', $1, false)", [userId]);
  await database.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: userId, aal: "aal2" })]);
  await database.exec("set role authenticated");
  try {
    await database.exec(sql);
  } finally {
    await database.exec("reset role");
    await database.query("select set_config('request.jwt.claim.sub', '', false)");
    await database.query("select set_config('request.jwt.claims', '', false)");
  }
}

async function runAsUserAtAal1(userId: string, sql: string): Promise<void> {
  await database.query("select set_config('request.jwt.claim.sub', $1, false)", [userId]);
  await database.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: userId, aal: "aal1" })]);
  await database.exec("set role authenticated");
  try { await database.exec(sql); }
  finally { await database.exec("reset role"); await database.query("select set_config('request.jwt.claim.sub', '', false)"); await database.query("select set_config('request.jwt.claims', '', false)"); }
}

async function runAsDatabaseRole(role: "anon" | "service_role", sql: string) {
  await database.exec(`set role ${role}`);
  try {
    return await database.query(sql);
  } finally {
    await database.exec("reset role");
  }
}

describe("V3 migrations and RLS", () => {
  it("keeps distinct sessions, rejects shifted ambiguity and excludes archived students without losing history",async()=>{
    const isolatedClass="20000000-0000-4000-8000-000000000088";
    const previous="40000000-0000-4000-8000-000000000088";
    const official="40000000-0000-4000-8000-000000000089";
    await database.exec("begin");
    async function denied(actor:string,sql:string){
      await database.exec("savepoint attendance_denied");
      let rejected=false;
      try{await runAsUser(actor,sql);}catch{rejected=true;}
      await database.exec("rollback to savepoint attendance_denied; release savepoint attendance_denied");
      expect(rejected).toBe(true);
    }
    try{
      await database.exec(`insert into public.classes(id,school_id,name,status) values('${isolatedClass}','${schools.first}','Isolated attendance','active');
        insert into public.class_teacher_assignments(class_id,teacher_id,status) values('${isolatedClass}','${users.teacherA}','active');
        insert into public.course_sessions(id,class_id,teacher_id,starts_at,ends_at,title)
        values('${previous}','${isolatedClass}','${users.teacherA}',
        date_trunc('day',now() at time zone 'Africa/Casablanca') at time zone 'Africa/Casablanca',
        (date_trunc('day',now() at time zone 'Africa/Casablanca')+interval '1 second') at time zone 'Africa/Casablanca','Earlier official');`);
      const times=await database.query<{start:string;end:string}>(`select ((clock_timestamp()-interval '1 minute') at time zone 'Africa/Casablanca')::time::text start,'23:59:59.999999'::text "end"`);
      const {start,end}=times.rows[0]!;
      const save=`select public.save_class_attendance('${isolatedClass}','${start}','${end}','[]')`;
      await denied(users.teacherA,save);
      expect((await database.query(`select id from public.course_sessions where class_id='${isolatedClass}'`)).rows).toHaveLength(1);
      await database.exec(`update public.course_sessions set attendance_starts_at=starts_at,attendance_ends_at=ends_at,attendance_validated_at=ends_at where id='${previous}';
        insert into public.course_sessions(id,class_id,teacher_id,starts_at,ends_at,title)
        values('${official}','${isolatedClass}','${users.teacherA}',now()+interval '1 minute',now()+interval '30 minutes','Current official');`);
      const original=(await database.query(`select starts_at,ends_at from public.course_sessions where id='${official}'`)).rows;
      await runAsUser(users.teacherA,save);await runAsUser(users.teacherA,save);
      expect((await database.query(`select id from public.course_sessions where class_id='${isolatedClass}'`)).rows).toHaveLength(2);
      expect((await database.query(`select starts_at,ends_at from public.course_sessions where id='${official}'`)).rows).toEqual(original);
      expect((await database.query(`select id from public.attendance_records where session_id='${official}'`)).rows).toHaveLength(0);
      await denied(users.teacherA,`select public.save_class_attendance('${isolatedClass}','00:00','00:00:01','[]')`);

      const history="40000000-0000-4000-8000-000000000090";
      await database.exec(`insert into public.course_sessions(id,class_id,teacher_id,starts_at,ends_at,title)
        values('${history}','${classes.first}','${users.teacherA}',now()-interval '2 days',now()-interval '2 days'+interval '1 hour','Retained history');
        insert into public.attendance_records(session_id,student_id,status,recorded_by) values('${history}','${users.studentA}','absent','${users.teacherA}');
        update public.class_enrollments set status='withdrawn',ended_at=now() where class_id='${classes.first}' and student_id='${users.studentA}';`);
      expect((await asUser<{result:{rows:unknown[]}}>(users.adminA,`select public.get_student_absences('${users.studentA}',1) result`))[0]?.result.rows).toHaveLength(1);
      await database.exec(`update public.profiles set status='archived',archived_at=now() where id='${users.studentA}'`);
      const register=await asUser<{result:{classes:{id:string;students:{id:string}[]}[]}}>(users.teacherA,"select public.get_attendance_register() result");
      expect(register[0]?.result.classes.flatMap(c=>c.students.map(s=>s.id))).not.toContain(users.studentA);
      await denied(users.teacherA,`select public.save_class_attendance('${classes.first}','${start}','${end}','[{"student_id":"${users.studentA}","present":false}]')`);
      expect((await database.query(`select status from public.attendance_records where session_id='${history}'`)).rows).toEqual([{status:"absent"}]);
    }finally{await database.exec("rollback");}
  });
  it("keeps previously recorded absences visible without rewriting historical session hours", async () => {
    const session="40000000-0000-4000-8000-000000000096";
    await database.exec(`insert into public.course_sessions(id,class_id,teacher_id,starts_at,ends_at,title,status)
      values('${session}','${classes.first}','${users.teacherA}',now()-interval '2 days',now()-interval '2 days'+interval '1 hour','Historical register','completed');
      insert into public.attendance_records(session_id,student_id,status,recorded_by) values('${session}','${users.studentA}','absent','${users.teacherA}');`);
    const history=await asUser<{result:{total:number;rows:unknown[]}}>(users.studentA,`select public.get_student_absences('${users.studentA}',1) result`);
    expect(history[0]?.result.total).toBe(1);expect(history[0]?.result.rows).toHaveLength(1);
    expect((await database.query(`select attendance_validated_at from public.course_sessions where id='${session}'`)).rows[0]).toEqual({attendance_validated_at:null});
    await database.exec(`delete from public.attendance_records where session_id='${session}'; delete from public.course_sessions where id='${session}'`);
  });
  it("rejects corrections after actual session expiry using the database clock", async () => {
    const session="40000000-0000-4000-8000-000000000098";
    const timing=await database.query<{start:string;end:string}>(`select
      ((statement_timestamp()-interval '1 minute') at time zone 'Africa/Casablanca')::time::text start,
      ((statement_timestamp()+interval '4 seconds') at time zone 'Africa/Casablanca')::time::text "end"`);
    const {start,end}=timing.rows[0]!;
    await database.exec(`insert into public.course_sessions(id,class_id,teacher_id,starts_at,ends_at,title)
      values('${session}','${classes.second}','${users.teacherB}',now()-interval '1 minute',now()+interval '4 seconds','Expiry test')`);
    const save=`select public.save_class_attendance('${classes.second}','${start}','${end}',
      '[{"student_id":"${users.studentB}","present":false}]')`;
    await runAsUser(users.teacherB,save);
    await new Promise(resolve=>setTimeout(resolve,4500));
    await expect(runAsUser(users.teacherB,save)).rejects.toThrow(/attendance_window_closed/);
    await database.query("select set_config('request.jwt.claim.sub', $1, false)",[users.teacherB]);
    try {
      await expect(database.exec(`update public.attendance_records set status='present' where session_id='${session}'`)).rejects.toThrow(/attendance_locked/);
    } finally {await database.query("select set_config('request.jwt.claim.sub', '', false)");}
    expect((await database.query(`select status from public.attendance_records where session_id='${session}'`)).rows).toEqual([{status:"absent"}]);
    await database.exec(`delete from public.audit_logs where entity_id='${session}' and action='attendance.validated'`);
  },20000);
  it("saves an official register atomically, corrects absences and locks actual hours", async () => {
    const session="40000000-0000-4000-8000-000000000099";
    const times=await database.query<{start:string;end:string}>(`select '00:00'::text start,'23:59:59.999999'::text "end"`);
    const {start,end}=times.rows[0]!;
    await database.exec(`insert into public.course_sessions(id,class_id,teacher_id,starts_at,ends_at,title)
      values('${session}','${classes.first}','${users.teacherA}',
      (date_trunc('day',now() at time zone 'Africa/Casablanca')) at time zone 'Africa/Casablanca',
      (date_trunc('day',now() at time zone 'Africa/Casablanca')+interval '1 day') at time zone 'Africa/Casablanca','Test');`);
    const save=(present:boolean)=>runAsUser(users.teacherA,`select public.save_class_attendance('${classes.first}','${start}','${end}',
      '[{"student_id":"${users.studentA}","present":${present}}]'::jsonb)`);
    const ambiguous="40000000-0000-4000-8000-000000000097";
    await database.exec(`insert into public.course_sessions(id,class_id,teacher_id,starts_at,ends_at,title)
      select '${ambiguous}',class_id,teacher_id,starts_at,ends_at,title from public.course_sessions where id='${session}'`);
    await expect(save(false)).rejects.toThrow(/attendance_ambiguous/);
    await database.exec(`delete from public.course_sessions where id='${ambiguous}'`);
    await expect(runAsUser(users.teacherA,`select public.save_class_attendance('${classes.first}','${start}','${end}','[]')`)).rejects.toThrow(/attendance_invalid_roster/);
    expect((await database.query(`select id from public.attendance_records where session_id='${session}'`)).rows).toHaveLength(0);
    expect((await database.query(`select attendance_validated_at from public.course_sessions where id='${session}'`)).rows[0]).toEqual({attendance_validated_at:null});
    await save(false);
    expect((await database.query(`select id from public.notification_events where entity_id in
      (select id from public.attendance_records where session_id='${session}')`)).rows).toHaveLength(0);
    expect((await asUser<{result:{rows:unknown[]}}>(users.studentA,`select public.get_student_absences('${users.studentA}',1) result`))[0]?.result.rows).toHaveLength(1);
    await save(true);
    expect((await asUser<{result:{rows:unknown[]}}>(users.studentA,`select public.get_student_absences('${users.studentA}',1) result`))[0]?.result.rows).toHaveLength(0);
    await save(true);
    expect((await database.query(`select id from public.attendance_records where session_id='${session}'`)).rows).toHaveLength(1);
    await expect(database.exec(`update public.course_sessions set attendance_ends_at=attendance_ends_at+interval '1 hour' where id='${session}'`)).rejects.toThrow(/attendance_locked/);
    await expect(runAsUser(users.teacherA,`select public.save_class_attendance('${classes.first}','00:00:01','${end}','[]')`)).rejects.toThrow(/attendance_overlap/);
    await expect(asUser(users.studentB,`select public.get_student_absences('${users.studentA}',1)`)).rejects.toThrow(/attendance_forbidden/);
    await database.exec(`delete from public.audit_logs where entity_id='${session}' and action='attendance.validated'`);
  });
  it("refuses attendance submitted by students or administrators without creating records", async () => {
    const before = await database.query("select count(*) from public.attendance_records");
    for (const actor of [users.studentA, users.adminA, users.teacherB]) {
      await expect(runAsUser(actor, `select public.save_class_attendance('${classes.first}', '00:00', '23:59', '[]'::jsonb)`)).rejects.toThrow(/attendance_forbidden/);
    }
    expect((await database.query("select count(*) from public.attendance_records")).rows).toEqual(before.rows);
  });

  it("rejects invalid attendance times atomically", async () => {
    await expect(runAsUser(users.teacherA, `select public.save_class_attendance('${classes.first}', '23:00', '01:00', '[]'::jsonb)`)).rejects.toThrow(/attendance_window_closed/);
  });

  it("persists a complete parent survey and exposes it only to the scoped administration", async () => {
    await runAsUser(users.studentA, "select public.submit_parent_feedback(array[9,8,10,7,9]::smallint[], 'متابعة جيدة')");
    const own = await asUser<{ scores: number[]; comment: string }>(users.studentA, "select scores,comment from public.parent_feedback order by created_at desc limit 1");
    expect(own[0]).toMatchObject({ scores: [9, 8, 10, 7, 9], comment: "متابعة جيدة" });
    expect(await asUser(users.studentB, `select * from public.parent_feedback where student_id='${users.studentA}'`)).toEqual([]);
    const admin = await asUser<{ scores: number[] }>(users.adminA, `select scores from public.parent_feedback where student_id='${users.studentA}'`);
    expect(admin.at(-1)?.scores).toEqual([9, 8, 10, 7, 9]);
    await database.exec(`delete from public.parent_feedback where student_id='${users.studentA}'`);
  });

  it('persists learning per student, rejects direct completion, and awards only once', async () => {
    const state = JSON.stringify({cursor:4,errors:0,attempt:0,failed:false,passed:false});
    const saved = await runAsDatabaseRole('service_role', `select public.save_student_learning('${users.studentA}','surah-96',0,'${state}')`);
    expect(saved.rows).toHaveLength(1);
    const own = await asUser(users.studentA, "select version,state from public.student_learning_sessions where learning_key='surah-96'");
    expect(own[0]?.version).toBe(1);
    expect(await asUser(users.studentB, "select * from public.student_learning_sessions where learning_key='surah-96'")).toEqual([]);
    await expect(asUser(users.studentA,"select public.complete_quran_surah(96::smallint)")).rejects.toThrow(/required_learning_incomplete/);
    await expect(asUser(users.studentA,`select public.save_student_learning('${users.studentA}','surah-96',1,'${state}')`)).rejects.toThrow(/permission denied/);
    await expect(runAsDatabaseRole('service_role',`select public.save_student_learning('${users.studentA}','surah-96',0,'${state}')`)).rejects.toThrow(/learning_version_conflict/);
    const complete = JSON.stringify({cursor:15,errors:1,attempt:0,failed:false,passed:true});
    await runAsDatabaseRole('service_role',`select public.save_student_learning('${users.studentA}','surah-96',1,'${complete}')`);
    await runAsDatabaseRole('service_role',`select public.save_student_learning('${users.studentA}','surah-96',2,'${complete}')`);
    const reward = await database.query<{stars:number;status:string}>(`select stars,status from public.student_surah_progress where student_id='${users.studentA}' and surah_number=96`);
    expect(reward.rows[0]).toEqual({stars:5,status:'mastered'});
    const events = await database.query(`select id from public.learning_events where student_id='${users.studentA}' and surah_number=96 and event_kind='surah_completed'`);
    expect(events.rows).toHaveLength(1);
    await runAsDatabaseRole('service_role',`select public.save_student_learning('${users.studentA}','review-0',0,'${complete}')`);
    expect((await asUser(users.studentA,"select state from public.student_learning_sessions where learning_key='review-0'"))[0]?.state).toMatchObject({passed:true});
    await database.exec(`delete from public.student_learning_sessions where student_id='${users.studentA}'; delete from public.learning_events where student_id='${users.studentA}' and surah_number=96; delete from public.student_surah_progress where student_id='${users.studentA}' and surah_number=96;`);
  });

  it("isolates digital attempts while allowing the assigned teacher and administration to read them", async () => {
    await database.exec(`
      insert into public.quran_exercise_attempts
        (student_id, learning_key, exercise_index, attempt_number, status, correct_count, error_count)
      values ('${users.studentA}', 'surah-114', 0, 0, 'passed', 4, 1);
      insert into public.quran_juz_exam_attempts
        (student_id, juz_number, attempt_number, score, question_count)
      values ('${users.studentA}', 30, 1, 80, 10);
    `);

    expect(await asUser(users.studentA, "select learning_key from public.quran_exercise_attempts where learning_key='surah-114'")).toHaveLength(1);
    expect(await asUser(users.studentB, "select learning_key from public.quran_exercise_attempts where learning_key='surah-114'")).toEqual([]);
    expect(await asUser(users.teacherA, "select learning_key from public.quran_exercise_attempts where learning_key='surah-114'")).toHaveLength(1);
    expect(await asUser(users.teacherB, "select learning_key from public.quran_exercise_attempts where learning_key='surah-114'")).toEqual([]);
    expect(await asUser(users.adminA, "select juz_number from public.quran_juz_exam_attempts where juz_number=30")).toHaveLength(1);

    await database.exec(`
      delete from public.quran_exercise_attempts where student_id='${users.studentA}';
      delete from public.quran_juz_exam_attempts where student_id='${users.studentA}';
    `);
  });

  it("restarts an interrupted exercise and records the abandoned attempt server-side", async () => {
    const partial = JSON.stringify({ schema: 3, cursor: 0, question: 2, questionMistake: false, errors: 1, correct: 1, attempt: 0, failed: false, passed: false, score: null, lastResult: null });
    const restarted = JSON.stringify({ schema: 3, cursor: 0, question: 0, questionMistake: false, errors: 0, correct: 0, attempt: 1, failed: false, passed: false, score: null, lastResult: null });
    await runAsDatabaseRole("service_role", `select public.save_student_learning('${users.studentA}','surah-114',0,'${partial}')`);
    await runAsDatabaseRole("service_role", `select public.restart_student_learning('${users.studentA}','surah-114',1,'${restarted}')`);
    const session = await asUser<{ version: number; state: { question: number; attempt: number } }>(users.studentA, "select version,state from public.student_learning_sessions where learning_key='surah-114'");
    const abandoned = await asUser<{ status: string }>(users.studentA, "select status from public.quran_exercise_attempts where learning_key='surah-114'");
    expect(session[0]).toMatchObject({ version: 2, state: { question: 0, attempt: 1 } });
    expect(abandoned).toEqual([{ status: "abandoned" }]);
    await database.exec(`delete from public.quran_exercise_attempts where student_id='${users.studentA}' and learning_key='surah-114'; delete from public.student_learning_sessions where student_id='${users.studentA}' and learning_key='surah-114';`);
  });

  it("authorizes only explicit active sibling profile links and supports immediate revocation", async () => {
    await database.exec(`
      insert into public.student_profile_switch_authorizations
        (source_student_id, target_student_id, granted_by)
      values ('${users.studentA}', '${users.studentB}', '${users.adminA}');
    `);

    expect((await asUser<{ allowed: boolean }>(users.studentA, `select public.can_switch_student_profile('${users.studentB}') as allowed`))[0]?.allowed).toBe(true);
    expect((await asUser<{ allowed: boolean }>(users.studentB, `select public.can_switch_student_profile('${users.studentA}') as allowed`))[0]?.allowed).toBe(false);
    expect(await asUser(users.studentB, "select * from public.student_profile_switch_authorizations")).toEqual([]);

    await database.exec(`
      update public.student_profile_switch_authorizations
      set status='revoked', revoked_at=now(), revoked_by='${users.adminA}'
      where source_student_id='${users.studentA}' and target_student_id='${users.studentB}';
    `);
    expect((await asUser<{ allowed: boolean }>(users.studentA, `select public.can_switch_student_profile('${users.studentB}') as allowed`))[0]?.allowed).toBe(false);
    await database.exec("delete from public.student_profile_switch_authorizations");
  });

  it("keeps delegated sibling conversations under the selected student's identity", async () => {
    await database.exec(`
      insert into public.student_profile_switch_authorizations(source_student_id,target_student_id,granted_by)
      values ('${users.studentA}','${users.studentB}','${users.adminA}');
    `);
    const created = await asUser<{ conversation_id: string }>(users.studentA, `
      select public.create_student_conversation('${users.studentB}','${users.teacherB}','متابعة') as conversation_id
    `);
    const conversation = created[0]!.conversation_id;
    await asUser(users.studentA, `select public.send_student_conversation_message('${users.studentB}','${conversation}','السلام عليكم','00000000-0000-4000-8000-000000000011')`);
    const sent = await asUser<{ sender_id: string; body: string }>(users.studentA, `select sender_id,body from public.conversation_messages where conversation_id='${conversation}'`);
    expect(sent).toEqual([{ sender_id: users.studentB, body: "السلام عليكم" }]);

    await database.exec(`update public.student_profile_switch_authorizations set status='revoked',revoked_at=now(),revoked_by='${users.adminA}' where source_student_id='${users.studentA}' and target_student_id='${users.studentB}'`);
    expect(await asUser(users.studentA, `select id from public.conversations where id='${conversation}'`)).toEqual([]);
    await database.exec(`delete from public.conversation_messages where conversation_id='${conversation}'; delete from public.conversation_members where conversation_id='${conversation}'; delete from public.conversations where id='${conversation}'; delete from public.student_profile_switch_authorizations;`);
  });
  beforeAll(async () => {
    databaseDirectory = await mkdtemp(path.join(tmpdir(), "e-mawahib-pglite-"));
    database = new PGlite(databaseDirectory);
    await database.exec(supabasePrelude);
    await applyMigrations();
    await runSqlContractTests();
    await seedSecurityScenarios();
  }, 180_000);

  afterAll(async () => {
    await database.close();
    await rm(databaseDirectory, { recursive: true, force: true });
  }, 90_000);

  it("creates the exact account statuses and roles", async () => {
    const statuses = await database.query<{ enumlabel: string }>(`
      select enumlabel
      from pg_enum e
      join pg_type t on t.oid = e.enumtypid
      where t.typname = 'account_status'
      order by enumsortorder
    `);
    const roles = await database.query<{ enumlabel: string }>(`
      select enumlabel
      from pg_enum e
      join pg_type t on t.oid = e.enumtypid
      where t.typname = 'app_role'
      order by enumsortorder
    `);

    expect(statuses.rows.map(({ enumlabel }) => enumlabel)).toEqual([
      "pending",
      "active",
      "suspended",
      "archived",
    ]);
    expect(roles.rows.map(({ enumlabel }) => enumlabel)).toEqual([
      "student",
      "parent",
      "teacher",
      "admin",
      "direction",
    ]);
  });

  it("contains no business-table password column", async () => {
    const result = await database.query<{ table_name: string; column_name: string }>(`
      select table_name, column_name
      from information_schema.columns
      where table_schema in ('public', 'private')
        and column_name in (
          'password',
          'mot_de_passe',
          'encrypted_password',
          'password_hash',
          'password_ciphertext',
          'password_value'
        )
    `);
    expect(result.rows).toEqual([]);
  });

  it("enables RLS and removes client writes on every public business table", async () => {
    const expectedTables = [
      "academic_years",
      "admin_permission_grants",
      "admin_profiles",
      "admin_school_settings",
      "admin_tasks",
      "app_schema_versions",
      "assignment_submissions",
      "assignments",
      "attendance_records",
      "audit_logs",
      "authorized_documents",
      "class_enrollments",
      "class_schedule_slots",
      "class_teacher_assignments",
      "classes",
      "contact_points",
      "contact_verification_challenges",
      "conversation_members",
      "conversation_messages",
      "conversations",
      "course_sessions",
      "data_subject_requests",
      "exam_results",
      "exams",
      "family_relationships",
      "feature_flags",
      "finance_class_allocations",
      "finance_transactions",
      "game_attempts",
      "inventory_items",
      "learning_events",
      "learning_goals",
      "legacy_history_records",
      "legacy_migration_records",
      "message_attachments",
      "notification_campaigns",
      "notification_deliveries",
      "notification_events",
      "notification_policies",
      "notification_preferences",
      "notification_recipients",
      "notification_templates",
      "offline_mutation_receipts",
      "parent_feedback",
      "parent_profiles",
      "permissions",
      "privacy_consents",
      "profiles",
      "public_categories",
      "public_category_translations",
      "public_news",
      "public_news_translations",
      "public_program_translations",
      "public_programs",
      "public_replay_categories",
      "public_replay_translations",
      "public_replays",
      "public_schedule_translations",
      "public_schedules",
      "public_site_profile_translations",
      "public_site_profiles",
      "push_subscriptions",
      "quran_audio_tracks",
      "quran_exercise_attempts",
      "quran_juz_exam_attempts",
      "quran_juz_passages",
      "quran_surahs",
      "quran_verses",
      "recitation_attempts",
      "recitation_errors",
      "recitation_results",
      "recurring_charges",
      "review_passages",
      "role_permissions",
      "school_announcements",
      "school_documents",
      "school_events",
      "school_incidents",
      "school_memberships",
      "school_rooms",
      "schools",
      "service_request_events",
      "service_requests",
      "staff_messages",
      "staff_profiles",
      "student_digital_files",
      "student_learning_sessions",
      "student_payments",
      "student_profile_switch_authorizations",
      "student_profiles",
      "student_surah_progress",
      "student_verse_progress",
      "teacher_documents",
      "teacher_profiles",
      "teacher_quick_absences",
      "teacher_recitations",
      "teacher_requests",
      "teacher_salary_records",
      "teacher_session_reports",
      "teacher_session_runs",
      "teacher_session_students",
      "teacher_student_list_preferences",
      "teacher_student_notes",
      "user_contact_links",
      "user_devices",
      "user_notifications",
      "user_roles",
      "validated_learning_content",
    ];
    const result = await database.query<{
      relname: string;
      relrowsecurity: boolean;
      can_insert: boolean;
      can_update: boolean;
      can_delete: boolean;
    }>(`
      select
        c.relname,
        c.relrowsecurity,
        has_table_privilege('authenticated', c.oid, 'INSERT') as can_insert,
        has_table_privilege('authenticated', c.oid, 'UPDATE') as can_update,
        has_table_privilege('authenticated', c.oid, 'DELETE') as can_delete
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relkind = 'r'
      order by c.relname
    `);

    expect(result.rows.map(({ relname }) => relname)).toEqual(expectedTables);
    expect(
      result.rows.every(
        ({ relrowsecurity, can_insert, can_update, can_delete }) =>
          relrowsecurity && !can_insert && !can_update && !can_delete,
      ),
    ).toBe(true);
  });

  it("installs the reviewed RLS policy set", async () => {
    const result = await database.query<{ policyname: string; tablename: string; permissive: string }>(`
      select policyname, tablename, permissive from pg_policies
      where schemaname = 'public'
      order by policyname
    `);
    const activeGates = result.rows.filter(({ policyname }) => policyname === "active_account_gate");
    const protectedTables = await database.query<{ tablename: string }>(`
      select c.relname as tablename
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relkind in ('r', 'p')
        and c.relrowsecurity
      order by c.relname
    `);
    expect(activeGates).toHaveLength(protectedTables.rows.length);
    expect(activeGates.every(({ permissive }) => permissive === "RESTRICTIVE")).toBe(true);
    expect(activeGates.map(({ tablename }) => tablename).sort()).toEqual(protectedTables.rows.map(({ tablename }) => tablename));
    expect(result.rows.filter(({ policyname }) => policyname !== "active_account_gate").map(({ policyname }) => policyname)).toEqual([
      "academic_years_admin_read",
      "admin_permission_grants_read",
      "admin_profiles_select_self_or_direction",
      "admin_school_settings_admin_read",
      "admin_tasks_admin_read",
      "announcements_read_scoped",
      "assignment_submissions_read_scoped",
      "assignments_read_scoped",
      "attendance_records_read_scoped",
      "audit_logs_select_administration",
      "class_enrollments_select_scoped",
      "class_schedule_slots_scoped_read",
      "class_teacher_assignments_select_scoped",
      "classes_select_scoped",
      "contact_points_admin_read",
      "conversation_members_member_read",
      "conversation_messages_member_read",
      "conversations_member_read",
      "course_sessions_read_scoped",
      "data_subject_requests_admin_select",
      "data_subject_requests_own_select",
      "documents_read_scoped",
      "events_read_scoped",
      "exam_results_read_scoped",
      "exams_read_scoped",
      "family_relationships_select_scoped",
      "feature_flags_active_read",
      "finance_class_allocations_admin_read",
      "finance_transactions_admin_read",
      "finance_transactions_student_read",
      "game_attempts_read_scoped",
      "inventory_items_admin_read",
      "learning_events_read_scoped",
      "learning_goals_read_scoped",
      "legacy_history_records_read",
      "message_attachments_member_read",
      "notification_campaigns_admin_read",
      "notification_deliveries_scoped_read",
      "notification_events_scoped_read",
      "notification_policies_admin_read",
      "notification_preferences_own_read",
      "notification_recipients_scoped_read",
      "notification_templates_admin_read",
      "notifications_read_own",
      "offline_mutation_receipts_own_read",
      "parent_feedback_student_insert",
      "parent_feedback_student_select",
      "parent_profiles_select_self_or_admin",
      "permissions_active_read",
      "profiles_select_own",
      "profiles_select_scoped",
      "public_category_read",
      "public_category_translation_read",
      "public_news_read",
      "public_news_translation_read",
      "public_program_read",
      "public_program_translation_read",
      "public_replay_category_read",
      "public_replay_read",
      "public_replay_translation_read",
      "public_schedule_read",
      "public_schedule_translation_read",
      "public_site_profile_read",
      "public_site_profile_translation_read",
      "push_subscriptions_own_read",
      "quran_audio_tracks_read",
      "quran_exercise_attempts_scoped_read",
      "quran_juz_exam_attempts_scoped_read",
      "quran_juz_passages_read",
      "quran_surahs_read",
      "quran_verses_read",
      "recitation_attempts_read_scoped",
      "recitation_errors_read_scoped",
      "recitation_results_read_scoped",
      "recurring_charges_admin_read",
      "review_passages_read_scoped",
      "role_permissions_active_read",
      "schema_versions_direction_read",
      "school_documents_admin_read",
      "school_documents_related_user_read",
      "school_incidents_admin_read",
      "school_memberships_select_scoped",
      "school_rooms_admin_read",
      "schools_select_member",
      "service_request_events_scoped_read",
      "service_requests_scoped_read",
      "staff_messages_read",
      "staff_profiles_admin_read",
      "student_digital_files_admin_read",
      "student_digital_files_student_read",
      "student_learning_sessions_own_read",
      "student_payments_admin_read",
      "student_profile_switch_own_read",
      "student_profiles_select_scoped",
      "surah_progress_read_scoped",
      "teacher_documents_read",
      "teacher_profiles_select_self_or_admin",
      "teacher_quick_absences_read",
      "teacher_recitations_read",
      "teacher_requests_read",
      "teacher_salary_records_read",
      "teacher_session_reports_read",
      "teacher_session_runs_read",
      "teacher_session_students_read",
      "teacher_student_list_preferences_read",
      "teacher_student_notes_read",
      "user_contact_links_scoped_read",
      "user_devices_own_read",
      "user_roles_select_administration",
      "user_roles_select_own",
      "validated_attendance_read_limit",
      "validated_content_read",
      "verse_progress_read_scoped",
    ]);
  });

  it("publishes only approved public content while administrators retain draft access", async () => {
    const publishedNews = "40000000-0000-4000-8000-000000000001";
    const draftNews = "40000000-0000-4000-8000-000000000002";
    await database.exec(`
      insert into public.public_news
        (id, school_id, status, published_at, created_by, updated_by)
      values
        ('${publishedNews}', '${schools.first}', 'published', now(), '${users.adminA}', '${users.adminA}'),
        ('${draftNews}', '${schools.first}', 'draft', null, '${users.adminA}', '${users.adminA}');
      insert into public.public_news_translations
        (news_id, locale, slug, title, excerpt, body)
      values
        ('${publishedNews}', 'ar', 'published-news', 'Published', 'Excerpt', 'Body'),
        ('${draftNews}', 'ar', 'draft-news', 'Draft', 'Excerpt', 'Body');
    `);

    const anonymous = await runAsDatabaseRole(
      "anon",
      "select id from public.public_news order by id",
    );
    expect(anonymous.rows).toEqual([{ id: publishedNews }]);
    const administrative = await asUser<{ id: string }>(
      users.adminA,
      "select id from public.public_news order by id",
    );
    expect(administrative).toEqual([{ id: publishedNews }, { id: draftNews }]);
  });

  it("deduplicates replay views and resists repeated artificial likes", async () => {
    const replayId = "50000000-0000-4000-8000-000000000001";
    const visitorA = "a".repeat(64);
    const visitorB = "b".repeat(64);
    const network = "c".repeat(64);
    await database.exec(`
      insert into public.public_replays
        (id, school_id, status, video_url, published_at, created_by, updated_by)
      values
        ('${replayId}', '${schools.first}', 'published', 'https://video.example.test/1', now(), '${users.adminA}', '${users.adminA}');
    `);

    const firstLike = await runAsDatabaseRole(
      "service_role",
      `select * from public.toggle_public_replay_like('${replayId}', '${visitorA}', '${network}')`,
    );
    expect(firstLike.rows).toEqual([{ liked: true, likes_count: 1 }]);
    await expect(
      runAsDatabaseRole(
        "service_role",
        `select * from public.toggle_public_replay_like('${replayId}', '${visitorB}', '${network}')`,
      ),
    ).rejects.toThrow(/like_rate_limited/);
    const unlike = await runAsDatabaseRole(
      "service_role",
      `select * from public.toggle_public_replay_like('${replayId}', '${visitorA}', '${network}')`,
    );
    expect(unlike.rows).toEqual([{ liked: false, likes_count: 0 }]);

    await runAsDatabaseRole(
      "service_role",
      `select public.register_public_replay_view('${replayId}', '${visitorA}')`,
    );
    await runAsDatabaseRole(
      "service_role",
      `select public.register_public_replay_view('${replayId}', '${visitorA}')`,
    );
    const replay = await database.query<{ views_count: number; likes_count: number }>(
      `select views_count, likes_count from public.public_replays where id = '${replayId}'`,
    );
    expect(replay.rows).toEqual([{ views_count: 1, likes_count: 0 }]);
  });

  it("isolates one student from every other student", async () => {
    const visibleStudents = await asUser<{ user_id: string }>(
      users.studentA,
      "select user_id from public.student_profiles order by user_id",
    );
    expect(visibleStudents.map(({ user_id }) => user_id)).toEqual([users.studentA]);
  });

  it("lets a parent read only linked children", async () => {
    const visibleStudents = await asUser<{ user_id: string }>(
      users.parentA,
      "select user_id from public.student_profiles order by user_id",
    );
    expect(visibleStudents.map(({ user_id }) => user_id)).toEqual([users.studentA]);
  });

  it("limits a teacher to students in actively assigned classes", async () => {
    const visibleStudents = await asUser<{ user_id: string }>(
      users.teacherA,
      "select user_id from public.student_profiles order by user_id",
    );
    const visibleClasses = await asUser<{ id: string }>(
      users.teacherA,
      "select id from public.classes order by id",
    );

    expect(visibleStudents.map(({ user_id }) => user_id)).toEqual([users.studentA]);
    expect(visibleClasses.map(({ id }) => id)).toEqual([classes.first]);
  });

  it("limits an admin to memberships and audit logs from their school", async () => {
    const visibleStudents = await asUser<{ user_id: string }>(
      users.adminA,
      "select user_id from public.student_profiles order by user_id",
    );
    const visibleAuditLogs = await asUser<{ action: string }>(
      users.adminA,
      "select action from public.audit_logs order by action",
    );

    expect(visibleStudents.map(({ user_id }) => user_id)).toEqual([users.studentA]);
    expect(visibleAuditLogs.map(({ action }) => action)).toEqual(["test.first"]);
  });

  it("allows direction to read across schools", async () => {
    const visibleStudents = await asUser<{ user_id: string }>(
      users.direction,
      "select user_id from public.student_profiles order by user_id",
    );
    expect(visibleStudents.map(({ user_id }) => user_id)).toEqual([
      users.studentA,
      users.studentB,
    ]);
  });

  it("removes teacher scope immediately when the account is suspended", async () => {
    await database.exec(`
      update public.profiles
      set status = 'suspended', suspension_reason = 'Security test suspension'
      where id = '${users.teacherA}'
    `);
    const visibleStudents = await asUser<{ user_id: string }>(
      users.teacherA,
      "select user_id from public.student_profiles order by user_id",
    );
    const visibleClasses = await asUser<{ id: string }>(
      users.teacherA,
      "select id from public.classes order by id",
    );
    expect(visibleStudents).toEqual([]);
    expect(visibleClasses).toEqual([]);
    await database.exec(`
      update public.profiles
      set status = 'active', suspension_reason = null
      where id = '${users.teacherA}'
    `);
  });

  it("denies client writes and trusted account provisioning RPCs", async () => {
    await expect(
      runAsUser(
        users.studentA,
        `update public.profiles set display_name = 'Changed' where id = '${users.studentA}'`,
      ),
    ).rejects.toThrow();

    await expect(
      runAsUser(
        users.adminA,
        `select public.provision_account_data(
          '${users.studentB}', 'new-user', 'New', 'User', array['student']::public.app_role[],
          '${schools.first}', '${users.adminA}', 'ar'
        )`,
      ),
    ).rejects.toThrow();
  });

  it("denies anonymous reads", async () => {
    await expect(
      runAsDatabaseRole("anon", "select id from public.profiles"),
    ).rejects.toThrow();
  });

  it("provisions account data transactionally through service_role", async () => {
    await database.exec(`
      insert into auth.users (id, email) values
        ('${provisionedUsers.student}', 'provisioned-student@example.test'),
        ('${provisionedUsers.forbiddenAdmin}', 'forbidden-admin@example.test')
    `);

    await runAsDatabaseRole(
      "service_role",
      `select public.provision_account_data(
        '${provisionedUsers.student}', 'student-new', 'New', 'Student',
        array['student']::public.app_role[], '${schools.first}', '${users.adminA}', 'ar'
      )`,
    );

    const profile = await database.query<{ status: string }>(`
      select status from public.profiles where id = '${provisionedUsers.student}'
    `);
    const alias = await database.query<{ normalized_alias: string }>(`
      select normalized_alias from private.login_aliases
      where user_id = '${provisionedUsers.student}'
    `);
    expect(profile.rows).toEqual([{ status: "pending" }]);
    expect(alias.rows).toEqual([{ normalized_alias: "student-new" }]);

    await expect(
      runAsDatabaseRole(
        "service_role",
        `select public.provision_account_data(
          '${provisionedUsers.forbiddenAdmin}', 'admin-new', 'New', 'Admin',
          array['admin']::public.app_role[], '${schools.first}', '${users.adminA}', 'ar'
        )`,
      ),
    ).rejects.toThrow(/privileged_role_forbidden/);
  });

  it("prevents school admins from changing out-of-scope or privileged accounts", async () => {
    await expect(
      runAsDatabaseRole(
        "service_role",
        `select public.set_account_status(
          '${users.studentB}', 'suspended', 'Out of scope test',
          '${users.adminA}', '${schools.first}'
        )`,
      ),
    ).rejects.toThrow(/target_outside_admin_school/);

    await expect(
      runAsDatabaseRole(
        "service_role",
        `select public.set_account_status(
          '${users.direction}', 'suspended', 'Privilege test',
          '${users.adminA}', '${schools.first}'
        )`,
      ),
    ).rejects.toThrow(/privileged_status_change_forbidden/);

    await runAsDatabaseRole(
      "service_role",
      `select public.set_account_status(
        '${users.studentB}', 'suspended', 'Direction security test',
        '${users.direction}', '${schools.second}'
      )`,
    );
    const suspended = await database.query<{
      status: string;
      suspension_reason: string | null;
    }>(`
      select status, suspension_reason from public.profiles
      where id = '${users.studentB}'
    `);
    expect(suspended.rows).toEqual([
      { status: "suspended", suspension_reason: "Direction security test" },
    ]);
  });

  it("keeps V1 migration mappings private from authenticated users", async () => {
    await expect(
      asUser(
        users.direction,
        "select source_name from private.legacy_account_links",
      ),
    ).rejects.toThrow();
  });

  it("lets one parent follow multiple linked children but no unrelated child", async () => {
    const studentC = "00000000-0000-4000-8000-000000000008";
    await database.exec(`
      insert into auth.users (id, email) values ('${studentC}', 'student-c@example.test');
      insert into public.profiles (id, display_name, first_name, last_name, status)
      values ('${studentC}', 'Student C', 'Student', 'C', 'active');
      insert into public.user_roles (user_id, role) values ('${studentC}', 'student');
      insert into public.school_memberships (school_id, user_id, status)
      values ('${schools.first}', '${studentC}', 'active');
      insert into public.student_profiles (user_id) values ('${studentC}');
      insert into public.family_relationships (parent_id, student_id, relationship)
      values ('${users.parentA}', '${studentC}', 'guardian');
      insert into public.student_surah_progress (student_id, surah_number, status, completion_percent)
      values
        ('${users.studentA}', 114, 'mastered', 100),
        ('${studentC}', 113, 'in_progress', 40),
        ('${users.studentB}', 112, 'mastered', 100);
    `);
    const familyRows = await asUser<{ student_id: string }>(users.parentA, "select student_id from public.student_surah_progress order by student_id");
    expect(familyRows.map(({ student_id }) => student_id)).toEqual([users.studentA, studentC]);
    const childRows = await asUser<{ student_id: string }>(users.studentA, "select student_id from public.student_surah_progress order by student_id");
    expect(childRows.map(({ student_id }) => student_id)).toEqual([users.studentA]);
    const teacherRows = await asUser<{ student_id: string }>(users.teacherA, "select student_id from public.student_surah_progress order by student_id");
    expect(teacherRows.map(({ student_id }) => student_id)).toEqual([users.studentA]);
  });

  it("imports V1 learning progress once while retaining the raw payload", async () => {
    const call = `select public.import_v1_learning_progress(
      '${users.studentA}', 'v1.progressions', 'fingerprint-a',
      '{"legacy":"kept"}'::jsonb,
      '[{"surah_number":111,"completed":true,"completion_percent":100,"highest_completed_step":4,"stars":12}]'::jsonb
    ) as imported`;
    const first = await runAsDatabaseRole("service_role", call);
    const second = await runAsDatabaseRole("service_role", call);
    expect(first.rows).toEqual([{ imported: true }]);
    expect(second.rows).toEqual([{ imported: false }]);
    const stored = await database.query<{ status: string; completion_percent: number }>(`select status, completion_percent from public.student_surah_progress where student_id = '${users.studentA}' and surah_number = 111`);
    expect(stored.rows).toEqual([{ status: "mastered", completion_percent: 100 }]);
  });

  it("records student practice and permits only own assignment workflow", async () => {
    const assignment = "50000000-0000-4000-8000-000000000001";
    await database.exec(`insert into public.assignments (id, school_id, student_id, teacher_id, title) values ('${assignment}', '${schools.first}', '${users.studentA}', '${users.teacherA}', 'Review')`);
    await runAsUser(users.studentA, "select public.record_quran_practice(114::smallint, 1::smallint, true)");
    await runAsUser(users.studentA, `select public.update_own_assignment('${assignment}', 'in_progress', null)`);
    await runAsUser(users.studentA, `select public.update_own_assignment('${assignment}', 'submitted', 'Done')`);
    const submission = await database.query<{ status: string; response: string }>(`select status, response from public.assignment_submissions where assignment_id = '${assignment}' and student_id = '${users.studentA}'`);
    expect(submission.rows).toEqual([{ status: "submitted", response: "Done" }]);
    await expect(runAsUser(users.studentA, `select public.update_own_assignment('${assignment}', 'in_progress', null)`)).rejects.toThrow(/assignment_status_cannot_regress/);
    await expect(runAsUser(users.studentA, `select public.update_own_assignment('${assignment}', 'corrected', null)`)).rejects.toThrow(/student_cannot_correct_assignment/);
    await expect(runAsUser(users.studentB, `select public.update_own_assignment('${assignment}', 'submitted', null)`)).rejects.toThrow();
  });

  it("keeps teacher absence and student-list controls scoped to the assigned class", async () => {
    await runAsUser(
      users.teacherA,
      `select public.teacher_record_student_absence('${users.studentA}', '${classes.first}', current_date)`,
    );

    const absences = await asUser<{ student_id: string; class_id: string }>(
      users.teacherA,
      "select student_id, class_id from public.teacher_quick_absences",
    );
    expect(absences).toEqual([{ student_id: users.studentA, class_id: classes.first }]);

    await runAsUser(
      users.teacherA,
      `select public.teacher_set_student_list_visibility('${users.studentA}', true)`,
    );
    const preferences = await asUser<{ student_id: string }>(
      users.teacherA,
      "select student_id from public.teacher_student_list_preferences",
    );
    expect(preferences).toEqual([{ student_id: users.studentA }]);

    await expect(
      runAsUser(
        users.teacherB,
        `select public.teacher_record_student_absence('${users.studentA}', '${classes.first}', current_date)`,
      ),
    ).rejects.toThrow(/student_not_accessible/);

    expect(
      await asUser<{ student_id: string }>(
        users.teacherB,
        "select student_id from public.teacher_student_list_preferences",
      ),
    ).toEqual([]);

    await runAsUser(
      users.teacherA,
      `select public.teacher_set_student_list_visibility('${users.studentA}', false)`,
    );
    expect(
      await asUser<{ student_id: string }>(
        users.teacherA,
        "select student_id from public.teacher_student_list_preferences",
      ),
    ).toEqual([]);
  });

  it("stores compact homework and follow-up only for active assigned students", async () => {
    await runAsUser(users.teacherA, `select public.teacher_assign_freeform_work(array['${users.studentA}']::uuid[], 'حفظ سورة النبأ من الآية 1 إلى الآية 15', current_date + 7)`);
    const homework = await asUser<{ instructions: string; due_at: string }>(users.studentA, `select instructions,due_at::date::text from public.assignments where student_id = '${users.studentA}' order by created_at desc limit 1`);
    expect(homework).toEqual([{ instructions: "حفظ سورة النبأ من الآية 1 إلى الآية 15", due_at: expect.any(String) }]);
    await expect(runAsUser(users.teacherB, `select public.teacher_assign_freeform_work(array['${users.studentA}']::uuid[], 'غير مسموح', current_date + 1)`)).rejects.toThrow(/student_not_accessible/);

    for (const followUpType of ["reading", "memorization", "review"]) {
      await runAsUser(users.teacherA, `select public.teacher_record_compact_follow_up('${users.studentA}', '${followUpType}', 114::smallint, 1::smallint, 6::smallint, 18.5, 'very_good'::public.recitation_appreciation, 'متابعة اختبار')`);
    }
    const followUp = await asUser<{ follow_up_type: string; score: string; appreciation: string }>(users.studentA, `select follow_up_type,score::text,appreciation::text from public.teacher_recitations where student_id = '${users.studentA}' and score is not null order by recorded_at,follow_up_type`);
    expect(followUp.map(({ follow_up_type, score, appreciation }) => ({ follow_up_type, score, appreciation }))).toEqual(expect.arrayContaining([
      { follow_up_type: "reading", score: "18.50", appreciation: "very_good" },
      { follow_up_type: "memorization", score: "18.50", appreciation: "very_good" },
      { follow_up_type: "review", score: "18.50", appreciation: "very_good" },
    ]));
    await expect(runAsUser(users.teacherA, `select public.teacher_record_compact_follow_up('${users.studentA}', 'reading', 114::smallint, 1::smallint, 7::smallint, 18, 'good'::public.recitation_appreciation, null)`)).rejects.toThrow(/invalid_recitation_range/);

    await database.exec(`update public.profiles set status = 'archived', archived_at = now(), deleted_at = now() where id = '${users.studentA}'`);
    await expect(runAsUser(users.teacherA, `select public.teacher_assign_freeform_work(array['${users.studentA}']::uuid[], 'لا يجب إرساله', current_date + 1)`)).rejects.toThrow(/student_not_accessible/);
    await database.exec(`update public.profiles set status = 'active', archived_at = null, deleted_at = null where id = '${users.studentA}'`);
  });

  it("runs the complete teacher session workflow without crossing class boundaries", async () => {
    const course = "60000000-0000-4000-8000-000000000001";
    await database.exec(`
      insert into public.course_sessions (id, class_id, teacher_id, starts_at, ends_at, title)
      values ('${course}', '${classes.first}', '${users.teacherA}', now(), now() + interval '90 minutes', 'Quran session');
    `);

    await expect(
      asUser(users.teacherB, `select public.teacher_start_session('${course}')`),
    ).rejects.toThrow(/course_session_not_accessible/);

    const started = await asUser<{ run_id: string }>(
      users.teacherA,
      `select public.teacher_start_session('${course}') as run_id`,
    );
    const runId = started[0]?.run_id;
    expect(runId).toBeTruthy();

    await expect(runAsUser(
      users.teacherA,
      `select public.teacher_save_attendance(
        '${runId}',
        '[{"student_id":"${users.studentA}","status":"late","minutes_late":7}]'::jsonb
      )`,
    )).rejects.toThrow(/permission denied/);
    // Preserve the legacy report contract with an inherited attendance fixture;
    // authenticated callers must now use the transactional register exclusively.
    await database.exec(`update public.teacher_session_students set attendance='late',minutes_late=7,attendance_recorded=true
      where run_id='${runId}' and student_id='${users.studentA}';
      insert into public.attendance_records(session_id,student_id,status,minutes_late,recorded_by)
      values('${course}','${users.studentA}','late',7,'${users.teacherA}');`);
    await expect(
      runAsUser(
        users.teacherA,
        `select public.teacher_record_student_work(
          '${runId}', '${users.studentB}', 114::smallint, 1::smallint, 6::smallint,
          'good'::public.recitation_appreciation, '', 'good'::public.session_behavior_status,
          '[]'::jsonb, false, 114::smallint, 1::smallint, 6::smallint, false, null
        )`,
      ),
    ).rejects.toThrow(/student_not_in_session_class/);

    await runAsUser(
      users.teacherA,
      `select public.teacher_record_student_work(
        '${runId}', '${users.studentA}', 114::smallint, 1::smallint, 6::smallint,
        'very_good'::public.recitation_appreciation, 'Stable work', 'good'::public.session_behavior_status,
        '["review"]'::jsonb, true, 113::smallint, 1::smallint, 5::smallint,
        true, now() + interval '7 days'
      )`,
    );

    const report = await asUser<{ report_id: string }>(
      users.teacherA,
      `select public.teacher_open_session_report('${runId}') as report_id`,
    );
    const reportId = report[0]?.report_id;
    await runAsUser(
      users.teacherA,
      `select public.teacher_submit_session_report(
        '${reportId}', 'completed'::public.session_program_status,
        'good'::public.session_behavior_status, '["review"]'::jsonb,
        '["${users.studentA}"]'::jsonb, false, '', 'ready'::public.equipment_status, '', 'Completed'
      )`,
    );

    const attendance = await asUser<{ status: string; minutes_late: number }>(
      users.studentA,
      `select status, minutes_late from public.attendance_records where session_id = '${course}'`,
    );
    expect(attendance).toEqual([{ status: "late", minutes_late: 7 }]);
    const ownRecitations = await asUser<{ surah_number: number }>(
      users.studentA,
      "select surah_number from public.teacher_recitations where run_id is not null",
    );
    expect(ownRecitations).toEqual([{ surah_number: 114 }]);
    const followUp = await asUser<{ surah_number: number; teacher_name: string; class_name: string }>(
      users.studentA,
      "select surah_number,teacher_name,class_name from public.get_own_teacher_follow_up()",
    );
    expect(followUp).toEqual(expect.arrayContaining([{ surah_number: 114, teacher_name: "Teacher A", class_name: "Class A" }]));
    const foreignReports = await asUser<{ id: string }>(users.teacherB, "select id from public.teacher_session_reports");
    expect(foreignReports).toEqual([]);
    const adminReports = await asUser<{ status: string }>(users.adminA, `select status from public.teacher_session_reports where id = '${reportId}'`);
    expect(adminReports).toEqual([{ status: "submitted" }]);

    const createdRequest = await asUser<{ request_id: string }>(
      users.teacherA,
      "select public.teacher_create_request('equipment'::public.teacher_request_kind, 'Need material', 'A replacement is needed', null, null) as request_id",
    );
    const visibleRequests = await asUser<{ title: string }>(users.adminA, "select title from public.teacher_requests");
    expect(visibleRequests).toEqual([{ title: "Need material" }]);
    await runAsUser(
      users.adminA,
      `select public.admin_review_teacher_request('${createdRequest[0]?.request_id}', 'approved'::public.workflow_status, 'Approved')`,
    );
    const reviewed = await asUser<{ status: string; admin_response: string }>(users.teacherA, "select status, admin_response from public.teacher_requests");
    expect(reviewed).toEqual([{ status: "approved", admin_response: "Approved" }]);

    const cancellable = await asUser<{ request_id: string }>(
      users.teacherA,
      "select public.teacher_create_request('general'::public.teacher_request_kind, 'Second request', '', null, null) as request_id",
    );
    await runAsUser(users.teacherA, `select public.teacher_cancel_request('${cancellable[0]?.request_id}')`);
    const cancelled = await asUser<{ status: string }>(users.teacherA, `select status from public.teacher_requests where id = '${cancellable[0]?.request_id}'`);
    expect(cancelled).toEqual([{ status: "cancelled" }]);
  });

  it("isolates Command records by school and audits administrative actions", async () => {
    const taskA = "70000000-0000-4000-8000-000000000001";
    const taskB = "70000000-0000-4000-8000-000000000002";
    await database.exec(`
      insert into public.admin_tasks (id, school_id, kind, title, reason)
      values
        ('${taskA}', '${schools.first}', 'report', 'First task', 'First school'),
        ('${taskB}', '${schools.second}', 'report', 'Second task', 'Second school');
    `);
    const adminTasks = await asUser<{ id: string }>(users.adminA, "select id from public.admin_tasks order by id");
    expect(adminTasks).toEqual([{ id: taskA }]);
    await runAsUser(users.adminA, `select public.admin_resolve_task('${taskA}', 'done'::public.admin_task_status)`);
    await expect(runAsUser(users.adminA, `select public.admin_resolve_task('${taskB}', 'done'::public.admin_task_status)`)).rejects.toThrow(/task_not_accessible/);
    const taskAudit = await asUser<{ action: string }>(users.adminA, "select action from public.audit_logs where action = 'admin.task_status_changed'");
    expect(taskAudit).toEqual([{ action: "admin.task_status_changed" }]);

    await runAsUser(users.adminA, `select public.admin_create_incident('${users.studentA}', null, 'attendance', 2::smallint, 'Repeated absence')`);
    await expect(runAsUser(users.adminA, `select public.admin_create_incident('${users.studentB}', null, 'attendance', 2::smallint, 'Out of scope')`)).rejects.toThrow(/incident_scope_denied/);
    await runAsUser(users.adminA, `select public.admin_create_command_record('room', '{"name":"Room A","capacity":"20"}'::jsonb)`);
    const rooms = await asUser<{ name: string }>(users.adminA, "select name from public.school_rooms");
    expect(rooms).toEqual([{ name: "Room A" }]);
    await expect(runAsUser(users.adminA, `select public.admin_create_command_record('salary', '{"teacher_id":"${users.teacherB}","period_month":"2026-08-01","gross":"1000","deductions":"0"}'::jsonb)`)).rejects.toThrow(/teacher_scope_denied/);
  });

  it("allows privileged administration mutations after role-based authentication", async () => {
    const task = "70000000-0000-4000-8000-000000000009";
    await database.exec(`insert into public.admin_tasks (id, school_id, kind, title, reason) values ('${task}', '${schools.first}', 'security', 'MFA test', 'Test')`);
    await runAsUserAtAal1(users.adminA, `select public.admin_resolve_task('${task}', 'done')`);
    const state = await database.query<{ status: string }>(`select status from public.admin_tasks where id = '${task}'`);
    expect(state.rows).toEqual([{ status: "done" }]);
  });

  it("keeps one primary teacher per class and derives students from the class", async () => {
    await database.exec(`
      insert into public.school_memberships (school_id,user_id,status)
      values ('${schools.first}','${users.teacherB}','active')
      on conflict (school_id,user_id) do update set status='active';
    `);
    await runAsUser(users.adminA, `select public.admin_set_teacher_classes('${users.teacherB}', array['${classes.first}'::uuid])`);
    const teachers = await database.query<{ teacher_id: string; assignment_kind: string }>(`
      select teacher_id,assignment_kind from public.class_teacher_assignments
      where class_id='${classes.first}' and status='active' order by teacher_id
    `);
    expect(teachers.rows.filter((row) => row.assignment_kind === "primary")).toHaveLength(1);
    expect(teachers.rows).toContainEqual({ teacher_id: users.teacherB, assignment_kind: "assistant" });
    await runAsUser(users.adminA, `select public.admin_set_student_relations('${users.studentA}','${classes.first}',array['${users.teacherB}'::uuid])`);
    const studentClass = await database.query<{ class_id: string }>(`
      select class_id from public.class_enrollments where student_id='${users.studentA}' and status='active'
    `);
    expect(studentClass.rows).toEqual([{ class_id: classes.first }]);
    await database.exec(`
      delete from public.class_teacher_assignments where class_id='${classes.first}' and teacher_id='${users.teacherB}';
      update public.class_teacher_assignments set status='active', ended_at=null, assignment_kind='primary'
      where class_id='${classes.second}' and teacher_id='${users.teacherB}';
      delete from public.school_memberships where school_id='${schools.first}' and user_id='${users.teacherB}';
    `);
  });

  it("enforces permissions, feature flags, and diagnostics without exposing them to suspended users", async () => {
    const teacherPermission = await asUser<{ allowed: boolean }>(users.teacherA, "select public.has_permission('teacher.write.attendance') as allowed");
    expect(teacherPermission).toEqual([{ allowed: true }]);
    const studentPermission = await asUser<{ allowed: boolean }>(users.studentA, "select public.has_permission('admin.manage.payroll') as allowed");
    expect(studentPermission).toEqual([{ allowed: false }]);
    const feature = await asUser<{ enabled: boolean }>(users.studentA, "select public.is_feature_enabled('offline_mutations_v3') as enabled");
    expect(feature).toEqual([{ enabled: true }]);
    await expect(asUser(users.adminA, "select public.system_diagnostics()" )).rejects.toThrow(/diagnostics_forbidden/);
    const diagnostics = await asUser<{ value: { schema_version: string } }>(users.direction, "select public.system_diagnostics() as value");
    expect(diagnostics[0]?.value.schema_version).toBe("202608310006");
    const mutationId = "91000000-0000-4000-8000-000000000001";
    const claimed = await asUser<{ state: string }>(users.studentA, `select public.claim_offline_mutation('${mutationId}', 'quran.practice') as state`);
    expect(claimed).toEqual([{ state: "claimed" }]);
    await runAsUser(users.studentA, `select public.finish_offline_mutation('${mutationId}', true, null)`);
    const repeated = await asUser<{ state: string }>(users.studentA, `select public.claim_offline_mutation('${mutationId}', 'quran.practice') as state`);
    expect(repeated).toEqual([{ state: "completed" }]);
    await database.exec(`update public.profiles set status = 'suspended', suspension_reason = 'test' where id = '${users.teacherA}'`);
    const suspended = await asUser<{ allowed: boolean }>(users.teacherA, "select public.has_permission('teacher.write.attendance') as allowed");
    expect(suspended).toEqual([{ allowed: false }]);
    await database.exec(`update public.profiles set status = 'active', suspension_reason = null where id = '${users.teacherA}'`);
  });

  it("limits messaging to real school relationships and keeps conversations private", async () => {
    const allowed = await asUser<{ allowed: boolean }>(users.studentA, `select public.can_message_user('${users.teacherA}') as allowed`);
    expect(allowed).toEqual([{ allowed: true }]);
    const denied = await asUser<{ allowed: boolean }>(users.studentA, `select public.can_message_user('${users.teacherB}') as allowed`);
    expect(denied).toEqual([{ allowed: false }]);
    const administrationAllowed = await asUser<{ allowed: boolean }>(users.studentA, `select public.can_message_user('${users.direction}') as allowed`);
    expect(administrationAllowed).toEqual([{ allowed: true }]);
    const parentAllowed = await asUser<{ allowed: boolean }>(users.parentA, `select public.can_message_user('${users.teacherA}') as allowed`);
    expect(parentAllowed).toEqual([{ allowed: true }]);

    const created = await asUser<{ id: string }>(users.studentA, `select public.create_direct_conversation('${users.teacherA}', 'Follow-up') as id`);
    const conversationId = created[0]?.id;
    const clientId = "80000000-0000-4000-8000-000000000001";
    const first = await asUser<{ id: number }>(users.studentA, `select public.send_conversation_message('${conversationId}', 'Hello teacher', '${clientId}') as id`);
    const repeated = await asUser<{ id: number }>(users.studentA, `select public.send_conversation_message('${conversationId}', 'Hello teacher', '${clientId}') as id`);
    expect(repeated).toEqual(first);
    const teacherMessages = await asUser<{ body: string }>(users.teacherA, "select body from public.conversation_messages");
    expect(teacherMessages).toEqual([]);
    const parentMessages = await asUser<{ body: string }>(users.parentA, "select body from public.conversation_messages");
    expect(parentMessages).toEqual([]);
    const otherSchoolMessages = await asUser<{ body: string }>(users.teacherB, "select body from public.conversation_messages");
    expect(otherSchoolMessages).toEqual([]);
    const teacherCanContactDirection = await asUser<{ allowed: boolean }>(users.teacherA, `select public.can_message_user('${users.direction}') as allowed`);
    expect(teacherCanContactDirection).toEqual([{ allowed: true }]);
    const teacherCannotContactStudent = await asUser<{ allowed: boolean }>(users.teacherA, `select public.can_message_user('${users.studentA}') as allowed`);
    expect(teacherCannotContactStudent).toEqual([{ allowed: false }]);
    const adminConversation = await asUser<{ id: string }>(users.teacherA, `select public.create_direct_conversation('${users.direction}', 'Administration') as id`);
    await asUser(users.teacherA, `select public.send_conversation_message('${adminConversation[0]?.id}', 'Administrative message', '80000000-0000-4000-8000-000000000002')`);
    const directionMessages = await asUser<{ body: string }>(users.direction, `select body from public.conversation_messages where conversation_id = '${adminConversation[0]?.id}'`);
    expect(directionMessages).toEqual([{ body: "Administrative message" }]);
    await expect(asUser(users.studentA, `select public.create_direct_conversation('${users.teacherB}', 'Denied')`)).rejects.toThrow(/messaging_relationship_denied/);
  });

  it("creates idempotent requests with scoped workflow history and notifications", async () => {
    const clientId = "90000000-0000-4000-8000-000000000001";
    const sql = `select public.create_service_request('technical_problem', 'Audio problem', 'No sound', 'high', '${clientId}') as id`;
    const first = await asUser<{ id: string }>(users.studentA, sql);
    const second = await asUser<{ id: string }>(users.studentA, sql);
    expect(second).toEqual(first);
    const requestId = first[0]?.id;
    const adminRows = await asUser<{ reference: string }>(users.adminA, `select reference from public.service_requests where id = '${requestId}'`);
    expect(adminRows[0]?.reference).toMatch(/^REQ-\d{4}-\d{6}$/u);
    const foreignRows = await asUser<{ id: string }>(users.teacherB, "select id from public.service_requests");
    expect(foreignRows).toEqual([]);
    await runAsUser(users.adminA, `select public.update_service_request('${requestId}', 'in_progress', 'Checking', '${users.adminA}')`);
    const events = await asUser<{ event_kind: string }>(users.studentA, `select event_kind from public.service_request_events where request_id = '${requestId}' order by id`);
    expect(events).toEqual([{ event_kind: "created" }, { event_kind: "status_changed" }]);
    const notifications = await asUser<{ category: string }>(users.studentA, "select category from public.user_notifications where category = 'request'");
    expect(notifications).toEqual([{ category: "request" }]);
    const audit = await asUser<{ action: string }>(users.adminA, `select action from public.audit_logs where entity_id = '${requestId}' order by id`);
    expect(audit).toEqual([{ action: "service_request.created" }, { action: "service_request.status_changed" }]);
  });

  it("shares one normalized contact safely across legitimate linked accounts", async () => {
    const saveParent = `select public.save_user_contact('${users.parentA}', 'phone', '+212612345678', '06 12 34 56 78', 'MA', 'parent', true, true, false, true, false, 'father')`;
    const saveStudent = `select public.save_user_contact('${users.studentA}', 'phone', '+212612345678', '06 12 34 56 78', 'MA', 'parent', true, true, false, true, false, 'father')`;
    await runAsUser(users.parentA, saveParent);
    await runAsUser(users.studentA, saveStudent);
    const points = await database.query<{ count: number }>("select count(*)::integer as count from public.contact_points where normalized_value = '+212612345678'");
    expect(points.rows).toEqual([{ count: 1 }]);
    const studentContacts = await asUser<{ masked_value: string }>(users.studentA, "select masked_value from public.list_my_contacts()");
    expect(studentContacts).toEqual([{ masked_value: "+21261****678" }]);
    const teacherLinks = await asUser<{ id: string }>(users.teacherA, "select id from public.user_contact_links");
    expect(teacherLinks).toEqual([]);
    const rawStudentPoints = await asUser<{ normalized_value: string }>(users.studentA, "select normalized_value from public.contact_points");
    expect(rawStudentPoints).toEqual([]);
    await expect(runAsUser(users.parentA, `select public.save_user_contact('${users.parentA}', 'phone', '0612345678', '0612345678', 'MA', 'personal')`)).rejects.toThrow(/invalid_contact_value/);
  });

  it("verifies contacts with expiring one-time challenges hidden from users", async () => {
    const link = await database.query<{ id: string }>(`select id from public.user_contact_links where user_id = '${users.parentA}' limit 1`);
    const digest = "a".repeat(64);
    const created = await runAsDatabaseRole("service_role", `select * from public.create_contact_verification_challenge('${users.parentA}', '${link.rows[0]?.id}', '${digest}')`);
    expect(created.rows).toHaveLength(1);
    await expect(runAsDatabaseRole("service_role", `select * from public.create_contact_verification_challenge('${users.parentA}', '${link.rows[0]?.id}', '${"c".repeat(64)}')`)).rejects.toThrow(/otp_rate_limited/u);
    await expect(asUser<{ id: string }>(users.parentA, "select id from public.contact_verification_challenges")).rejects.toThrow(/permission denied/u);
    const wrong = await runAsDatabaseRole("service_role", `select public.verify_contact_verification_challenge('${users.parentA}', '${link.rows[0]?.id}', '${"b".repeat(64)}') as verified`);
    expect(wrong.rows).toEqual([{ verified: false }]);
    const correct = await runAsDatabaseRole("service_role", `select public.verify_contact_verification_challenge('${users.parentA}', '${link.rows[0]?.id}', '${digest}') as verified`);
    expect(correct.rows).toEqual([{ verified: true }]);
    const contact = await database.query<{ verification_status: string }>(`select verification_status from public.contact_points c join public.user_contact_links l on l.contact_point_id = c.id where l.id = '${link.rows[0]?.id}'`);
    expect(contact.rows).toEqual([{ verification_status: "verified" }]);
  });

  it("registers a push endpoint only for its authenticated owner", async () => {
    await runAsUser(users.studentA, `select public.save_push_subscription('device-key-00000001','Phone','Android','Browser','https://push.example.test/subscription-a','${"p".repeat(40)}','auth-secret')`);
    const stored = await database.query("select endpoint, user_id from public.push_subscriptions where endpoint = 'https://push.example.test/subscription-a'");
    expect(stored.rows).toEqual([{ endpoint: "https://push.example.test/subscription-a", user_id: users.studentA }]);
    await expect(asUser<{ endpoint: string }>(users.teacherA, "select endpoint from public.push_subscriptions")).rejects.toThrow(/permission denied/u);
  });

  it("routes an absence to the student and guardian while deduplicating delivery", async () => {
    const contact = await database.query<{ id: string }>("select id from public.contact_points where normalized_value = '+212612345678'");
    await runAsUser(users.adminA, `select public.set_contact_verification('${contact.rows[0]?.id}', 'verified')`);
    await runAsUser(users.parentA, "select public.set_notification_channels('attendance', true, false, false, true, false, 'immediate', null, null)");
    await runAsUser(users.studentA, "select public.set_notification_channels('attendance', true, false, false, true, false, 'immediate', null, null)");
    const session = "92000000-0000-4000-8000-000000000001";
    const attendance = "92000000-0000-4000-8000-000000000002";
    await database.exec(`
      insert into public.course_sessions(id, class_id, teacher_id, starts_at, ends_at, title)
      values('${session}', '${classes.first}', '${users.teacherA}', now(), now() + interval '1 hour', 'Attendance notification');
      insert into public.attendance_records(id, session_id, student_id, status, recorded_by)
      values('${attendance}', '${session}', '${users.studentA}', 'absent', '${users.teacherA}');
    `);
    const recipients = await database.query<{ user_id: string }>(`select user_id from public.notification_recipients where event_id = (select id from public.notification_events where entity_id = '${attendance}') order by user_id`);
    expect(recipients.rows.map(({ user_id }) => user_id)).toEqual([users.studentA, users.parentA].sort());
    const inApp = await database.query<{ count: number }>(`select count(*)::integer as count from public.notification_deliveries where event_id = (select id from public.notification_events where entity_id = '${attendance}') and channel = 'in_app'`);
    expect(inApp.rows).toEqual([{ count: 2 }]);
    const sms = await database.query<{ count: number }>(`select count(*)::integer as count from public.notification_deliveries where event_id = (select id from public.notification_events where entity_id = '${attendance}') and channel = 'sms'`);
    expect(sms.rows).toEqual([{ count: 1 }]);
    await database.exec(`select public.route_notification_event((select id from public.notification_events where entity_id = '${attendance}'))`);
    const afterRepeat = await database.query<{ count: number }>(`select count(*)::integer as count from public.notification_deliveries where event_id = (select id from public.notification_events where entity_id = '${attendance}')`);
    expect(afterRepeat.rows).toEqual([{ count: 3 }]);
  });

  it("moves exhausted provider deliveries to the dead-letter queue", async () => {
    const delivery = await database.query<{ id: string }>("select id from public.notification_deliveries where channel = 'sms' limit 1");
    await database.exec(`update public.notification_deliveries set max_attempts = 1 where id = '${delivery.rows[0]?.id}'`);
    await runAsDatabaseRole("service_role", "select * from public.claim_notification_deliveries(10)");
    await runAsDatabaseRole("service_role", `select public.finish_notification_delivery('${delivery.rows[0]?.id}', false, 'test', null, 'TEMPORARY', 'provider unavailable')`);
    const state = await database.query<{ status: string }>(`select status from public.notification_deliveries where id = '${delivery.rows[0]?.id}'`);
    expect(state.rows).toEqual([{ status: "dead_letter" }]);
  });

  it("previews scoped campaigns and reserves urgent broadcasts for direction", async () => {
    const estimate = await asUser<{ total: number }>(users.adminA, `select public.estimate_notification_audience('${schools.first}', '{"type":"role","role":"student"}'::jsonb) as total`);
    expect(estimate).toEqual([{ total: 2 }]);
    await expect(asUser(users.adminA, `select public.create_notification_campaign('${schools.first}', 'Urgent', 'Test', '', '{"type":"all"}'::jsonb, '{in_app}'::public.notification_channel[], 'urgent')`)).rejects.toThrow(/urgent_broadcast_forbidden/);
    const campaign = await asUser<{ id: string }>(users.direction, `select public.create_notification_campaign('${schools.first}', 'Direction notice', 'Important information', '', '{"type":"users","user_ids":["${users.studentA}"]}'::jsonb, '{in_app}'::public.notification_channel[], 'urgent') as id`);
    const recipients = await database.query<{ user_id: string }>(`select nr.user_id from public.notification_recipients nr join public.notification_events ne on ne.id = nr.event_id where ne.entity_id = '${campaign[0]?.id}'`);
    expect(recipients.rows).toEqual([{ user_id: users.studentA }]);
  });

  it("records student payments and teacher salaries once in the shared ledger", async () => {
    await database.exec(`insert into public.student_digital_files(student_id,school_id,monthly_fee,updated_by) values('${users.studentA}','${schools.first}',80,'${users.adminA}')`);
    await runAsUser(users.adminA, `select public.admin_record_student_payment('${users.studentA}','2026-09-01',80,'2026-09-05','September')`);
    await runAsUser(users.adminA, `select public.admin_record_student_payment('${users.studentA}','2026-09-01',75,'2026-09-06','Corrected')`);
    const studentLedger = await database.query<{ count: number; amount: number }>(`select count(*)::integer count,max(amount)::integer amount from public.finance_transactions where source_type='student_payment' and student_id='${users.studentA}'`);
    expect(studentLedger.rows).toEqual([{ count: 1, amount: 75 }]);
    const ownPayment = await asUser<{ status: string; received_amount: number }>(users.studentA,"select status,received_amount::integer received_amount from public.student_payments");
    expect(ownPayment).toEqual([{ status: "partial", received_amount: 75 }]);
    await runAsUser(users.adminA, `select public.admin_record_teacher_salary('${users.teacherA}','2026-09-01',1800,'2026-09-05','September')`);
    await runAsUser(users.adminA, `select public.admin_record_teacher_salary('${users.teacherA}','2026-09-01',1750,'2026-09-06','Corrected')`);
    const salaryLedger = await database.query<{ count: number; amount: number }>(`select count(*)::integer count,max(amount)::integer amount from public.finance_transactions where source_type='teacher_salary' and teacher_id='${users.teacherA}'`);
    expect(salaryLedger.rows).toEqual([{ count: 1, amount: 1750 }]);
  });

  it("applies only an administrator-confirmed sibling rank to future student fees", async () => {
    await database.exec(`
      insert into public.student_digital_files(student_id,school_id,monthly_fee,updated_by)
      values('${users.studentA}','${schools.first}',100,'${users.adminA}')
      on conflict(student_id) do update set monthly_fee=excluded.monthly_fee,financial_sibling_rank=null;
    `);
    await runAsUser(users.adminA, `select public.admin_set_student_financial_sibling_rank('${users.studentA}',3::smallint)`);
    const reduced = await database.query<{ rank: number; fee: number }>(`
      select financial_sibling_rank::integer rank,monthly_fee::integer fee
      from public.student_digital_files where student_id='${users.studentA}'
    `);
    expect(reduced.rows).toEqual([{ rank: 3, fee: 50 }]);
    await runAsUser(users.adminA, `select public.admin_set_student_financial_sibling_rank('${users.studentA}',1::smallint)`);
    const standard = await database.query<{ rank: number; fee: number }>(`
      select financial_sibling_rank::integer rank,monthly_fee::integer fee
      from public.student_digital_files where student_id='${users.studentA}'
    `);
    expect(standard.rows).toEqual([{ rank: 1, fee: 100 }]);
  });

  it("requires and records an exact manual salary allocation for a multi-class teacher", async () => {
    const additionalClass = "20000000-0000-4000-8000-000000000005";
    await database.exec(`
      insert into public.classes(id,school_id,name,status)
      values('${additionalClass}','${schools.first}','Salary allocation class','active');
      insert into public.class_teacher_assignments(class_id,teacher_id,status)
      values('${additionalClass}','${users.teacherA}','active');
    `);
    await expect(runAsUser(users.adminA, `
      select public.admin_record_teacher_salary_with_allocations('${users.teacherA}','2026-10-01',1000,'2026-10-05','October',null)
    `)).rejects.toThrow(/salary_allocation_required/);
    await runAsUser(users.adminA, `
      select public.admin_record_teacher_salary_with_allocations(
        '${users.teacherA}','2026-10-01',1000,'2026-10-05','October',
        '[{"classId":"${classes.first}","amount":700},{"classId":"${additionalClass}","amount":300}]'::jsonb
      )
    `);
    const allocations = await database.query<{ class_id: string; amount: number }>(`
      select a.class_id,a.amount::numeric::float8 amount
      from public.finance_class_allocations a
      join public.finance_transactions t on t.id=a.transaction_id
      where t.teacher_id='${users.teacherA}' and t.occurred_on='2026-10-05'
      order by a.class_id
    `);
    expect(allocations.rows).toEqual([
      { class_id: classes.first, amount: 700 },
      { class_id: additionalClass, amount: 300 },
    ]);
  });

  it("records idempotent manual finance, preserves reversals, and scopes recurring charges", async () => {
    const manualKey = "93000000-0000-4000-8000-000000000001";
    const manualSql = `select public.admin_record_manual_finance('${schools.first}','income','donation',250,'2026-11-01','Donation','${classes.first}','cash','direct','${manualKey}') as id`;
    const first = await asUser<{ id: string }>(users.adminA, manualSql);
    const repeated = await asUser<{ id: string }>(users.adminA, manualSql);
    expect(repeated).toEqual(first);
    const single = await database.query<{ count: number }>(`select count(*)::integer count from public.finance_transactions where idempotency_key='${manualKey}'`);
    expect(single.rows).toEqual([{ count: 1 }]);

    const reversalKey = "93000000-0000-4000-8000-000000000002";
    await runAsUser(users.adminA, `select public.admin_reverse_manual_finance('${first[0]?.id}','Input correction','${reversalKey}')`);
    const net = await database.query<{ total: number }>(`select coalesce(sum(case when direction='income' then amount else -amount end),0)::integer total from public.finance_transactions where id='${first[0]?.id}' or reversed_transaction_id='${first[0]?.id}'`);
    expect(net.rows).toEqual([{ total: 0 }]);
    await expect(runAsUser(users.adminA, `select public.admin_reverse_manual_finance('${first[0]?.id}','Again','93000000-0000-4000-8000-000000000003')`)).rejects.toThrow(/transaction_not_reversible/);

    const charge = await asUser<{ id: string }>(users.adminA, `select public.admin_save_recurring_charge('${schools.first}',null::uuid,'Rent','rent',1200::numeric,5::smallint,null::uuid,'common','2026-01-01'::date,null::date,true) as id`);
    const paymentKey = "93000000-0000-4000-8000-000000000004";
    await runAsUser(users.adminA, `select public.admin_pay_recurring_charge('${charge[0]?.id}','2026-11-01','2026-11-05','${paymentKey}')`);
    await runAsUser(users.adminA, `select public.admin_pay_recurring_charge('${charge[0]?.id}','2026-11-01','2026-11-06','93000000-0000-4000-8000-000000000005')`);
    const oneCharge = await database.query<{ count: number }>(`select count(*)::integer count from public.finance_transactions where reference_code='recurring:${charge[0]?.id}:2026-11-01'`);
    expect(oneCharge.rows).toEqual([{ count: 1 }]);
    expect(await asUser<{ id: string }>(users.studentA, "select id from public.recurring_charges")).toEqual([]);
    expect(await asUser<{ id: string }>(users.teacherA, "select id from public.finance_class_allocations")).toEqual([]);
  });

  it("assigns future student payment ledger entries to the official active class", async () => {
    await runAsUser(users.adminA, `select public.admin_record_student_payment('${users.studentA}','2026-12-01',80,'2026-12-03','December')`);
    const ledger = await database.query<{ class_id: string; allocation_kind: string }>(`select class_id,allocation_kind from public.finance_transactions where student_id='${users.studentA}' and occurred_on='2026-12-03'`);
    expect(ledger.rows).toEqual([{ class_id: classes.first, allocation_kind: "direct" }]);
  });

  it("splits a future common expense equally and preserves every centime", async () => {
    const thirdClass = "20000000-0000-4000-8000-000000000004";
    await database.exec(`insert into public.classes(id,school_id,name,status) values('${thirdClass}','${schools.first}','Third class','active')`);
    const activeClasses = await database.query<{ count: number }>(`select count(*)::integer count from public.classes where school_id='${schools.first}' and status='active'`);
    const transaction = await asUser<{ id: string }>(users.adminA, `select public.admin_record_manual_finance('${schools.first}','expense','rent',100.01,'2026-12-10','Common rent',null,'bank','common','94000000-0000-4000-8000-000000000001') as id`);
    const allocations = await database.query<{ amount: number }>(`select amount::numeric::float8 amount from public.finance_class_allocations where transaction_id='${transaction[0]?.id}' order by class_id`);
    expect(allocations.rows).toHaveLength(activeClasses.rows[0]?.count ?? 0);
    expect(allocations.rows.reduce((sum, allocation) => sum + allocation.amount, 0)).toBeCloseTo(100.01, 2);
    const allocationSpreadInCentimes = Math.round(
      (Math.max(...allocations.rows.map((allocation) => allocation.amount))
        - Math.min(...allocations.rows.map((allocation) => allocation.amount))) * 100,
    );
    expect(allocationSpreadInCentimes).toBeLessThanOrEqual(1);
  });

  it("accepts a zero fee as an exemption without creating fake revenue", async () => {
    await database.exec(`update public.student_digital_files set monthly_fee=0,payment_required=false where student_id='${users.studentA}'`);
    await runAsUser(users.adminA, `select public.admin_record_student_payment('${users.studentA}','2026-10-01',0,'2026-10-01','Exempt')`);
    const payment = await database.query<{ status: string }>(`select status from public.student_payments where student_id='${users.studentA}' and period_month='2026-10-01'`);
    expect(payment.rows).toEqual([{ status: "exempt" }]);
    const ledger = await database.query<{ count: number }>(`select count(*)::integer count from public.finance_transactions where student_id='${users.studentA}' and occurred_on='2026-10-01'`);
    expect(ledger.rows).toEqual([{ count: 0 }]);
  });

  it("enforces class capacity while preserving a legitimate existing enrollment", async () => {
    await database.exec(`update public.classes set capacity=1 where id='${classes.first}'`);
    await runAsUser(users.adminA, `select public.admin_set_student_relations('${users.studentA}','${classes.first}','{${users.teacherA}}'::uuid[])`);
    await database.exec(`
      insert into public.school_memberships(school_id,user_id,status)
      values('${schools.first}','${users.studentB}','active')
      on conflict(school_id,user_id) do update set status='active',ended_at=null;
    `);
    await expect(runAsUser(users.adminA, `select public.admin_set_student_relations('${users.studentB}','${classes.first}','{${users.teacherA}}'::uuid[])`))
      .rejects.toThrow(/class_capacity_exceeded/);
    const enrollment = await database.query<{ count: number }>(`select count(*)::integer count from public.class_enrollments where class_id='${classes.first}' and status='active'`);
    expect(enrollment.rows).toEqual([{ count: 1 }]);
    await database.exec(`update public.classes set capacity=null where id='${classes.first}'`);
  });

  it("transfers a scoped group atomically and refuses an out-of-school enrollment", async () => {
    const destination = "20000000-0000-4000-8000-000000000003";
    await database.exec(`insert into public.classes(id,school_id,name,capacity) values('${destination}','${schools.first}','Class transfer',2)`);
    const moved = await asUser<{ admin_bulk_transfer_students: number }>(
      users.adminA,
      `select public.admin_bulk_transfer_students(array['${users.studentA}']::uuid[], '${destination}')`,
    );
    expect(moved).toEqual([{ admin_bulk_transfer_students: 1 }]);
    const enrollment = await database.query<{ class_id: string; status: string }>(`select class_id,status from public.class_enrollments where student_id='${users.studentA}' and status='active'`);
    expect(enrollment.rows).toEqual([{ class_id: destination, status: "active" }]);
    const audit = await database.query<{ count: number }>(`select count(*)::integer count from public.audit_logs where action='admin.students_bulk_transferred' and entity_id='${destination}'`);
    expect(audit.rows).toEqual([{ count: 1 }]);

    await database.exec(`insert into public.school_memberships(school_id,user_id,status) values('${schools.first}','${users.studentB}','active') on conflict(school_id,user_id) do update set status='active',ended_at=null`);
    await expect(
      runAsUser(users.adminA, `select public.admin_bulk_transfer_students(array['${users.studentB}']::uuid[], '${destination}')`),
    ).rejects.toThrow(/student_scope_denied/);
  });

  it("blocks class archiving until active students have been resolved and restores an empty archive", async () => {
    const destination = "20000000-0000-4000-8000-000000000003";
    await expect(runAsUser(users.adminA, `select public.admin_save_class(jsonb_build_object('id','${destination}','name','Class transfer','level','','capacity','2','teacher_id','${users.teacherA}','student_ids',jsonb_build_array('${users.studentA}'),'status','archived','schedule_text','','schedule','[]'::jsonb))`)).rejects.toThrow(/class_has_active_students/);
    await database.exec(`update public.class_enrollments set status='withdrawn',ended_at=now() where class_id='${destination}' and status='active'; update public.classes set status='archived' where id='${destination}'`);
    await runAsUser(users.adminA, `select public.admin_restore_class('${destination}')`);
    const restored = await database.query<{ status: string }>(`select status from public.classes where id='${destination}'`);
    expect(restored.rows).toEqual([{ status: "active" }]);
  });

  it("keeps optional administration modules persistent and direction-controlled", async () => {
    await expect(runAsUser(users.adminA, "select public.admin_set_module_enabled('admin_monitoring',false)")).rejects.toThrow(/direction_required/);
    await runAsUser(users.direction, "select public.admin_set_module_enabled('admin_monitoring',false)");
    expect(await asUser<{ is_feature_enabled: boolean }>(users.direction, "select public.is_feature_enabled('admin_monitoring')")).toEqual([{ is_feature_enabled: false }]);
    await runAsUser(users.direction, "select public.admin_set_module_enabled('admin_monitoring',true)");
    const audit = await database.query<{ count: number }>("select count(*)::integer count from public.audit_logs where action='admin.module_updated'");
    expect(audit.rows).toEqual([{ count: 2 }]);
  });

  it("keeps audit logs append-only and strips nested secrets", async () => {
    await database.exec(`insert into public.audit_logs(actor_id,school_id,action,entity_type,metadata)
      values('${users.adminA}','${schools.first}','test.sanitized','test','{"password":"hidden","nested":{"token":"hidden","safe":"kept"}}')`);
    const result = await database.query<{ metadata: Record<string, unknown> }>(`select metadata from public.audit_logs where action='test.sanitized'`);
    expect(result.rows[0]?.metadata).toEqual({ nested: { safe: "kept" } });
    await expect(runAsUser(users.adminA, "update public.audit_logs set action='tampered' where action='test.sanitized'")).rejects.toThrow();
  });

  it("ranks only active classmates by persisted stars and protects names and scope", async () => {
    const rankingStudents = {
      first: "00000000-0000-4000-8000-000000000091",
      second: "00000000-0000-4000-8000-000000000092",
      archived: "00000000-0000-4000-8000-000000000093",
    };

    try {
      await database.exec(`
        insert into auth.users (id, email) values
          ('${rankingStudents.first}', 'ranking-first@example.test'),
          ('${rankingStudents.second}', 'ranking-second@example.test'),
          ('${rankingStudents.archived}', 'ranking-archived@example.test');
        insert into public.profiles (id, display_name, first_name, last_name, status) values
          ('${rankingStudents.first}', 'Amina', 'Amina', 'Test', 'active'),
          ('${rankingStudents.second}', 'Badr', 'Badr', 'Test', 'active'),
          ('${rankingStudents.archived}', 'Celine', 'Celine', 'Test', 'active');
        insert into public.user_roles (user_id, role) values
          ('${rankingStudents.first}', 'student'),
          ('${rankingStudents.second}', 'student'),
          ('${rankingStudents.archived}', 'student');
        insert into public.school_memberships (school_id, user_id, status) values
          ('${schools.first}', '${rankingStudents.first}', 'active'),
          ('${schools.first}', '${rankingStudents.second}', 'active'),
          ('${schools.first}', '${rankingStudents.archived}', 'active');
        insert into public.student_profiles (user_id) values
          ('${rankingStudents.first}'), ('${rankingStudents.second}'), ('${rankingStudents.archived}');
        insert into public.class_enrollments (class_id, student_id) values
          ('${classes.first}', '${rankingStudents.first}'),
          ('${classes.first}', '${rankingStudents.second}'),
          ('${classes.first}', '${rankingStudents.archived}');
        insert into public.student_surah_progress (student_id, surah_number, stars) values
          ('${rankingStudents.first}', 114, 15),
          ('${rankingStudents.first}', 113, 25),
          ('${rankingStudents.second}', 114, 40);
      `);

      const ranked = await asUser<{ student_id: string; display_name: string | null; total_stars: number; class_rank: number }>(
        rankingStudents.first,
        `select student_id, display_name, total_stars, class_rank from public.get_student_class_leaderboard('${rankingStudents.first}')`,
      );
      expect(ranked.slice(0, 2)).toEqual([
        { student_id: rankingStudents.first, display_name: "Amina", total_stars: 40, class_rank: 1 },
        { student_id: rankingStudents.second, display_name: "Badr", total_stars: 40, class_rank: 1 },
      ]);
      expect(ranked.find(({ student_id }) => student_id === rankingStudents.archived)).toMatchObject({ display_name: "Celine", total_stars: 0 });

      await expect(asUser(users.studentB, `select * from public.get_student_class_leaderboard('${rankingStudents.first}')`)).rejects.toThrow(/leaderboard_scope_denied/);
      await expect(runAsUser(rankingStudents.first, `update public.student_surah_progress set stars = 999 where student_id = '${rankingStudents.first}' and surah_number = 114`)).rejects.toThrow();

      await database.exec(`
        insert into public.admin_school_settings (school_id, finance_alert_threshold, show_student_class_ranking_names, updated_by)
        values ('${schools.first}', 0, false, '${users.adminA}')
        on conflict(school_id) do update set show_student_class_ranking_names = false, updated_by = '${users.adminA}';
      `);
      const privateRanked = await asUser<{ display_name: string | null }>(rankingStudents.first, `select display_name from public.get_student_class_leaderboard('${rankingStudents.first}')`);
      expect(privateRanked).not.toHaveLength(0);
      expect(privateRanked.every(({ display_name }) => display_name === null)).toBe(true);

      await database.exec(`update public.profiles set status = 'archived', archived_at = now() where id = '${rankingStudents.archived}'`);
      const withoutArchived = await asUser<{ student_id: string }>(rankingStudents.first, `select student_id from public.get_student_class_leaderboard('${rankingStudents.first}')`);
      expect(withoutArchived.map(({ student_id }) => student_id)).toEqual(expect.arrayContaining([rankingStudents.first, rankingStudents.second]));
      expect(withoutArchived.map(({ student_id }) => student_id)).not.toContain(rankingStudents.archived);
    } finally {
      await database.exec(`
        delete from public.admin_school_settings where school_id = '${schools.first}';
        delete from public.student_surah_progress where student_id in ('${rankingStudents.first}', '${rankingStudents.second}', '${rankingStudents.archived}');
        delete from public.class_enrollments where student_id in ('${rankingStudents.first}', '${rankingStudents.second}', '${rankingStudents.archived}');
        delete from public.school_memberships where user_id in ('${rankingStudents.first}', '${rankingStudents.second}', '${rankingStudents.archived}');
        delete from public.user_roles where user_id in ('${rankingStudents.first}', '${rankingStudents.second}', '${rankingStudents.archived}');
        delete from public.student_profiles where user_id in ('${rankingStudents.first}', '${rankingStudents.second}', '${rankingStudents.archived}');
        delete from public.profiles where id in ('${rankingStudents.first}', '${rankingStudents.second}', '${rankingStudents.archived}');
        delete from auth.users where id in ('${rankingStudents.first}', '${rankingStudents.second}', '${rankingStudents.archived}');
      `);
    }
  });

  it("moves accounts to a restorable trash without deleting history", async () => {
    await runAsUser(users.adminA, `select public.admin_soft_delete_account('${users.studentA}','${schools.first}')`);
    const trashed = await database.query<{ status: string; deleted: boolean; learning: number }>(`
      select p.status,(p.deleted_at is not null) deleted,
        (select count(*)::integer from public.student_surah_progress where student_id=p.id) learning
      from public.profiles p where p.id='${users.studentA}'`);
    expect(trashed.rows[0]).toMatchObject({ status: "archived", deleted: true });
    await runAsUser(users.adminA, `select public.admin_restore_account('${users.studentA}','${schools.first}')`);
    const restored = await database.query<{ status: string; deleted: boolean }>(`select status,(deleted_at is not null) deleted from public.profiles where id='${users.studentA}'`);
    expect(restored.rows).toEqual([{ status: "active", deleted: false }]);
  });

  it("anonymizes only archived accounts while retaining their financial history", async () => {
    await runAsUser(users.adminA, `select public.admin_soft_delete_account('${users.studentA}','${schools.first}')`);
    await expect(
      runAsUser(users.adminA, `select public.admin_permanently_anonymize_archived_account('${users.studentA}','${schools.first}')`),
    ).rejects.toThrow(/permanent_delete_forbidden/);
    await runAsUser(users.direction, `select public.admin_permanently_anonymize_archived_account('${users.studentA}','${schools.first}')`);
    const anonymized = await database.query<{ name: string; birth: string | null; guardian: string | null; payment_history: number }>(`
      select p.display_name name, sp.date_of_birth::text birth, sdf.guardian_name guardian,
        (select count(*)::integer from public.student_payments where student_id=p.id) payment_history
      from public.profiles p
      left join public.student_profiles sp on sp.user_id=p.id
      left join public.student_digital_files sdf on sdf.student_id=p.id
      where p.id='${users.studentA}'
    `);
    expect(anonymized.rows[0]).toMatchObject({ name: "Compte supprimé", birth: null, guardian: null });
    expect(anonymized.rows[0]?.payment_history).toBeGreaterThanOrEqual(1);
    const audit = await database.query<{ count: number }>(`select count(*)::integer count from public.audit_logs where action='account.permanently_anonymized' and entity_id='${users.studentA}'`);
    expect(audit.rows).toEqual([{ count: 1 }]);
  });

  it("protects the last active direction account", async () => {
    await expect(database.exec(`update public.profiles set status='archived',archived_at=now() where id='${users.direction}'`)).rejects.toThrow(/last_direction_account_required/);
  });
});
