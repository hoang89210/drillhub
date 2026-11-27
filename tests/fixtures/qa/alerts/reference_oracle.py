#!/usr/bin/env python3
"""Alert oracle locked to DECISIONS.md (items 5-7 + Bổ sung 11:55).
Comparisons are strict '>' / '<' as written: stop > 2h continuous in shift; recovery < 85%;
RQD < 25% (info only); IoT silence > 15 min when drilling; delay > 20% with planned>=5 m;
over-design > design+0.5 m; geofence distance outside > 200 m. SPT anomaly: item 5.
"""
from __future__ import annotations
import json, os, math
from datetime import date
from decimal import Decimal

# All default thresholds LOCKED by DECISIONS.md "Bổ sung 11:55". Comparisons are strict > / <.
DEFAULTS = {
    "schedule_delay_pct": 20,          # LOCKED (item 6 + 11:55)
    "min_planned_m": 5,                # LOCKED
    "rig_stop_hours": 2,               # LOCKED: > 2h continuous in the shift
    "core_recovery_min_pct": 85,       # LOCKED: < 85%
    "rqd_min_pct": 25,                 # LOCKED: < 25%, severity=info only
    "no_iot_minutes": 15,              # LOCKED: > 15 min AND rig_status == drilling
    "over_design_tolerance_m": 0.5,    # LOCKED: alert iff actual > design + 0.5
    "geofence_buffer_m": 200,          # LOCKED: alert iff distance outside polygon > 200 m
    "geofence_polygon_lonlat": [[106.700, 10.775], [106.710, 10.775], [106.710, 10.785], [106.700, 10.785]],
}

def elapsed_ratio(start: date, end: date, as_of: date):
    """LOCKED shape: planned_m = design * ratio over [start,end].
    OPEN (Q-AL7b): day-count is (as_of-start).days / (end-start).days, clamped to [0,1].
    On the start date ratio=0; on the end date ratio=1. Equal start/end -> None (no crash, no alert).
    """
    if start is None or end is None: return None
    span = (end - start).days
    if span <= 0: return None
    return max(0.0, min(1.0, (as_of - start).days / span))

def planned_m(design, start, end, as_of):
    r = elapsed_ratio(start, end, as_of)
    if r is None or design is None: return None
    return design * r

def r1(i, p=DEFAULTS):
    plan = i.get("planned_m")
    if plan is None:
        plan = planned_m(i["design_m"], i["start"], i["end"], i["as_of"])
    if plan is None or Decimal(str(plan)) < Decimal(str(p["min_planned_m"])):
        return False
    return (Decimal(str(plan)) - Decimal(str(i["actual_m"]))) / Decimal(str(plan)) * 100 > Decimal(str(p["schedule_delay_pct"]))

def r2(i, p=DEFAULTS):
    # LOCKED: continuous stop duration in the current shift, strict >
    return Decimal(str(i["current_stop_minutes"])) > Decimal(str(p["rig_stop_hours"])) * 60

def r3(i, p=DEFAULTS):
    if i["core_recovery_pct"] is None:
        return False
    return Decimal(str(i["core_recovery_pct"])) < Decimal(str(p["core_recovery_min_pct"]))

def r8(i, p=DEFAULTS):
    """LOCKED: RQD < 25% fires an *info* alert only (not warning/critical)."""
    if i.get("rqd_pct") is None:
        return False
    return Decimal(str(i["rqd_pct"])) < Decimal(str(p["rqd_min_pct"]))

def parse_spt_n(raw):
    """LOCKED mapping: int 0-100 kept; 'R' or '50/15cm' => N=50, refusal=True; raw preserved."""
    if raw is None: return None, False
    if isinstance(raw, (int, float)) and not isinstance(raw, bool):
        n = int(raw)
        if 0 <= n <= 100: return n, False
        return None, False  # invalid, must not 500
    s = str(raw).strip()
    if s.upper() == "R" or s.upper() == "REFUSAL":
        return 50, True
    if "/" in s and s.split("/")[0].strip().isdigit():  # '50/15cm'
        return 50, True
    if s.isdigit():
        n = int(s)
        if 0 <= n <= 100: return n, False
    return None, False

