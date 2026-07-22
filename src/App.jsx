import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import {
  Flame, Factory, Wind, Wrench, Box, Radio, Truck, ShieldCheck, AlertTriangle,
  Bell, ClipboardList, CheckCircle2, ChevronDown, ChevronUp, Send, Siren,
  Home as HomeIcon, ArrowLeft, Info
} from "lucide-react";

/* ---------------------------------- data ---------------------------------- */

const ZONE_ICONS = { coke: Flame, furnace: Factory, gasholder: Wind, rolling: Wrench, vessel: Box, maint: Wrench, control: Radio, dock: Truck };

const ZONE_DEFS = [
  { id: "coke", name: "Coke Oven Area", baseGas: 24, baseTemp: 68 },
  { id: "furnace", name: "Furnace Area", baseGas: 20, baseTemp: 82 },
  { id: "gasholder", name: "Gas Storage Area", baseGas: 28, baseTemp: 44 },
  { id: "rolling", name: "Rolling Mill", baseGas: 9, baseTemp: 58 },
  { id: "vessel", name: "Tank & Vessel Yard", baseGas: 14, baseTemp: 38 },
  { id: "maint", name: "Maintenance Area", baseGas: 7, baseTemp: 33 },
  { id: "control", name: "Control Room", baseGas: 4, baseTemp: 27 },
  { id: "dock", name: "Loading Dock", baseGas: 5, baseTemp: 29 },
];

const PERMIT_TYPES = [
  { type: "Hot Work", label: "Hot Work (fire / sparks)", weight: 0.62 },
  { type: "Confined Space Entry", label: "Working in an Enclosed Space", weight: 0.55 },
  { type: "Electrical Isolation", label: "Electrical Work (power off)", weight: 0.3 },
  { type: "Working at Height", label: "Working at Height", weight: 0.22 },
  { type: "Cold Work", label: "General Work (no fire/sparks)", weight: 0.12 },
];

const CREWS = ["Shift Crew A", "Shift Crew B", "Contractor Team — Prakash Fabricators", "Contractor Team — Delta Mechanical", "Maintenance Crew C"];

function makePermit(id, zone) {
  const pt = PERMIT_TYPES[Math.floor(Math.random() * PERMIT_TYPES.length)];
  return { id, zone, type: pt.type, label: pt.label, weight: pt.weight, crew: CREWS[Math.floor(Math.random() * CREWS.length)], status: "active", flagged: false };
}

const INITIAL_PERMITS = [
  makePermit("PTW-2291", "coke"), makePermit("PTW-2294", "vessel"), makePermit("PTW-2298", "furnace"),
  makePermit("PTW-2302", "maint"), makePermit("PTW-2305", "gasholder"), makePermit("PTW-2309", "dock"),
];

const GAS_CRITICAL = 70, GAS_ELEVATED = 45, COMPOSITE_CRITICAL = 70, COMPOSITE_ELEVATED = 42;

