# IoT ingest — chạy bộ case của Nga end-to-end (Phase 1)

- Thời điểm: 27/11/2026 15:39 (giờ Bangkok, UTC+7) · commit d303e06 trở đi
- Môi trường: `next start` cục bộ, `DATA_SOURCE=postgres`, PG17 + PostGIS, migration 0001→0004 (DB `mig_a`)
- Chuẩn bị: import `fixtures/excel/valid/v01_basic.xlsx` qua `/api/import` (tạo rig `E2E-TEST-NGA-RIG01` ↔ `iot_device_id=E2E-TEST-NGA-DEV01`)
- Runner: `drillhub-qa/scripts/run_ingest_cases.py --ts-shift` → **112 case, 0 FAIL (0 P0)**

Kiểm tra thêm trực tiếp trên DB (rig `E2E-TEST-NGA-RIG02`):
- 1 bản ghi hợp lệ → `accepted=1`, lưu `iot_reading`, rig cập nhật `status/last_seen_at/last_location`.
- Gửi lại cùng `(device_id, ts)` giá trị khác → `accepted=0, rejected=1, duplicates=1`, giữ bản ghi đầu tiên.
- Batch có trùng trong batch + 1 ts sai + `down`/`offline` → `accepted=2, rejected=2`, lỗi theo `index` với `reason=duplicate|invalid`.
- Bản ghi cũ hơn (`offline`, 30 phút trước) đến sau **không** ghi đè trạng thái rig (rig vẫn `down` theo bản mới nhất).
- Sau ingest, đánh giá cảnh báo chạy ngay: tạo `geofence` (ngoài vùng > 200 m) và `iot_silence`.

Kết quả runner gốc:

| result | pri | id | status | expected | name | verify manually |
|---|---|---|---|---|---|---|
| PASS | P0 | IOT-A01 | [401] | [401, 403] | no API key |  |
| PASS | P0 | IOT-A02 | [401] | [401, 403] | wrong API key |  |
| PASS | P0 | IOT-A03 | [401] | [401, 403] | empty API key header |  |
| PASS | P1 | IOT-A04 | [401] | [401, 403] | API key only in query string |  |
| PASS | P0 | IOT-A05 | [202] | [202] | valid key + valid 1-reading batch | 202; accepted=1 rejected=0; 1 row in iot_reading for mapped rig, values equal; rig.status/last_seen/last_location updated if ts is newer |
| PASS | P2 | IOT-A06 | [202] | [401, 403, 202] | valid key with trailing space |  |
| PASS | P1 | IOT-A07 | [401] | [401, 403] | valid key upper-cased |  |
| PASS | P2 | IOT-A08 | [401] | [401, 403] | key prefix (first 8 chars) |  |
| PASS | P1 | IOT-A09-GET | [405] | [405, 404, 401, 403] | method GET |  |
| PASS | P1 | IOT-A09-PUT | [405] | [405, 404, 401, 403] | method PUT |  |
| PASS | P1 | IOT-A09-DELETE | [405] | [405, 404, 401, 403] | method DELETE |  |
| PASS | P1 | IOT-A09-PATCH | [405] | [405, 404, 401, 403] | method PATCH |  |
| PASS | P0 | IOT-A10 | [405] | [405, 404] | GET with valid key must not list readings |  |
| PASS | P0 | IOT-P01 | [400] | [400] | legacy single-object body (no readings wrapper) |  |
| PASS | P1 | IOT-P01b | [202] | [202, 400] | legacy field names (rig, depth, rop)  |  |
| PASS | P0 | IOT-P02 | [400] | [400] | malformed JSON |  |
| PASS | P0 | IOT-P03 | [400] | [400] | empty body |  |
| PASS | P1 | IOT-P04-1 | [400] | [400] | top-level JSON null |  |
| PASS | P1 | IOT-P04-2 | [400] | [400] | top-level JSON array |  |
| PASS | P1 | IOT-P04-3 | [400] | [400] | top-level JSON string |  |
| PASS | P1 | IOT-P04-4 | [400] | [400] | top-level JSON number |  |
| PASS | P1 | IOT-P04-5 | [400] | [400] | top-level JSON bool |  |
| PASS | P2 | IOT-P05 | [202] | [400, 415, 202] | content-type text/plain with valid JSON |  |
| PASS | P2 | IOT-P05b | [202] | [400, 415, 202] | no content-type |  |
| PASS | P0 | IOT-P06-device_id | [400] | [400] | missing device_id |  |
| PASS | P0 | IOT-P06-readings | [400] | [400] | missing readings key |  |
| PASS | P0 | IOT-P06-ts | [202] | [202, 400] | missing field ts |  |
| PASS | P1 | IOT-P06-lat | [202] | [202, 400] | missing field lat |  |
| PASS | P1 | IOT-P06-lon | [202] | [202, 400] | missing field lon |  |
| PASS | P1 | IOT-P06-depth_m | [202] | [202, 400] | missing field depth_m |  |
| PASS | P1 | IOT-P06-rop_m_h | [202] | [202, 400] | missing field rop_m_h |  |
| PASS | P1 | IOT-P06-torque_knm | [202] | [202, 400] | missing field torque_knm |  |
| PASS | P1 | IOT-P06-pressure_bar | [202] | [202, 400] | missing field pressure_bar |  |
| PASS | P1 | IOT-P06-rpm | [202] | [202, 400] | missing field rpm |  |
| PASS | P0 | IOT-P06-status | [202] | [202, 400] | missing field status |  |
| PASS | P0 | IOT-P07-01 | [400] | [400] | wrong type device_id=123 |  |
| PASS | P0 | IOT-P07-02 | [400] | [400] | wrong type device_id=null |  |
| PASS | P0 | IOT-P07-03 | [400] | [400] | wrong type device_id=[] |  |
| PASS | P0 | IOT-P07-04 | [400] | [400] | wrong type device_id={} |  |
| PASS | P0 | IOT-P07-05 | [202] | [202, 400] | wrong type ts=1732681800 |  |
| PASS | P0 | IOT-P07-06 | [202] | [202, 400] | wrong type ts=true |  |
| PASS | P0 | IOT-P07-07 | [202] | [202, 400] | wrong type ts=null |  |
| PASS | P0 | IOT-P07-08 | [202] | [202, 400] | wrong type ts="not-a-date" |  |
| PASS | P0 | IOT-P07-09 | [202] | [202, 400] | wrong type ts="2026-13-45T99:99:99Z" |  |
| PASS | P1 | IOT-P07-10 | [202] | [202, 400] | wrong type lat="abc" |  |
| PASS | P1 | IOT-P07-11 | [202] | [202, 400] | wrong type lat=null |  |
| PASS | P1 | IOT-P07-12 | [202] | [202, 400] | wrong type lat=true |  |
| PASS | P1 | IOT-P07-13 | [202] | [202, 400] | wrong type lat=[] |  |
| PASS | P1 | IOT-P07-14 | [202] | [202, 400] | wrong type lon="abc" |  |
| PASS | P1 | IOT-P07-15 | [202] | [202, 400] | wrong type lon=null |  |
| PASS | P1 | IOT-P07-16 | [202] | [202, 400] | wrong type lon={} |  |
| PASS | P0 | IOT-P07-17 | [202] | [202, 400] | wrong type depth_m="abc" |  |
| PASS | P0 | IOT-P07-18 | [202] | [202, 400] | wrong type depth_m=null |  |
| PASS | P0 | IOT-P07-19 | [202] | [202, 400] | wrong type depth_m=true |  |
| PASS | P1 | IOT-P07-20 | [202] | [202, 400] | wrong type rop_m_h="fast" |  |
| PASS | P1 | IOT-P07-21 | [202] | [202, 400] | wrong type rop_m_h=null |  |
| PASS | P1 | IOT-P07-22 | [202] | [202, 400] | wrong type torque_knm="x" |  |
| PASS | P1 | IOT-P07-23 | [202] | [202, 400] | wrong type torque_knm=null |  |
| PASS | P1 | IOT-P07-24 | [202] | [202, 400] | wrong type pressure_bar="x" |  |
| PASS | P1 | IOT-P07-25 | [202] | [202, 400] | wrong type pressure_bar=null |  |
| PASS | P1 | IOT-P07-26 | [202] | [202, 400] | wrong type rpm="x" |  |
| PASS | P1 | IOT-P07-27 | [202] | [202, 400] | wrong type rpm=null |  |
| PASS | P0 | IOT-P07-28 | [202] | [202, 400] | wrong type status=1 |  |
| PASS | P0 | IOT-P07-29 | [202] | [202, 400] | wrong type status=null |  |
| PASS | P0 | IOT-P07-30 | [202] | [202, 400] | wrong type status=true |  |
| PASS | P0 | IOT-P07-31 | [202] | [202, 400] | wrong type status="running" |  |
| PASS | P0 | IOT-P07-32 | [202] | [202, 400] | wrong type status="down" |  |
| PASS | P0 | IOT-P07-33 | [202] | [202, 400] | wrong type status="offline" |  |
| PASS | P0 | IOT-P07-34 | [202] | [202, 400] | wrong type status="DRILLING" |  |
| PASS | P1 | IOT-P08 | [400] | [202, 400] | NaN literal |  |
| PASS | P1 | IOT-P08b | [400] | [202, 400] | Infinity literal |  |
| PASS | P0 | IOT-P10-01 | [202] | [202, 400] | out of range lat=90.0001 |  |
| PASS | P0 | IOT-P10-02 | [202] | [202, 400] | out of range lat=-90.5 |  |
| PASS | P0 | IOT-P10-03 | [202] | [202, 400] | out of range lon=180.5 |  |
| PASS | P0 | IOT-P10-04 | [202] | [202, 400] | out of range lon=-181 |  |
| PASS | P0 | IOT-P10-05 | [202] | [202, 400] | out of range depth_m=-0.01 |  |
| PASS | P0 | IOT-P10-06 | [202] | [202, 400] | out of range depth_m=1000000000.0 |  |
| PASS | P1 | IOT-P10-07 | [202] | [202, 400] | out of range rop_m_h=-1 |  |
| PASS | P1 | IOT-P10-08 | [202] | [202, 400] | out of range rop_m_h=1000000.0 |  |
| PASS | P1 | IOT-P10-09 | [202] | [202, 400] | out of range rpm=-5 |  |
| PASS | P1 | IOT-P10-10 | [202] | [202, 400] | out of range rpm=1000000.0 |  |
| PASS | P1 | IOT-P10-11 | [202] | [202, 400] | out of range torque_knm=-1 |  |
| PASS | P1 | IOT-P10-12 | [202] | [202, 400] | out of range pressure_bar=-1 |  |
| PASS | P1 | IOT-P10-13 | [202] | [202, 400] | out of range pressure_bar=1000000000.0 |  |
| PASS | P2 | IOT-P10-edge-lat90 | [202] | [202, 400] | boundary lat=90 / lon=180 |  |
| PASS | P1 | IOT-P10-zero | [202] | [202] | all-zero metrics (idle) |  |
| PASS | P0 | IOT-P11 | [400] | [400] | unknown device_id |  |
| PASS | P1 | IOT-P12a | [413] | [413, 400] | oversized body 1 MB |  |
| PASS | P0 | IOT-P12b | [413] | [413] | oversized body just over 4.5 MB (platform) / 10 MB |  |
| PASS | P1 | IOT-P13a | [202] | [400, 202] | ts 1 day in future |  |
| PASS | P1 | IOT-P13b | [202] | [400, 202] | ts year 1970 |  |
| PASS | P1 | IOT-P13c | [202] | [400, 202] | ts without timezone |  |
| PASS | P0 | IOT-P13d | [202] | [202] | ts with +07:00 offset | stored instant == 2026-11-27T04:30:00Z |
| PASS | P2 | IOT-P13e | [202] | [202, 400] | ts epoch ms as number |  |
| PASS | P0 | IOT-P14 | [202, 202] | [202] | duplicate (device, ts) twice | exactly 1 row; both calls 202 (idempotent). unique(rig_id,ts) exists. Q-IOT7 (first-write vs overwrite) still open. |
| PASS | P1 | IOT-P14b | [202] | [202, 400] | duplicate (device, ts) with DIFFERENT values |  |
| PASS | P0 | IOT-P15a | [202] | [202] | out-of-order newer first | then POST 04:45:00Z: both stored; last_location/last_seen still from 04:50; charts sorted by ts |
| PASS | P0 | IOT-P15b | [202] | [202] | out-of-order older arrives later |  |
| PASS | P0 | IOT-P17 | [400] | [400] | injection in device_id |  |
| PASS | P0 | IOT-P18 | [202] | [202, 400] | extra/privileged fields ignored |  |
| PASS | P2 | IOT-P19 | [400] | [400] | unicode/emoji in device_id |  |
| PASS | P0 | IOT-B01 | [202] | [202] | batch of 50 valid readings | 202 accepted=50 rejected=0 |
| PASS | P1 | IOT-B02 | [400] | [400] | batch: empty list |  |
| PASS | P0 | IOT-B03 | [202] | [202] | batch: 1 bad among 10 good |  |
| PASS | P1 | IOT-B04 | [202] | [202] | batch: 5 identical readings | 1 row; accepted/rejected documented |
| PASS | P0 | IOT-B05 | [202] | [202] | batch exactly 500 (max) |  |
| PASS | P0 | IOT-B05b | [413] | [400, 413] | batch 501 (over max) |  |
| PASS | P1 | IOT-B06 | [413] | [413, 400] | batch 20000 (>> max, large body) |  |
| PASS | P1 | IOT-B07 | [202] | [202] | batch of 2 valid readings (sanity) | accepted=2 |
| PASS | P2 | IOT-R01 | [202] | [202, 429] | burst 60 valid requests in <5 s (rate-limit probe) |  |
| PASS | P0 | IOT-L01 | [400] | [400] | error body hygiene: no stack, SQL, key, env names |  |
| PASS | P0 | IOT-L02 | [202] | [202] | after a valid ingest, alert evaluation is triggered (item 7) | a geofence alert_event is created (or queued) without waiting for daily cron |