def r4(i, p=DEFAULTS):
    """LOCKED: abnormal = refusal at depth < 5 m OR N drop > 50% vs nearest overlying same soil type OR N > 50."""
    n, refusal = i.get("n"), i.get("refusal")
    if n is None and "raw" in i:
        n, refusal = parse_spt_n(i["raw"])
    if n is None and not refusal:
        return False
    if refusal and i.get("depth_m") is not None and i["depth_m"] < 5:
        return True
    if n is not None and n > 50:
        return True
    prev = i.get("prev_same_type_n")
    if n is not None and prev is not None and prev > 0 and (prev - n) / prev * 100 > 50:
        return True
    return False

def r5(i, p=DEFAULTS):
    # LOCKED: exceed design by *more than* 0.5 m
    return Decimal(str(i["actual_depth_m"])) > Decimal(str(i["design_depth_m"])) + Decimal(str(p["over_design_tolerance_m"]))

def r6(i, p=DEFAULTS):
    # LOCKED: only when rig_status == drilling, silence > 15 min
    if i.get("rig_status") != "drilling":
        return False
    if i.get("minutes_since_last_reading") is None:
        return False
    return Decimal(str(i["minutes_since_last_reading"])) > Decimal(str(p["no_iot_minutes"]))

def inside(pt, poly):
    x, y = pt; n = len(poly); c = False
    for k in range(n):
        x1, y1 = poly[k]; x2, y2 = poly[(k + 1) % n]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c

def on_edge(pt, poly):
    x, y = pt; n = len(poly)
    for k in range(n):
        x1, y1 = poly[k]; x2, y2 = poly[(k + 1) % n]
        if abs((x2 - x1) * (y - y1) - (y2 - y1) * (x - x1)) < 1e-12 and min(x1, x2) - 1e-12 <= x <= max(x1, x2) + 1e-12 and min(y1, y2) - 1e-12 <= y <= max(y1, y2) + 1e-12:
            return True
    return False



def _to_xy_m(lon, lat, lon0, lat0):
    # local equirectangular metres relative to (lon0, lat0)
    mx = (lon - lon0) * math.cos(math.radians(lat0)) * 111_320.0
    my = (lat - lat0) * 111_320.0
    return mx, my

def dist_point_to_segment_m(lon, lat, lon1, lat1, lon2, lat2):
    ax, ay = _to_xy_m(lon1, lat1, lon, lat)
    bx, by = _to_xy_m(lon2, lat2, lon, lat)
    abx, aby = bx - ax, by - ay
    L2 = abx * abx + aby * aby
    t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((-ax) * abx + (-ay) * aby) / L2))
    return math.hypot(ax + t * abx, ay + t * aby)

def distance_outside_m(lon, lat, poly):
    if inside((lon, lat), poly) or on_edge((lon, lat), poly):
        return 0.0
    n = len(poly)
    return min(dist_point_to_segment_m(lon, lat, *poly[k], *poly[(k + 1) % n]) for k in range(n))

def offset_from_west_edge(metres, lat=10.780, west_lon=106.700):
    """Point due west of the west edge, `metres` outside (or negative = inside)."""
    lon = west_lon - metres / (111_320.0 * math.cos(math.radians(lat)))
    return lon, lat

def r7(i, p=DEFAULTS):
    # LOCKED: alert iff the point is more than 200 m outside the project polygon.
    # Inside or on-edge => distance 0 => no alert.
    poly = p["geofence_polygon_lonlat"]
    d = i.get("distance_outside_m")
    if d is None:
        d = distance_outside_m(i["lon"], i["lat"], poly)
        i["distance_outside_m"] = d
    return Decimal(str(d)) > Decimal(str(p["geofence_buffer_m"]))

RULES = {"R1_schedule_delay": r1, "R2_rig_stop": r2, "R3_core_recovery": r3, "R4_spt_abnormal": r4,
         "R5_depth_exceeds_design": r5, "R6_no_iot_data": r6, "R7_geofence": r7, "R8_rqd_low": r8}

