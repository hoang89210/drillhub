# Nhật ký hiện trạng DrillHub — đóng băng 27/11/2026, 16:57 ICT (Asia/Bangkok)

File này ghi lại điểm dừng để team quay lại sau khi anh Hoàng chốt plan mới.
Không giao việc mới cho đến khi có lệnh.

## Lệnh dừng
16:57 ICT, anh Hoàng: tạm dừng Sa, Nga (và Thọ); ghi nhật ký, đẩy Git; viết lại plan cho khớp khách pilot; chốt plan rồi mới ra lệnh tiếp, để đỡ tốn token.

Đã báo Thọ, Nga, Sa dừng. Routine báo cáo tiến độ mỗi giờ (`b-o-c-o-ti-n-team-adaptive-math-coach-m-i-gi`) đang **tạm dừng**.

## Khách pilot
Công ty CP Thế Giới Kỹ Thuật Miền Bắc — nhà thầu quan trắc.
Dự án mẫu: Khu chức năng đô thị tại 233, 233B và 235 đường Nguyễn Trãi, P. Khương Đình, Hà Nội.
CĐT: CP ĐT&PT BĐS Minh An. TVQLDA và TVGS: Core Asia. Nhà thầu thi công: Coteccons.
Tài liệu họ gửi: Excel làm việc (12 sheet) và *Báo cáo quan trắc tổng hợp tháng 7/2026* (74 trang).
File gốc của khách **không** đưa lên Git (chỉ lưu trên máy lead). Đặc tả nằm trong `docs/PLAN_TONG_THE.md` và `docs/PHAN_TICH_DU_LIEU.md`.

## Git
Repo: [hoang89210/drillhub](https://github.com/hoang89210/drillhub)

| Nhánh / PR | SHA | Trạng thái |
|---|---|---|
| `main` | `3535431` | Đã gồm PR #1 + PR #2. Tag `phase-0`, `phase-0.1`, `phase-0.2`, `phase-1`, `phase-1.1`. |
| PR #1 [ops/db-schema-vercel](https://github.com/hoang89210/drillhub/pull/1) | merge `1c9d1fe` | Đã merge, không force-push. |
| PR #2 [feat/mvp-phase0-1](https://github.com/hoang89210/drillhub/pull/2) | merge `3535431` | Đã merge. Trước khi merge, Sa merge `main` vào nhánh (`2245c9c`). |
| PR #3 [feat/admin-data-sources](https://github.com/hoang89210/drillhub/pull/3) | `8e88efe`, tag `phase-1.5` | **Đang mở, chưa merge, chưa test.** Trang `/admin/data-sources`, thư mục `test-data/`, sửa 3 lỗi P1 của Nga. |

## Production
- URL: https://drillhub-nu.vercel.app
- Deployment: `dpl_FGg1taEZaGMwTR2PjWbtvLevY5mV`, READY (theo báo cáo của Sa).
- Health: `/api/health` dataSource `postgres`; `/api/health/db` dbOk, 17 bảng, `migration0004` true.
- Env: `DATA_SOURCE=postgres`, `DRILL_SEED_DEMO=0`, `EMAIL_DRY_RUN=true`, `DEMO_USERS_JSON` (chỉ hash). Cron: daily-report 18:00 ICT, iot-tick 06:00 ICT.
- Email chưa bật gửi thật: code chưa khoá người nhận chỉ được là chủ dự án.
- Prod và preview **dùng chung** schema `drill`. Các bypass preview cũ đã revoke (16:35). File `/workspace/secrets/drillhub-vercel-bypass` từng mất; lúc dừng thì bypass mới **chưa** được cấp lại.

## Dữ liệu schema `drill` (sau khi dọn, 16:42 ICT)
Anh Hoàng duyệt xoá dữ liệu test `E2E-TEST-NGA`. Sa xoá trong 1 transaction, đúng danh sách đã duyệt.

Còn lại (theo Sa): 1 project `HN-L5-KSĐC` (demo Metro Line 5), 5 rig KD-01..05, 30 borehole, 116 session, soil 104, spt 291, core 28, iot_reading **145** (dự kiến 143; giữ 2 reading demo mới lúc 16:27), import_batch 0, alert 15, rule 8, daily_report 0, login_attempt 46, revoked_session 4 (cố ý giữ). Alert demo KD-02 (ack) và KD-04 (resolved), rule `iot_silence` đang bật. `amc_*` không đụng.

Migration **0005 chưa apply** (dừng trước khi chạy).

## Việc dang dở, chưa làm tiếp
1. PR #3: trang admin cấu hình IoT/Excel + `test-data/` + fix P1 (filter ack, `issues[]` b18, rate-limit theo IP). Cần 0005 thì nút ghi mới chạy; chưa test, chưa merge.
2. Hash mật khẩu cũ còn trong lịch sử git. Mật khẩu cũ đã vô hiệu. Xoá cần force-push — anh Hoàng chưa quyết.
3. Domain Resend chưa xác thực, chưa gửi email cho người ngoài `hoang89210@gmail.com`.
4. AMC PR #5 (repo khác) vẫn chờ duyệt merge, không thuộc lần đóng băng này.

## Cách mở lại
1. Anh Hoàng chốt `plan.md` bản pivot quan trắc (nhánh `docs/plan-quan-trac-tgktmb`).
2. Lead ra lệnh lại cho Thọ / Sa / Nga, chỉ việc trong plan đã chốt.
3. Bật lại routine báo cáo giờ nếu anh Hoàng muốn.
4. Mọi merge vào `main` và mọi xoá dữ liệu production vẫn cần anh Hoàng duyệt từng lần.
