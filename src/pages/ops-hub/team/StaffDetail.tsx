import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { TaskRow } from "../../clients/api";
import { Icon } from "../clients/icons";
import { Chip } from "../clients/uiBits";
import { PartnersOnly, PeriodPicker } from "./TeamList";
import "./setterTeam.css";
import {
  SETTER_OUTCOME_LABEL,
  fmtDur,
  fmtHm,
  fmtMedianMin,
  type SetterPeriod,
  type SetterProfileData,
  STAFF_TYPE_LABEL,
  fmtHours,
  fmtWorkDay,
  fmtWorkRange,
  fmtWorkTimes,
  portalUrl,
  taskStatusChip,
  typeTone,
  weekLabel,
  weekStartIso,
  type RosterRow,
  type StaffRow,
  type TimeRow,
} from "./teamBits";

function TasksCard({ staff, tasks, loading }: { staff: StaffRow; tasks: TaskRow[]; loading: boolean }) {
  const ordered = useMemo(
    () => [...tasks.filter((t) => t.status !== "done"), ...tasks.filter((t) => t.status === "done")],
    [tasks],
  );
  return (
    <div className="card" style={{ overflow: "hidden" }}>
      <div className="cardhead">
        <h3>
          <Icon name="task" className="i sm" />
          Assigned tasks
        </h3>
        <span className="meta">From the Copilot board</span>
      </div>
      {loading && ordered.length === 0 ? (
        <div className="empty" style={{ padding: "36px 16px" }}>
          <span className="refreshing">
            <i className="spin" />
            Loading…
          </span>
        </div>
      ) : ordered.length === 0 ? (
        <div className="empty" style={{ padding: "36px 16px" }}>
          <span className="eic">
            <Icon name="task" />
          </span>
          <b style={{ fontSize: "var(--t-sm)" }}>No tasks assigned. Assign them in Copilot.</b>
          <span className="meta">Matched by name: {staff.display_name}</span>
        </div>
      ) : (
        ordered.map((t) => {
          const chip = taskStatusChip(t.status);
          const done = t.status === "done";
          return (
            <div key={t.id} className="lrow2">
              <span className="kic">
                <Icon name="task" className="i sm" />
              </span>
              <div className="t">
                <b style={done ? { color: "var(--muted)", textDecoration: "line-through" } : undefined}>{t.title}</b>
                <span className="meta">
                  {t.due_on ? `Due ${t.due_on}` : "No due date"}
                  {t.priority === "high" ? " · High" : ""}
                </span>
              </div>
              <Chip h={chip.tone[0]} c={chip.tone[1]}>
                {chip.label}
              </Chip>
            </div>
          );
        })
      )}
    </div>
  );
}

function HoursCard({ entries, total, loading }: { entries: TimeRow[]; total: number; loading: boolean }) {
  const weeks = useMemo(() => {
    const map = new Map<string, TimeRow[]>();
    for (const e of entries) {
      const key = weekStartIso(e.work_date);
      const list = map.get(key);
      if (list) list.push(e);
      else map.set(key, [e]);
    }
    return [...map.entries()].sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0));
  }, [entries]);

  return (
    <div className="card" style={{ overflow: "hidden" }}>
      <div className="cardhead">
        <h3>
          <Icon name="clock" className="i sm" />
          Hours
        </h3>
        <span className="meta">Last 90 days{entries.length ? ` · ${fmtHours(total)} h` : ""}</span>
      </div>
      {loading && entries.length === 0 ? (
        <div className="empty" style={{ padding: "36px 16px" }}>
          <span className="refreshing">
            <i className="spin" />
            Loading…
          </span>
        </div>
      ) : entries.length === 0 ? (
        <div className="empty" style={{ padding: "36px 16px" }}>
          <span className="eic">
            <Icon name="clock" />
          </span>
          <b style={{ fontSize: "var(--t-sm)" }}>No hours logged yet.</b>
        </div>
      ) : (
        weeks.map(([weekStart, list]) => (
          <div key={weekStart}>
            <div className="lrow2 tm-weekrow">
              <div className="t">
                <b>{weekLabel(weekStart)}</b>
              </div>
              <b className="num" style={{ color: "var(--ink)" }}>
                {fmtHours(list.reduce((sum, e) => sum + e.hours, 0))} h
              </b>
            </div>
            {list.map((e) => {
              const times = fmtWorkTimes(e);
              return (
                <div key={e.id} className="lrow2" title={fmtWorkRange(e)}>
                  <div className="t">
                    <b style={{ fontWeight: 500 }}>{fmtWorkDay(e.work_date)}</b>
                    {times ? <span className="meta">{times}</span> : null}
                    {e.note ? (
                      <span className="meta" style={{ display: "block" }}>
                        {e.note}
                      </span>
                    ) : null}
                    {e.task_title ? (
                      <span className="meta" style={{ display: "block" }}>
                        Task: {e.task_title}
                      </span>
                    ) : null}
                  </div>
                  <span className="num" style={{ color: "var(--ink)", fontWeight: 600 }}>
                    {fmtHours(e.hours)} h
                  </span>
                </div>
              );
            })}
          </div>
        ))
      )}
    </div>
  );
}