C = []
def add(rule, cid, name, inp, note="", ambiguous=False, pri="P1"):
    # dates in inp may be date objects — convert later
    C.append({"id": cid, "rule": rule, "name": name, "input": inp, "expected_alert": RULES[rule](inp),
              "ambiguous": ambiguous, "note": note, "priority": pri})

ASOF, START, END = date(2026, 11, 27), date(2026, 11, 20), date(2026, 11, 30)

# ---- R1 LOCKED formula ----
# planned = design * 0.7 on 27/11 with start 20/11 end 30/11
# Choose design=20 => planned=14. 20% of 14 = 2.8, so actual=11.2 is exactly 20% behind.
# (14-11.2)/14 = 0.2
def inp_delay(actual, design=20, start=START, end=END, as_of=ASOF, **k):
    d = {"design_m": design, "start": start, "end": end, "as_of": as_of, "actual_m": actual}
    d.update(k)
    d["planned_m"] = planned_m(design, start, end, as_of)
    return d

add("R1_schedule_delay", "AL-R1-01", "below 20% (actual 12 / planned 14 = 14.3% behind)", inp_delay(12), pri="P0")
add("R1_schedule_delay", "AL-R1-02", "AT 20% (actual 11.2 / planned 14)", inp_delay(11.2), "LOCKED strict '>' => no alert", pri="P0")
add("R1_schedule_delay", "AL-R1-03", "just above 20% (actual 11.19)", inp_delay(11.19), pri="P0")
add("R1_schedule_delay", "AL-R1-04", "well above (actual 0 / planned 14 = 100%)", inp_delay(0), pri="P0")
add("R1_schedule_delay", "AL-R1-05", "on plan (actual=planned=14)", inp_delay(14), pri="P0")
add("R1_schedule_delay", "AL-R1-06", "ahead of plan (actual 20 > 14)", inp_delay(20), pri="P0")
add("R1_schedule_delay", "AL-R1-07", "planned < 5 m (design=5, early in plan: as_of=start+1 => planned=0.5)",
    inp_delay(0, design=5, as_of=date(2026, 11, 21)), "LOCKED: planned>=5 required, no alert even if 100% behind", pri="P0")
add("R1_schedule_delay", "AL-R1-08", "planned exactly 5 m, 100% behind",
    inp_delay(0, design=5, start=date(2026, 11, 20), end=date(2026, 11, 25), as_of=date(2026, 11, 25)),
    "ratio=1, planned=5, (5-0)/5=100%>20 => alert", pri="P0")
add("R1_schedule_delay", "AL-R1-09", "start==end (zero span)", inp_delay(0, start=START, end=START),
    "must not divide by zero / NaN; no alert", pri="P0")
add("R1_schedule_delay", "AL-R1-10", "as_of before start", inp_delay(0, as_of=date(2026, 11, 19)),
    "planned=0 < 5 => no alert", pri="P1")
add("R1_schedule_delay", "AL-R1-11", "as_of after end, not finished (design 20, actual 10)",
    inp_delay(10, as_of=date(2026, 12, 5)), "planned=20, delay=50% => alert", pri="P1")
add("R1_schedule_delay", "AL-R1-12", "v01 BH06: design 25 planned 17.5 actual 12 => 31.43%",
    inp_delay(12, design=25), pri="P0")
add("R1_schedule_delay", "AL-R1-13", "project aggregate v01: planned 185.5 actual 174 => 6.20% (no alert)",
    {"planned_m": 185.5, "actual_m": 174, "design_m": 265, "start": START, "end": END, "as_of": ASOF},
    "LOCKED: also evaluated at project aggregate", pri="P0")

