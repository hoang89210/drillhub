# Locked contract from /workspace/shared/drillhub/DECISIONS.md (27/11/2026)
# Do not "improve" these independently; change only when the lead updates DECISIONS.md.

Excel sheets/columns: see generate_excel.py SCHEMA (exact names, no diacritics).
Import: partial rows OK; missing required sheet/column => reject whole file; dry-run mode must not write.
UPSERT keys: borehole=(project, ma_ho); session=(project, ngay, ca, ma_may, ma_ho); soil=(ma_ho, tu_do_sau); spt=(ma_ho, do_sau); rig=(ma_may).
SPT: N int 0-100; "R" or "50/15cm" => N=50, refusal=true, keep raw. Abnormal = refusal at depth<5m OR N drop >50% vs nearest overlying same soil type OR N>50.
Delay: planned_m(t)=design_depth * elapsed_ratio(start,end); alert if planned>=5m and (planned-actual)/planned > 20% (strict). Per borehole and project aggregate.
Evaluate: after import, after IoT batch, POST /api/cron/evaluate (CRON_SECRET), lazy on dashboard for iot_silence, daily cron on prod.
IoT: POST /api/iot/ingest, header x-api-key, body {"device_id","readings":[{ts,lat,lon,depth_m,rop_m_h,torque_knm,pressure_bar,rpm,status:drilling|idle|moving|maintenance}]}, max 500, 202 + accepted/rejected counts, errors 400/401/413. device_id -> rig.iot_device_id.
Roles: admin / manager / viewer (EPC). Demo: admin@demo, manager@demo, viewer@demo. Passwords only in /workspace/secrets/drillhub-demo-accounts.
Email: QA tests with EMAIL_DRY_RUN=true only. Real send to hoang89210@gmail.com only after Hoàng approves. Never auto-send.
Upload hard limit: 4 MB, clear error.
Coords: WGS84 used as geometry; VN2000 stored raw + warning "chưa chuyển đổi".
Demo data: project.is_demo=true + banner.
password_hash never in API.
dedupe_key: partial unique WHERE status='open'.
Excel lib: exceljs or official SheetJS (not npm xlsx 0.18.5).

Thresholds LOCKED by Bổ sung 11:55 (configurable per project, strict > / <):
  máy dừng > 2 giờ liên tục trong ca
  core_recovery < 85%
  RQD < 25% (info only)
  im lặng IoT > 15 phút khi rig status = drilling
  chậm tiến độ > 20% (planned >= 5 m, formula in item 6)
  vượt độ sâu thiết kế > 0.5 m  (actual > design + 0.5)
  ra ngoài geofence > 200 m