const TZ = "America/Toronto";
const tClock = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit", second: "2-digit" }) : "";
const tShort = (iso: string) =>
  `${new Date(iso).toLocaleDateString("en-US", { timeZone: TZ, month: "short", day: "numeric" })}, ${new Date(iso).toLocaleTimeString("en-US", {
    timeZone: TZ,
    hour: "numeric",
    minute: "2-digit",
  })}`;
const tDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: TZ, month: "short", day: "numeric" });
const tHm = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });

function waitLabel(s: number): string {
  return s < 3600 ? `${Math.max(0, Math.round(s / 60))}m` : fmtHm(s);
}

function SetterNumbers({
  name,
  data,
  loading,
  period,
  onPeriod,
}: {
  name: string;
  data: SetterProfileData | null;
  loading: boolean;
  period: SetterPeriod;
  onPeriod: (p: SetterPeriod) => void;
}) {
  const first = name.split(" ")[0] || name;
  const [playing, setPlaying] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => audio.current?.pause(), []);
  const play = (id: string) => {
    if (playing === id) {
      audio.current?.pause();
      setPlaying(null);
      return;
    }
    audio.current?.pause();
    const a = new Audio(`/api/twilio/recording?callId=${encodeURIComponent(id)}`);
    a.onended = () => setPlaying(null);
    a.onerror = () => setPlaying(null);
    audio.current = a;
    void a.play().catch(() => setPlaying(null));
    setPlaying(id);
  };
  const s = data?.summary;
  const slowMin = data?.slow_minutes ?? 15;
  const periodWord = period === "week" ? "this week" : period === "last" ? "last week" : "this month";
  return (
    <>
      <div className="st-sbar" style={{ flexWrap: "wrap", marginBottom: 16 }}>
        <PartnersOnly />
        <span className="mut">Setter numbers for</span>
        <PeriodPicker period={period} onPeriod={onPeriod} label="Period for setter numbers" />
      </div>
      {!data ? (
        <div className="st-card" style={{ marginBottom: 16 }}>
          <div className="emp">{loading ? "Loading setter numbers…" : "Setter numbers aren’t available."}</div>
        </div>
      ) : (
        <div className="st-stack" style={{ marginBottom: 16 }}>
          <section className="st-card tiles">
            <div className="tile">
              <span>Billable hours</span>
              <b>{fmtHm(s!.billable_seconds)}</b>
            </div>
            <div className="tile">
              <span>Talk hours</span>
              <b>{fmtHm(s!.talk_seconds)}</b>
            </div>
            <div className="tile">
              <span>Calls made</span>
              <b>{s!.calls}</b>
              <small>{s!.answered} answered</small>
            </div>
            <div className="tile">
              <span>Booking rate</span>
              <b>{s!.booking_rate == null ? "None" : `${s!.booking_rate}%`}</b>
              <small>
                {s!.booked} of {s!.reached} reached
              </small>
            </div>
            <div className={`tile ${s!.slow ? "warn" : ""}`}>
              <span>Speed to lead</span>
              <b>
                {fmtMedianMin(s!.median_speed_seconds)} <small style={{ display: "inline" }}>median</small>
              </b>
              <small>{s!.slowest_speed_seconds == null ? "No first calls" : `Slowest ${waitLabel(s!.slowest_speed_seconds)}`}</small>
            </div>
          </section>
          {s!.slow ? (
            <div className="ban a">
              <span className="bi">
                <Icon name="clock" className="i sm" />
              </span>
              <span>
                <b>Slow speed to lead {periodWord}.</b> Median {fmtMedianMin(s!.median_speed_seconds).replace("m", "")} minutes to first call, slowest{" "}
                {waitLabel(s!.slowest_speed_seconds || 0)}. Talk it through with {first}; nothing is sent to them from here.
              </span>
            </div>
          ) : null}
          <section className="st-card">
            <div className="ch">
              <h2>First call after lead arrived</h2>
              <span>Slowest first · leads where {first} called first</span>
            </div>
            {data.first_calls.length === 0 ? (
              <div className="emp">No leads where {first} called first in this period.</div>
            ) : (
              <div className="st-scroll">
                <table className="pt">
                  <thead>
                    <tr>
                      <th>Lead</th>
                      <th>Arrived</th>
                      <th>First attempt</th>
                      <th>Time to first call</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.first_calls.map((f) => (
                      <tr key={f.lead_id}>
                        <td>
                          <b>{f.lead_name}</b>
                        </td>
                        <td>{tShort(f.arrived_at)}</td>
                        <td>{tHm(f.first_call_at)}</td>
                        <td>
                          <span className={`wt ${f.wait_seconds > slowMin * 60 ? "late" : ""}`}>{waitLabel(f.wait_seconds)}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <section className="st-card">
            <div className="ch">
              <h2>
                Calls <span className="cnt">{data.calls.length}</span>
              </h2>
              <span>Made with the CRM call button</span>
            </div>
            {data.calls.length === 0 ? (
              <div className="emp">No calls in this period.</div>
            ) : (
              <div className="st-scroll">
                <table className="pt calls">
                  <thead>
                    <tr>
                      <th>Lead</th>
                      <th>Dialed</th>
                      <th>Answered</th>
                      <th>Ended</th>
                      <th className="n">Billable</th>
                      <th className="n">Talk</th>
                      <th>Outcome</th>
                      <th>Recording</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.calls.map((c) => {
                      const label = c.outcome ? SETTER_OUTCOME_LABEL[c.outcome] || c.outcome : c.ended_at ? "No outcome saved" : "On the call";
                      const outText = c.outcome === "transferred" && c.left_at ? `${label} · left ${tHm(c.left_at)}` : label;
                      return (
                        <tr key={c.id}>
                          <td>
                            <b>{c.lead_name}</b>
                            <small className="sb">{tDay(c.dial_started_at)}</small>
                          </td>
                          <td>{tClock(c.dial_started_at)}</td>
                          <td>{c.answered_at ? tClock(c.answered_at) : <span className="mut">Not answered</span>}</td>
                          <td>{c.ended_at ? tClock(c.ended_at) : <span className="mut">Live</span>}</td>
                          <td className="n">
                            <b>{fmtDur(c.billable_seconds)}</b>
                          </td>
                          <td className="n">{c.answered_at ? fmtDur(c.talk_seconds) : "0s"}</td>
                          <td>
                            {c.outcome === "booked" ? (
                              <span className="tagr g">
                                <Icon name="check" className="i xs" />
                                {outText}
                              </span>
                            ) : c.outcome === "transferred" ? (
                              <span className="tagr b">{outText}</span>
                            ) : (
                              <span className="tagr n">{outText}</span>
                            )}
                          </td>
                          <td>
                            {c.has_recording ? (
                              <button type="button" className="lnk" onClick={() => play(c.id)}>
                                <Icon name={playing === c.id ? "pause" : "play"} className="i xs" />
                                {playing === c.id ? "Pause" : "Play"}
                              </button>
                            ) : (
                              <span className="mut">None</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </>
  );
}

function ContactCard({
  staff,
  rosterMember,
  savingPhone,
  onSetPhone,
}: {
  staff: StaffRow;
  rosterMember: RosterRow | null;
  savingPhone: boolean;
  onSetPhone: (row: RosterRow, phone: string) => void;
}) {
  const [draft, setDraft] = useState(rosterMember?.phone || "");
  useEffect(() => {
    setDraft(rosterMember?.phone || "");
  }, [rosterMember?.id, rosterMember?.phone]);

  return (
    <div className="card" style={{ overflow: "hidden", marginBottom: 16 }}>
      <div className="cardhead">
        <h3>
          <Icon name="users" className="i sm" />
          Contact info
        </h3>
      </div>
      <div className="cardbody" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div className="field">
          <label className="flabel" htmlFor="tmContactName">
            Display name
          </label>
          <input
            id="tmContactName"
            className="input"
            type="text"
            value={staff.display_name}
            readOnly
            aria-readonly="true"
          />
        </div>
        <div className="field">
          <label className="flabel" htmlFor="tmContactEmail">
            Email
          </label>
          <input
            id="tmContactEmail"
            className="input"
            type="email"
            value={staff.email}
            readOnly
            aria-readonly="true"
          />
        </div>
        <div className="field">
          <label className="flabel" htmlFor="tmContactPhone">
            Phone number
          </label>
          <input
            id="tmContactPhone"
            className="input"
            type="tel"
            inputMode="tel"
            placeholder="+1 647 123 4567"
            value={draft}
            disabled={!rosterMember || savingPhone}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => {
              if (!rosterMember) return;
              const next = draft.trim();
              if (next === (rosterMember.phone || "").trim()) return;
              onSetPhone(rosterMember, next);
            }}
          />
          {!rosterMember ? (
            <div className="hint" style={{ marginTop: 6 }}>
              Add them on Staff types first to save a phone number.
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function StaffDetail({
  phone,
  staff,
  staffType,
  rosterMember,
  savingPhone,
  tasks,
  entries,
  total,
  loading,
  busy,
  banner,
  onBack,
  onRefresh,
  onResend,
  onDelete,
  onSetPhone,
  setter,
}: {
  phone?: boolean;
  staff: StaffRow;
  /** Roster type matched by name; undefined when they are not on the roster. */
  staffType: string | undefined;
  rosterMember: RosterRow | null;
  savingPhone: boolean;
  tasks: TaskRow[];
  entries: TimeRow[];
  total: number;
  loading: boolean;
  busy: boolean;
  banner?: ReactNode;
  onBack: () => void;
  onRefresh: () => void;
  onResend: () => void;
  onDelete: () => void;
  onSetPhone: (row: RosterRow, phone: string) => void;
  /** Partner-only setter numbers; only passed for appointment setters. */
  setter?: {
    data: SetterProfileData | null;
    loading: boolean;
    period: SetterPeriod;
    onPeriod: (p: SetterPeriod) => void;
  };
}) {
  const typeChip =
    staffType !== undefined ? (
      <Chip h={typeTone(staffType)[0]} c={typeTone(staffType)[1]}>
        {STAFF_TYPE_LABEL[staffType] ?? staffType}
      </Chip>
    ) : null;

  const contactCard = (
    <ContactCard
      staff={staff}
      rosterMember={rosterMember}
      savingPhone={savingPhone}
      onSetPhone={onSetPhone}
    />
  );
  const tasksCard = <TasksCard staff={staff} tasks={tasks} loading={loading} />;
  const hoursCard = <HoursCard entries={entries} total={total} loading={loading} />;
  const setterBlock = setter ? (
    <SetterNumbers name={staff.display_name} data={setter.data} loading={setter.loading} period={setter.period} onPeriod={setter.onPeriod} />
  ) : null;

  if (phone) {
    return (
      <>
        <button type="button" className="backrow" onClick={onBack}>
          <Icon name="back" className="i sm" />
          Team
        </button>
        <div className="ptitle" style={{ marginBottom: 2 }}>
          <h1>{staff.display_name}</h1>
          <button
            type="button"
            className="iconbtn bd"
            style={{ width: 36, height: 36 }}
            aria-label="Refresh"
            onClick={onRefresh}
          >
            <Icon name="refresh" className="i sm" />
          </button>
        </div>
        <div className="meta" style={{ fontSize: "var(--t-sm)", marginBottom: 8 }}>
          {staff.email}
        </div>
        {typeChip ? <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>{typeChip}</div> : null}
        <div className="tm-pactions">
          <a className="btn" style={{ height: 44 }} href={portalUrl(staff.slug)} target="_blank" rel="noreferrer">
            <Icon name="portal" className="i sm" />
            Open portal
          </a>
          <button type="button" className="btn" style={{ height: 44 }} disabled={busy} onClick={onResend}>
            <Icon name="mail" className="i sm" />
            Resend invite
          </button>
        </div>
        <button
          type="button"
          className="btn dangerline"
          style={{ width: "100%", height: 44, marginBottom: 12 }}
          disabled={busy}
          onClick={onDelete}
        >
          <Icon name="trash" className="i sm" />
          Delete
        </button>
        {banner}
        {setterBlock}
        {contactCard}
        {tasksCard}
        {setter ? null : hoursCard}
      </>
    );
  }

  return (
    <>
      <div className="head tm-detail-head">
        <div>
          <button type="button" className="backlink" onClick={onBack}>
            <Icon name="back" className="i xs" />
            Team
          </button>
          <h1 style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {staff.display_name} {typeChip}
          </h1>
          <div className="meta" style={{ fontSize: "var(--t-sm)", marginTop: 2 }}>
            {staff.email} · <span className="idtxt">/team/{staff.slug}</span>
          </div>
        </div>
        <div className="headacts">
          <button type="button" className="iconbtn bd" aria-label="Refresh" onClick={onRefresh}>
            <Icon name="refresh" className="i sm" />
          </button>
          <a className="btn" href={portalUrl(staff.slug)} target="_blank" rel="noreferrer">
            <Icon name="portal" className="i sm" />
            Open portal
            <Icon name="ext" className="i xs" />
          </a>
          <button type="button" className="btn" disabled={busy} onClick={onResend}>
            <Icon name="mail" className="i sm" />
            Resend invite
          </button>
          <button type="button" className="btn dangerline" disabled={busy} onClick={onDelete}>
            <Icon name="trash" className="i sm" />
            Delete
          </button>
        </div>
      </div>
      <div className="content" style={{ paddingTop: 16, overflow: "auto" }}>
        {banner}
        {setterBlock}
        {contactCard}
        {setter ? (
          tasksCard
        ) : (
          <div className="pgrid2">
            <div className="col">{tasksCard}</div>
            <div className="col">{hoursCard}</div>
          </div>
        )}
      </div>
    </>
  );
}