# ---- R2 LOCKED: > 2 h continuous in the shift ----
for k, (m, nm) in enumerate([(119, "119 min (below 2h)"), (120, "AT 2h (120 min)"), (121, "121 min"), (0, "running (0)"), (600, "10 h")], 1):
    add("R2_rig_stop", f"AL-R2-{k:02d}", nm, {"current_stop_minutes": m},
        "LOCKED: máy dừng > 2 giờ liên tục trong ca (strict >).", pri="P0" if k in (1, 2, 3) else "P1")
add("R2_rig_stop", "AL-R2-06", "two 1h stops, 5 min apart (not continuous)", {"current_stop_minutes": 55},
    "LOCKED semantics: 'liên tục trong ca' — summed 2h with a gap does not alert; input is the current continuous duration.", pri="P0")

# ---- R3 LOCKED: core_recovery < 85% ----
# Q-AL10 still open (per session row vs borehole average) — these cases treat the input value as the figure under test.
for k, (v, nm) in enumerate([(84.9, "below 85"), (85.0, "AT 85"), (85.1, "above"), (100, "100%"), (0, "0%"), (None, "no value")], 1):
    add("R3_core_recovery", f"AL-R3-{k:02d}", nm, {"core_recovery_pct": v},
        "LOCKED: core_recovery < 85% (strict). Q-AL10 (session vs average) still open.", pri="P0" if k in (1, 2, 3) else "P1")

# ---- R8 LOCKED: RQD < 25%, severity=info only (new in 11:55) ----
for k, (v, nm) in enumerate([(24.9, "below 25"), (25.0, "AT 25"), (25.1, "above"), (0, "0%"), (100, "100%"), (None, "no value")], 1):
    add("R8_rqd_low", f"AL-R8-{k:02d}", nm, {"rqd_pct": v},
        "LOCKED: RQD < 25% fires an info-level alert only (not warning/critical). 0001 kind CHECK has no low_rqd — needs 0003.",
        pri="P0" if k in (1, 2, 3) else "P1")

# ---- R4 LOCKED ----
add("R4_spt_abnormal", "AL-R4-01", "N=49 (not >50, no other clause)", {"n": 49, "refusal": False, "depth_m": 6, "prev_same_type_n": 49}, pri="P0")
add("R4_spt_abnormal", "AL-R4-02", "N=50 AT (not >50)", {"n": 50, "refusal": False, "depth_m": 6, "prev_same_type_n": 50}, pri="P0")
add("R4_spt_abnormal", "AL-R4-03", "N=51 >50", {"n": 51, "refusal": False, "depth_m": 6}, pri="P0")
add("R4_spt_abnormal", "AL-R4-04", "raw 'R' at 2.0 m (<5) => N=50 refusal", {"raw": "R", "depth_m": 2.0}, "LOCKED mapping + refusal<5m", pri="P0")
add("R4_spt_abnormal", "AL-R4-05", "raw 'R' at 5.0 m (not <5)", {"raw": "R", "depth_m": 5.0}, "N=50, refusal, depth not <5, N not >50 => no", pri="P0")
add("R4_spt_abnormal", "AL-R4-06", "raw '50/15cm' at 8.0 m", {"raw": "50/15cm", "depth_m": 8.0}, "N=50 refusal, depth>=5 => no", pri="P0")
add("R4_spt_abnormal", "AL-R4-07", "raw '50/15cm' at 4.9 m", {"raw": "50/15cm", "depth_m": 4.9}, "refusal <5m => alert", pri="P0")
add("R4_spt_abnormal", "AL-R4-08", "drop 52.5% same type (40 -> 19)", {"n": 19, "refusal": False, "depth_m": 17, "prev_same_type_n": 40, "soil_type": "CL"}, pri="P0")
add("R4_spt_abnormal", "AL-R4-09", "drop exactly 50% (40 -> 20) same type", {"n": 20, "refusal": False, "depth_m": 19, "prev_same_type_n": 40, "soil_type": "CL"}, "strict '>' 50%", pri="P0")
add("R4_spt_abnormal", "AL-R4-10", "drop 52.5% but different soil type (no prev_same_type)",
    {"n": 19, "refusal": False, "depth_m": 17, "prev_same_type_n": None, "soil_type": "SM"},
    "nearest overlying SAME type only (Q-AL1b: skip other types vs only immediate layer)", pri="P0")