/* ------------------------------ pure helpers ------------------------------ */

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function compositeScore(zone, permits, maintenanceActive, shiftWindow) {
  const permitInZone = permits.find(p => p.zone === zone.id && p.status === "active");
  const permitRisk = permitInZone ? permitInZone.weight * 100 : 0;
  const maint = maintenanceActive[zone.id] ? 100 : 0;
  const shift = shiftWindow ? 100 : 0;
  const raw = zone.gas * 0.55 + permitRisk * 0.28 + maint * 0.10 + shift * 0.07;
  return { score: clamp(Math.round(raw), 0, 100), permitInZone };
}
function severityFromScore(s) { return s >= COMPOSITE_CRITICAL ? "danger" : s >= COMPOSITE_ELEVATED ? "watch" : "safe"; }
function trendSlope(history) {
  if (history.length < 4) return 0;
  const n = history.length, xs = history.map((_, i) => i), ys = history;
  const xMean = xs.reduce((a, b) => a + b, 0) / n, yMean = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) { num += (xs[i] - xMean) * (ys[i] - yMean); den += (xs[i] - xMean) ** 2; }
  return den === 0 ? 0 : num / den;
}
function timeAgo(ts) {
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 10) return "just now";
  if (s < 60) return `${s} sec ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  return `${Math.floor(m / 60)} hr ago`;
}

const STATUS_COPY = {
  safe: { label: "Normal", color: "var(--green)", bg: "var(--green-bg)" },
  watch: { label: "Keep an eye on it", color: "var(--amber)", bg: "var(--amber-bg)" },
  danger: { label: "Stay clear", color: "var(--red)", bg: "var(--red-bg)" },
};

/* --------------------------------- widgets --------------------------------- */

function StatusPill({ level }) {
  const c = STATUS_COPY[level];
  return <span className="wa-pill" style={{ color: c.color, background: c.bg }}>{c.label}</span>;
}

function GasBar({ value, level }) {
  const c = STATUS_COPY[level];
  return (
    <div className="wa-bar-track">
      <div className="wa-bar-fill" style={{ width: `${clamp(value, 4, 100)}%`, background: c.color }} />
    </div>
  );
}

/* ---------------------------------- app ---------------------------------- */

export default function App() {
  const [zones, setZones] = useState(() => ZONE_DEFS.map(z => ({ ...z, gas: z.baseGas, temp: z.baseTemp, history: [z.baseGas] })));
  const [permits, setPermits] = useState(INITIAL_PERMITS);
  const [alerts, setAlerts] = useState([]);
  const [maintenanceActive] = useState({ maint: true });
  const [shiftWindow, setShiftWindow] = useState(false);
  const [spikeZone, setSpikeZone] = useState(null);
  const [tab, setTab] = useState("home");
  const [expandedZone, setExpandedZone] = useState(null);
  const [showTechFor, setShowTechFor] = useState({});
  const [emergency, setEmergency] = useState({ status: "idle", zoneId: null, steps: [] });
  const [reportText, setReportText] = useState("");
  const [myReports, setMyReports] = useState([]);
  const [demoForce, setDemoForce] = useState(null);
  const [demoRamping, setDemoRamping] = useState(false);
  const [, forceTick] = useState(0);
  const timeoutsRef = useRef([]);
  const alertIdRef = useRef(1);

  useEffect(() => () => timeoutsRef.current.forEach(clearTimeout), []);

  const pushAlert = useCallback((severity, zoneId, zoneName, message) => {
    setAlerts(prev => [{ id: alertIdRef.current++, ts: Date.now(), severity, zoneId, zoneName, message }, ...prev].slice(0, 20));
  }, []);

  useEffect(() => {
    const iv = setInterval(() => {
      forceTick(t => t + 1);
      setShiftWindow(() => Math.floor(Date.now() / 1000) % 50 < 4);
      setZones(prev => prev.map(z => {
        let target = z.baseGas;
        if (spikeZone === z.id) target = 82;
        const drift = (target - z.gas) * 0.12 + (Math.random() - 0.5) * 3.5;
        const nextGas = clamp(z.gas + drift, 2, 96);
        const nextTemp = clamp(z.temp + (Math.random() - 0.5) * 1.2, z.baseTemp - 6, z.baseTemp + 20);
        return { ...z, gas: nextGas, temp: nextTemp, history: [...z.history, nextGas].slice(-10) };
      }));
    }, 1400);
    return () => clearInterval(iv);
  }, [spikeZone]);

  useEffect(() => {
    if (spikeZone) return;
    const delay = 9000 + Math.random() * 7000;
    const t = setTimeout(() => {
      const candidates = zones.filter(z => permits.some(p => p.zone === z.id && p.status === "active"));
      const pick = candidates[Math.floor(Math.random() * candidates.length)] || zones[0];
      setSpikeZone(pick.id);
    }, delay);
    timeoutsRef.current.push(t);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spikeZone]);

  const scored = useMemo(() => zones.map(z => {
    const { score, permitInZone } = compositeScore(z, permits, maintenanceActive, shiftWindow);
    const slope = trendSlope(z.history);
    let severity = severityFromScore(score);
    if (demoForce === z.id) severity = "danger";
    let eta = null;
    if (slope > 0.4 && z.gas < GAS_CRITICAL) eta = Math.max(1, Math.round((GAS_CRITICAL - z.gas) / slope));
    return { ...z, score: demoForce === z.id ? Math.max(score, 74) : score, permitInZone, severity, eta };
  }), [zones, permits, maintenanceActive, shiftWindow, demoForce]);

  const prevSeverityRef = useRef({});
  useEffect(() => {
    scored.forEach(z => {
      const prev = prevSeverityRef.current[z.id] || "safe";
      if (z.severity === "danger" && prev !== "danger") {
        const permitBit = z.permitInZone ? ` and ${z.permitInZone.label.toLowerCase()} is happening nearby` : "";
        pushAlert("danger", z.id, z.name, `${z.name} needs attention. Gas levels are rising${permitBit} — that combination can be dangerous. Please stay clear and tell your supervisor.`);
        if (z.permitInZone) {
          setPermits(ps => ps.map(p => p.id === z.permitInZone.id ? { ...p, flagged: true, flagReason: `Gas levels are rising in this area while this permit is active.` } : p));
        }
        setEmergency(e => e.status === "idle" ? { status: "suggested", zoneId: z.id, steps: [] } : e);
      } else if (z.severity === "watch" && prev === "safe") {
        pushAlert("watch", z.id, z.name, `Gas levels are slowly rising in ${z.name}. Nothing dangerous yet — we're keeping a close eye on it.`);
      }
      prevSeverityRef.current[z.id] = z.severity;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scored]);

  const overallLevel = scored.some(z => z.severity === "danger") ? "danger" : scored.some(z => z.severity === "watch") ? "watch" : "safe";
  const dangerZone = scored.find(z => z.severity === "danger");
  const unreadCount = alerts.length;
  const flaggedCount = permits.filter(p => p.flagged).length;

  function runEmergencyResponse(zoneId) {
    const plan = [
      { label: "Alerting the safety team", t: 0 },
      { label: "Telling everyone nearby to move away", t: 18 },
      { label: "Sending help — fire, medical, your supervisor", t: 65 },
      { label: "Saving camera and sensor recordings", t: 160 },
      { label: "Writing up what happened for review", t: 390 },
      { label: "Notifying the safety inspector's office", t: 585 },
    ];
    setEmergency({ status: "running", zoneId, steps: plan.map(s => ({ ...s, done: false })) });
    plan.forEach((s, i) => {
      const t = setTimeout(() => {
        setEmergency(e => {
          if (e.zoneId !== zoneId) return e;
          const steps = e.steps.map((st, idx) => idx === i ? { ...st, done: true } : st);
          return { ...e, steps, status: steps.every(st => st.done) ? "complete" : "running" };
        });
      }, (s.t / 8) * 250 + i * 350);
      timeoutsRef.current.push(t);
    });
    const resolveT = setTimeout(() => setSpikeZone(cur => cur === zoneId ? null : cur), 3200);
    timeoutsRef.current.push(resolveT);
  }

  function runDemoScenario() {
    const zoneId = "coke";
    setPermits(ps => ps.map(p => p.zone === zoneId ? { ...p, type: "Hot Work", label: "Hot Work (fire / sparks)", weight: 0.62, flagged: false, flagReason: undefined } : p));
    setSpikeZone(zoneId);
    setDemoForce(null);
    setDemoRamping(true);
    setTab("home");
    setExpandedZone(zoneId);
    const t = setTimeout(() => { setDemoForce(zoneId); setDemoRamping(false); }, 6000);
    timeoutsRef.current.push(t);
  }

  function resetDemo() {
    setSpikeZone(null);
    setDemoForce(null);
    setDemoRamping(false);
    setAlerts([]);
    setPermits(INITIAL_PERMITS.map(p => ({ ...p, flagged: false, flagReason: undefined })));
    setEmergency({ status: "idle", zoneId: null, steps: [] });
    prevSeverityRef.current = {};
    setZones(ZONE_DEFS.map(z => ({ ...z, gas: z.baseGas, temp: z.baseTemp, history: [z.baseGas] })));
  }

  function submitReport() {
    if (!reportText.trim()) return;
    setMyReports(prev => [{ id: Date.now(), text: reportText.trim(), ts: Date.now() }, ...prev]);
    setReportText("");
  }

  return (
    <div className="wa-page">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Poppins:wght@500;600;700&family=Work+Sans:wght@400;500;600&display=swap');
        .wa-page { --green:#16A34A; --green-bg:#E7F6EC; --amber:#D97706; --amber-bg:#FEF3E0; --red:#DC2626; --red-bg:#FDECEC;
          --ink:#1F2937; --ink-dim:#6B7280; --line:#E5E9EC; --blue:#2563EB;
          background:#E8EDF0; padding:20px 0; border-radius:10px; font-family:'Work Sans',sans-serif; color:var(--ink);
          display:flex; justify-content:center; min-height:700px; }
        .wa-page * { box-sizing:border-box; }
        .wa-display { font-family:'Poppins',sans-serif; }
        .wa-frame { width:100%; max-width:420px; background:#F7F9FA; border-radius:22px; box-shadow:0 8px 30px rgba(20,30,40,0.14);
          overflow:hidden; display:flex; flex-direction:column; height:660px; border:1px solid #DCE2E6; }
        .wa-header { padding:16px 18px 14px; background:#FFFFFF; border-bottom:1px solid var(--line); }
        .wa-header-top { display:flex; justify-content:space-between; align-items:center; }
        .wa-brand { font-size:15px; font-weight:600; display:flex; align-items:center; gap:7px; }
        .wa-bell { position:relative; color:var(--ink-dim); }
        .wa-bell-badge { position:absolute; top:-5px; right:-6px; background:var(--red); color:#fff; font-size:9px; font-weight:700; border-radius:10px; padding:1px 5px; }
        .wa-status-banner { margin-top:12px; border-radius:14px; padding:14px; display:flex; gap:12px; align-items:center; }
        .wa-status-icon { width:42px; height:42px; border-radius:50%; display:flex; align-items:center; justify-content:center; flex-shrink:0; }
        .wa-status-title { font-size:15.5px; font-weight:700; }
        .wa-status-sub { font-size:12.5px; color:var(--ink-dim); margin-top:2px; line-height:1.4; }

        .wa-body { flex:1; overflow-y:auto; padding:16px 18px 90px; }
        .wa-section-title { font-size:13px; font-weight:600; color:var(--ink-dim); margin:2px 0 10px; text-transform:uppercase; letter-spacing:0.03em; }

        .wa-card { background:#fff; border:1px solid var(--line); border-radius:14px; padding:14px; margin-bottom:10px; }
        .wa-zone-row { display:flex; align-items:center; gap:12px; cursor:pointer; }
        .wa-zone-icon { width:44px; height:44px; border-radius:12px; display:flex; align-items:center; justify-content:center; flex-shrink:0; }
        .wa-zone-name { font-size:14.5px; font-weight:600; }
        .wa-zone-sub { font-size:12px; color:var(--ink-dim); margin-top:2px; }
        .wa-pill { font-size:11.5px; font-weight:700; padding:5px 10px; border-radius:20px; white-space:nowrap; }
        .wa-chevron { color:var(--ink-dim); flex-shrink:0; }

        .wa-detail { margin-top:14px; padding-top:14px; border-top:1px solid var(--line); }
        .wa-detail-row { margin-bottom:10px; }
        .wa-detail-label { font-size:12px; color:var(--ink-dim); margin-bottom:5px; }
        .wa-bar-track { height:8px; background:#EEF1F3; border-radius:6px; overflow:hidden; }
        .wa-bar-fill { height:100%; border-radius:6px; transition:width 0.6s ease; }
        .wa-detail-note { font-size:12.5px; color:var(--ink); line-height:1.5; background:#F7F9FA; border-radius:8px; padding:9px 10px; margin-top:8px; }
        .wa-tech-toggle { font-size:11.5px; color:var(--blue); cursor:pointer; margin-top:8px; display:inline-block; }
        .wa-tech-box { font-size:11px; color:var(--ink-dim); margin-top:6px; font-family:monospace; }

        .wa-alert-card { display:flex; gap:11px; }
        .wa-alert-icon { width:36px; height:36px; border-radius:50%; display:flex; align-items:center; justify-content:center; flex-shrink:0; }
        .wa-alert-text { font-size:13px; line-height:1.5; }
        .wa-alert-time { font-size:11px; color:var(--ink-dim); margin-top:4px; }
        .wa-empty { text-align:center; color:var(--ink-dim); font-size:13px; padding:30px 10px; }

        .wa-permit-top { display:flex; justify-content:space-between; align-items:center; }
        .wa-permit-title { font-size:14px; font-weight:600; }
        .wa-permit-meta { font-size:12px; color:var(--ink-dim); margin-top:4px; }
        .wa-permit-warning { display:flex; gap:7px; align-items:flex-start; margin-top:9px; background:var(--red-bg); border-radius:8px; padding:9px 10px; font-size:12px; color:#8f1d1d; }

        .wa-big-btn { width:100%; background:var(--red); color:#fff; border:none; padding:15px; border-radius:14px; font-weight:700; font-size:15px; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:9px; }
        .wa-big-btn.calm { background:var(--blue); }
        .wa-big-btn:disabled { opacity:0.55; cursor:default; }
        .wa-ghost-btn { background:#fff; color:var(--ink-dim); border:1px solid var(--line); border-radius:14px; padding:0 16px; font-weight:600; font-size:13px; cursor:pointer; }
        .wa-textarea { width:100%; border:1px solid var(--line); border-radius:12px; padding:11px 12px; font-family:'Work Sans',sans-serif; font-size:13.5px; resize:none; min-height:80px; }
        .wa-textarea:focus { outline:none; border-color:var(--blue); }
        .wa-send-btn { margin-top:8px; background:var(--ink); color:#fff; border:none; padding:10px 16px; border-radius:10px; font-weight:600; font-size:13px; cursor:pointer; display:flex; align-items:center; gap:7px; }

        .wa-timeline-step { display:flex; gap:11px; padding:10px 0; }
        .wa-timeline-dot { width:26px; height:26px; border-radius:50%; border:2px solid var(--line); display:flex; align-items:center; justify-content:center; flex-shrink:0; }
        .wa-timeline-dot.done { border-color:var(--green); background:var(--green-bg); }
        .wa-timeline-label { font-size:13.5px; }
        .wa-timeline-label.done { color:var(--ink); font-weight:500; }
        .wa-timeline-label:not(.done) { color:var(--ink-dim); }

        .wa-nav { display:flex; background:#fff; border-top:1px solid var(--line); padding:8px 6px 10px; position:sticky; bottom:0; }
        .wa-nav-item { flex:1; display:flex; flex-direction:column; align-items:center; gap:3px; padding:6px 2px; cursor:pointer; color:var(--ink-dim); font-size:10.5px; font-weight:600; position:relative; }
        .wa-nav-item.active { color:var(--blue); }
        .wa-nav-badge { position:absolute; top:-2px; right:20%; background:var(--red); color:#fff; font-size:9px; font-weight:700; border-radius:8px; padding:1px 4px; }
      `}</style>

      <div className="wa-frame">
        <div className="wa-header">
          <div className="wa-header-top">
            <div className="wa-brand wa-display"><ShieldCheck size={19} color="var(--blue)" /> Ironhaven Safety</div>
            <div className="wa-bell" onClick={() => setTab("alerts")}>
              <Bell size={20} />
              {unreadCount > 0 && <span className="wa-bell-badge">{unreadCount}</span>}
            </div>
          </div>
          <div className="wa-status-banner" style={{ background: STATUS_COPY[overallLevel].bg }}>
            <div className="wa-status-icon" style={{ background: "#fff" }}>
              {overallLevel === "danger" ? <AlertTriangle size={20} color="var(--red)" /> : overallLevel === "watch" ? <Info size={20} color="var(--amber)" /> : <ShieldCheck size={20} color="var(--green)" />}
            </div>
            <div>
              <div className="wa-status-title" style={{ color: STATUS_COPY[overallLevel].color }}>
                {overallLevel === "danger" ? "Action needed" : overallLevel === "watch" ? "Caution in one area" : "All areas normal"}
              </div>
              <div className="wa-status-sub">
                {overallLevel === "danger" ? `${dangerZone.name} needs attention right now.` : overallLevel === "watch" ? "Keep an eye on the flagged area below." : "No unusual readings across the plant right now."}
              </div>
            </div>
          </div>
        </div>

        <div className="wa-body">
          {tab === "home" && (
            <>
              <div className="wa-section-title">Plant areas</div>
              {scored.map(z => {
                const Icon = ZONE_ICONS[z.id];
                const c = STATUS_COPY[z.severity];
                const open = expandedZone === z.id;
                return (
                  <div className="wa-card" key={z.id}>
                    <div className="wa-zone-row" onClick={() => setExpandedZone(open ? null : z.id)}>
                      <div className="wa-zone-icon" style={{ background: c.bg }}><Icon size={20} color={c.color} /></div>
                      <div style={{ flex: 1 }}>
                        <div className="wa-zone-name">{z.name}</div>
                        <div className="wa-zone-sub">{z.permitInZone ? z.permitInZone.label : "No active work permit"}</div>
                      </div>
                      <StatusPill level={z.severity} />
                      {open ? <ChevronUp size={18} className="wa-chevron" /> : <ChevronDown size={18} className="wa-chevron" />}
                    </div>
                    {open && (
                      <div className="wa-detail">
                        <div className="wa-detail-row">
                          <div className="wa-detail-label">Gas level</div>
                          <GasBar value={z.gas} level={z.severity} />
                        </div>
                        {z.eta && z.severity !== "danger" && (
                          <div className="wa-detail-note">Levels are rising. At this rate it could reach a dangerous level in about {z.eta} minutes — being watched closely.</div>
                        )}
                        {z.severity === "danger" && (
                          <div className="wa-detail-note" style={{ background: "var(--red-bg)", color: "#8f1d1d" }}>
                            Gas is high{z.permitInZone ? ` and ${z.permitInZone.label.toLowerCase()} is happening in this same area` : ""}. Please stay clear and let your supervisor know.
                          </div>
                        )}
                        <div className="wa-tech-toggle" onClick={() => setShowTechFor(s => ({ ...s, [z.id]: !s[z.id] }))}>
                          {showTechFor[z.id] ? "Hide readings" : "Show exact readings"}
                        </div>
                        {showTechFor[z.id] && (
                          <div className="wa-tech-box">gas index {Math.round(z.gas)} · temp {Math.round(z.temp)}°C · combined risk score {z.score}/100</div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              <div className="wa-section-title" style={{ marginTop: 18 }}>Try it live</div>
              <div className="wa-card">
                <div style={{ fontSize: 12.5, color: "var(--ink-dim)", lineHeight: 1.5, marginBottom: 10 }}>
                  {demoRamping
                    ? "Gas is rising in the Coke Oven Area right now — watch the card above."
                    : "Run a live scenario to see the system detect a compound risk and respond, end to end."}
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button className="wa-big-btn calm" style={{ flex: 1 }} onClick={runDemoScenario} disabled={demoRamping || emergency.status === "running"}>
                    <AlertTriangle size={16} /> {demoRamping ? "Scenario running…" : "Run Demo Scenario"}
                  </button>
                  <button className="wa-ghost-btn" onClick={resetDemo}>Reset</button>
                </div>
              </div>
            </>
          )}

          {tab === "alerts" && (
            <>
              <div className="wa-section-title">Alerts</div>
              {alerts.length === 0 && <div className="wa-empty">No alerts yet. You'll see a message here the moment anything needs your attention.</div>}
              {alerts.map(a => {
                const c = STATUS_COPY[a.severity];
                return (
                  <div className="wa-card wa-alert-card" key={a.id}>
                    <div className="wa-alert-icon" style={{ background: c.bg }}>
                      {a.severity === "danger" ? <AlertTriangle size={17} color={c.color} /> : <Info size={17} color={c.color} />}
                    </div>
                    <div>
                      <div className="wa-alert-text">{a.message}</div>
                      <div className="wa-alert-time">{timeAgo(a.ts)}</div>
                    </div>
                  </div>
                );
              })}
            </>
          )}

          {tab === "permits" && (
            <>
              <div className="wa-section-title">Active work permits {flaggedCount > 0 && `· ${flaggedCount} flagged`}</div>
              {permits.map(p => {
                const zone = ZONE_DEFS.find(z => z.id === p.zone);
                return (
                  <div className="wa-card" key={p.id}>
                    <div className="wa-permit-top">
                      <div className="wa-permit-title">{p.label}</div>
                      <StatusPill level={p.flagged ? "danger" : "safe"} />
                    </div>
                    <div className="wa-permit-meta">{zone.name} · {p.crew} · Permit {p.id}</div>
                    {p.flagged && (
                      <div className="wa-permit-warning"><AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} /> {p.flagReason}</div>
                    )}
                  </div>
                );
              })}
            </>
          )}

          {tab === "report" && (
            <>
              {emergency.status === "idle" && (
                <div className="wa-card" style={{ textAlign: "center", padding: "22px 16px" }}>
                  <ShieldCheck size={30} color="var(--green)" style={{ marginBottom: 8 }} />
                  <div style={{ fontWeight: 600, fontSize: 14.5 }}>No emergency right now</div>
                  <div style={{ fontSize: 12.5, color: "var(--ink-dim)", marginTop: 4 }}>If that changes, this screen will guide you automatically.</div>
                </div>
              )}

              {emergency.status === "suggested" && (
                <div className="wa-card">
                  <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                    <AlertTriangle size={20} color="var(--red)" style={{ flexShrink: 0, marginTop: 1 }} />
                    <div style={{ fontSize: 13.5, lineHeight: 1.5 }}>
                      <strong>{ZONE_DEFS.find(z => z.id === emergency.zoneId)?.name}</strong> needs attention right now. Tap below to alert the safety team and start the response.
                    </div>
                  </div>
                  <button className="wa-big-btn" style={{ marginTop: 14 }} onClick={() => runEmergencyResponse(emergency.zoneId)}>
                    <Siren size={17} /> Start Emergency Response
                  </button>
                </div>
              )}

              {(emergency.status === "running" || emergency.status === "complete") && (
                <div className="wa-card">
                  <div style={{ fontSize: 13.5, marginBottom: 6 }}>
                    <strong>{ZONE_DEFS.find(z => z.id === emergency.zoneId)?.name}</strong> — {emergency.status === "complete" ? <span style={{ color: "var(--green)", fontWeight: 600 }}>Response complete</span> : <span style={{ color: "var(--amber)", fontWeight: 600 }}>In progress…</span>}
                  </div>
                  {emergency.steps.map((s, i) => (
                    <div className="wa-timeline-step" key={i}>
                      <div className={`wa-timeline-dot ${s.done ? "done" : ""}`}>{s.done && <CheckCircle2 size={14} color="var(--green)" />}</div>
                      <div className={`wa-timeline-label ${s.done ? "done" : ""}`}>{s.label}</div>
                    </div>
                  ))}
                  {emergency.status === "complete" && (
                    <div className="wa-detail-note" style={{ marginTop: 6 }}>Everyone has been alerted and help was sent. A supervisor will follow up with you shortly.</div>
                  )}
                </div>
              )}

              <div className="wa-section-title" style={{ marginTop: 18 }}>See something unsafe?</div>
              <div className="wa-card">
                <textarea className="wa-textarea" placeholder="Describe what you're seeing — location, what's happening…" value={reportText} onChange={e => setReportText(e.target.value)} />
                <button className="wa-send-btn" onClick={submitReport}><Send size={14} /> Send to safety team</button>
              </div>
              {myReports.map(r => (
                <div className="wa-card" key={r.id}>
                  <div style={{ fontSize: 13, lineHeight: 1.5 }}>{r.text}</div>
                  <div className="wa-alert-time" style={{ marginTop: 6 }}><CheckCircle2 size={12} color="var(--green)" style={{ verticalAlign: -2, marginRight: 4 }} />Sent {timeAgo(r.ts)} · safety team notified</div>
                </div>
              ))}
            </>
          )}
        </div>

        <div className="wa-nav">
          {[
            { id: "home", label: "Home", icon: <HomeIcon size={20} /> },
            { id: "alerts", label: "Alerts", icon: <Bell size={20} />, badge: unreadCount },
            { id: "permits", label: "Permits", icon: <ClipboardList size={20} />, badge: flaggedCount },
            { id: "report", label: "Report", icon: <Siren size={20} />, badge: emergency.status === "suggested" ? 1 : 0 },
          ].map(n => (
            <div key={n.id} className={`wa-nav-item ${tab === n.id ? "active" : ""}`} onClick={() => setTab(n.id)}>
              {n.icon}
              {n.label}
              {n.badge > 0 && <span className="wa-nav-badge">{n.badge}</span>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