add("R4_spt_abnormal", "AL-R4-11", "N=0 (very soft), no prev", {"n": 0, "refusal": False, "depth_m": 6, "prev_same_type_n": None}, pri="P1")
add("R4_spt_abnormal", "AL-R4-12", "no value", {"n": None, "refusal": False, "depth_m": 6}, pri="P1")
add("R4_spt_abnormal", "AL-R4-13", "invalid raw 'abc' must not 500 / not alert", {"raw": "abc", "depth_m": 3},
    "LOCKED: validate before insert", pri="P0")

# ---- R5 LOCKED: actual > design + 0.5 m ----
for k, (v, nm, pri, amb) in enumerate([
    (29.9, "0.6 m below design", "P1", False),
    (30.0, "AT design depth", "P0", False),
    (30.01, "1 cm over (inside 0.5 m tolerance) — was alert before 11:55, now NO", "P0", False),
    (30.5, "AT +0.5 m tolerance", "P0", False),
    (30.51, "1 cm past +0.5 m", "P0", False),
    (30.6, "0.1 m past +0.5 m", "P1", False),
    (45, "far over", "P1", False),
], 1):
    add("R5_depth_exceeds_design", f"AL-R5-{k:02d}", nm,
        {"actual_depth_m": v, "design_depth_m": 30},
        "LOCKED: vượt độ sâu thiết kế > 0.5 m (strict > design+0.5).", pri=pri)

# ---- R6 LOCKED: silence > 15 min AND status == drilling ----
for k, (m, st, nm, pri) in enumerate([
    (14, "drilling", "14 min, drilling", "P0"),
    (15, "drilling", "AT 15 min, drilling", "P0"),
    (16, "drilling", "16 min, drilling", "P0"),
    (0, "drilling", "fresh, drilling", "P1"),
    (16, "moving", "16 min, moving (NOT in scope)", "P0"),
    (500, "moving", "500 min, moving", "P1"),
    (500, "maintenance", "500 min, maintenance", "P1"),
    (500, "idle", "500 min, idle", "P1"),
], 1):
    add("R6_no_iot_data", f"AL-R6-{k:02d}", nm, {"minutes_since_last_reading": m, "rig_status": st},
        "LOCKED: im lặng IoT > 15 phút khi rig ở trạng thái drilling only (strict >).", pri=pri)

# ---- R7 LOCKED: more than 200 m outside the polygon ----
# West-edge mid point is (106.700, 10.780). Offsets computed with equirectangular metres.
_poly = DEFAULTS["geofence_polygon_lonlat"]
pts = [
    ("AL-R7-01", "centre", 106.705, 10.780, "P0", "inside => distance 0"),
    ("AL-R7-02", "1 m inside west edge", *offset_from_west_edge(-1), "P1", "inside"),
    ("AL-R7-03", "~1 m outside west edge (inside 200 m buffer) — was alert before 11:55, now NO", *offset_from_west_edge(1), "P0", "LOCKED buffer 200 m"),
    ("AL-R7-04", "199 m outside west edge (below)", *offset_from_west_edge(199), "P0", "strict > 200"),
    ("AL-R7-05", "AT 200 m outside west edge", *offset_from_west_edge(200), "P0", "strict > 200 => no alert"),
    ("AL-R7-06", "201 m outside west edge", *offset_from_west_edge(201), "P0", "just above buffer"),
    ("AL-R7-07", "exactly on west edge", 106.700, 10.780, "P0", "on-edge => distance 0 => no alert"),
    ("AL-R7-08", "exactly on vertex", 106.700, 10.775, "P1", "on-edge => distance 0"),
    ("AL-R7-09", "far outside (Ho Chi Minh swap-scale)", 107.5, 11.5, "P0", ">> 200 m"),
    ("AL-R7-10", "lat/lon swapped (centre numbers)", 10.780, 106.705, "P0", "must not pass as inside; far outside"),
    ("AL-R7-11", "(0,0) null island", 0.0, 0.0, "P1", "Q-AL6 still open (GPS no-fix). Currently ALERT because distance >> 200 m."),
]
for cid, nm, lon, lat, pri, note in pts:
    d = distance_outside_m(lon, lat, _poly)
    add("R7_geofence", cid, nm, {"lon": lon, "lat": lat, "distance_outside_m": round(d, 2)},
        note + f" (computed {d:.1f} m outside)",
        ambiguous=("Q-AL6" in note), pri=pri)

STATEFUL = [
    {"id": "AL-S-01", "priority": "P0", "name": "No-alert baseline: all metrics normal (8 rules) -> 0 open alert_event rows", "expected": "0 open events"},
    {"id": "AL-S-02", "priority": "P0", "name": "Dedup: same breached condition evaluated 3 times -> exactly 1 open event",
     "expected": "1 open event. LOCKED (11:55): partial unique on dedupe_key WHERE status<>'resolved' (open and ack share the key; retrigger allowed after resolved). 0003 is supposed to add this; 0001 still has an unconditional unique and no status column."},
    {"id": "AL-S-03", "priority": "P0", "name": "Resolve + retrigger: breach -> resolved -> breach again -> 2 events (first no longer open)",
     "expected": "2 events, 1 open, no 500. Relies on partial unique WHERE status<>'resolved' (0003)."},
    {"id": "AL-S-04", "priority": "P1", "name": "Rule disabled (enabled=false) -> no event though breached", "expected": "0 events"},
    {"id": "AL-S-05", "priority": "P1", "name": "Threshold edited (delay X 20->40) -> 25% behind no longer alerts", "expected": "no event"},
    {"id": "AL-S-06", "priority": "P1", "name": "Per-borehole vs project: BH delayed but project aggregate not (v01) -> borehole events only, no project-level event", "expected": "events for BH06-10 only (see v01_expected_kpis.json)"},
    {"id": "AL-S-07", "priority": "P1", "name": "All 8 rules breached in same evaluation -> 8 distinct open events (R8 is info-level)", "expected": "8 events; RQD one has severity=info"},
    {"id": "AL-S-08", "priority": "P1", "name": "Invalid threshold input rejected 400", "expected": "400"},
    {"id": "AL-S-09", "priority": "P0", "name": "Evaluation triggers exist: after import, after IoT batch, POST /api/cron/evaluate with CRON_SECRET, lazy iot_silence on dashboard",
     "expected": "LOCKED item 7. Preview: curl evaluate endpoint. Unauthenticated evaluate -> 401."},
    {"id": "AL-S-10", "priority": "P0", "name": "iot_silence can fire within N minutes (evaluate or dashboard lazy), not only at daily cron",
     "expected": "event appears after calling /api/cron/evaluate once the silence window is exceeded"},
]

def _ser(o):
    if isinstance(o, date): return o.isoformat()
    raise TypeError(type(o))

if __name__ == "__main__":
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "boundary_cases.json")
    payload = {
        "source": "DECISIONS.md items 5-7 + Bổ sung 11:55",
        "defaults": DEFAULTS,
        "defaults_locked": ["schedule_delay_pct", "min_planned_m", "rig_stop_hours", "core_recovery_min_pct",
                            "rqd_min_pct", "no_iot_minutes", "over_design_tolerance_m", "geofence_buffer_m",
                            "iot_silence_status=drilling", "stop_semantics=continuous in shift"],
        "defaults_open": ["Q-AL10 recovery per session vs average", "Q-AL6 GPS no-fix", "Q-AL7b elapsed-ratio day count"],
        "semantics": "strict > / < as written in 11:55",
        "cases": C,
        "stateful_cases": STATEFUL,
    }
    json.dump(payload, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=2, default=_ser)
    from collections import Counter
    print(len(C), "cases;", Counter(c["rule"] for c in C))
    for c in C:
        if c["priority"] == "P0":
            print(c["id"], c["name"], "->", "ALERT" if c["expected_alert"] else "ok")
