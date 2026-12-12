# Work + Insight spec v1 (Accepted 2026-12-10)

Người viết: An (BA). Duyệt: sếp Học, "theo đề xuất của An hết".

## Đọc theo thứ tự
1. `01-core-spec.md`: kiến trúc 1 monorepo, core Rust (mục 4.8), HostPort, Work, phát hành, archive repo cũ.
2. `02-insight-redesign.md`: Insight = 5 khối (Brief, Checks, Open items, Decisions, Map), 4 lens theo vai trò.
3. `03-insight-qc-bridge.md`: CHK-ID, xuất Markdown/CSV, biên nhận QC qua comment GitLab, KPI, pilot.
4. `04-roadmap-modules.md`: lộ trình sau P1 (D14): agent context qua MCP (`seamdeck_context`, `seamdeck_record_decision`, `seamdeck_record_check`) + dòng "chưa có check phủ" trong MR drawer; 2 field `check.covers`, `check.by` object; ngôn ngữ theo lớp (§6, D11).
5. `05-schema-decisions.md`: 10 quyết định schema sau P0 (lenient field lạ/version, `--against` chuẩn hoá, `decision.by` object, date-only, cấm null).
7. `07-init-codemap.md`: `seamdeck init` quét code + docs, ghi `docs/insights/base.json` (source base) + `MAP.md`; `seamdeck map` / MCP `seamdeck_map` đưa map gọn cho agent (vài trăm token). Thắng `06` về tên `init` (cài harness đổi thành `seamdeck setup`).
6. `06-growth-roadmap.md`: **đề xuất, chưa chốt** (không thắng `04` tới khi chốt): định vị 3 lớp (core/skills/deck), vòng Insight → Work → Agent → Gate → Evidence, `seamdeck gate`, `record_open_item`, ship prompt, `export`, `init`, JUnit/CTRF; logo ở `docs/brand/`.

Gặp mâu thuẫn thì file số lớn hơn thắng.

## Decision log
| ID | Quyết định | Loại cửa |
|---|---|---|
| D1 | Tính năng tên `Work` + `Insight`; folder dữ liệu `docs/insights/`. **Tên `seamdeck`: CHỐT 2026-12-11** (thay `seamseal`, xem D10). Repo `LuuKhoaHoc/seamdeck`; crates.io/PyPI/npm `seamdeck` trống tại 2026-12-11 | đổi tên repo GitHub có redirect: Type 2 |
| D2 | 1 monorepo: Cargo workspace `crates/{core,cli,cdp,mcp}` + `schema/ ui/ hosts/* skills/` | Type 2 |
| D3 | **Rust cho mọi thứ trừ UI** (đổi 2026-12-10, thay Python). UI TS/JSX; chỉ còn `host.js` + shim `plugin_api.py` không phải Rust | Type 2 lúc này (chưa có code); thành Type 1 sau P1 |
| D4 | Work read-only mặc định; `work.write` bật theo host; merge luôn hỏi + sha guard; không auto-merge | Type 2 |
| D5 | Gộp Fast vào `hosts/codex`, archive cả `codex-fast-plugin` | Type 2 (archive đảo ngược được) |
| D6 | P2: Codex + Hermes + omp; MCP App, web, Antigravity ở P4 | Type 2 |
| DI-1 | Bỏ test case từng bước, `runs[]`, regressed/flaky | Type 2 |
| DI-2 | Insight commit vào `docs/insights/` | Type 1 nhẹ |
| DI-3 | 1 topic = 1 đầu việc có `refs` | Type 2 |
| DI-4 | 1 `insight.json`/topic + `diagrams/` | Type 1 nhẹ (có `version`) |
| DI-5 | Không connector ở P1–2; QC trả biên nhận qua comment GitLab | Type 2 |
| Q-ID | `CHK-<TOPIC>-NN`, cú pháp `CHK-EF-03: fail <url> ghi chú`, alias đạt/lỗi/chặn | **Type 1** |
| Q-2 | 2 verdict riêng `self` / `qc` | Type 1 nhẹ |
| Q-3/Q-4 | Bằng chứng là URL; QC `pass` không bắt buộc bằng chứng, `fail` bắt buộc | Type 2 |
| D7 | ~~Lộ trình thêm 5 module~~ (thay bằng D14): M1 Review packet (P1.5), M2 Agent board (P2), M3 Release seal + M4 Context pack (P3), M5 Spend (P4, có cổng spike). Chốt 2026-12-10 | Type 2 |
| D8 | P0 thêm `check.covers[]` (glob) + `check.by` thành object `{kind, name?, harness?, session?}` | Type 2 lúc này, Type 1 sau P1 |
| D9 | seamdeck là **plugin** cho harness có sẵn, không dựng harness/agent runner. (M2 đã gác theo D14) | Type 2 |
| D10 | Đổi tên `seamseal` → **`seamdeck`** (seam = mối nối giữa issue, agent, commit, bằng chứng, release; deck = bảng gắn vào harness có sẵn, khớp D9). Loại `seamdesk` vì trùng app desktop `seamdesk.app`. Chốt 2026-12-11 | Type 2 (repo redirect; chưa publish gì) |
| D11 | Ngôn ngữ theo lớp: core **Rust**; adapter host dùng ngôn ngữ host bắt buộc, mỏng (≤ ~150 dòng, không logic); UI **TypeScript + TSX** build bằng esbuild ra JS; type TS sinh từ type Rust. Chốt 2026-12-11. Chi tiết `04` §6 | Type 2 lúc này, Type 1 sau P1 |
| D12 | 10 quyết định schema sau P0 (S1–S10), chi tiết `05`. Chốt 2026-12-11 | Type 2 tới hết P0-fix, Type 1 sau P1 |
| D13 | **Ranh giới dữ liệu**: seamdeck chỉ giữ sự thật của topic/issue (Brief, Decisions, Open items, Checks + evidence), nằm trong repo cùng code (`docs/insights/`). Sở thích, quy ước, cách làm việc của người dùng **không** thuộc seamdeck; đó là việc của hệ memory sẵn có của harness. seamdeck không làm bộ nhớ thứ ba. Chốt 2026-12-11 | Tránh chồng chéo, tránh hai nguồn sự thật; dữ liệu đi cùng code nên review/diff/revert được |
| D14 | **Đổi lộ trình sau P1**: thước đo là "agent tự lấy được ngữ cảnh đúng và tự ghi lại điều đã chốt, người không phải copy/dán". M4 thành 3 MCP tool (`seamdeck_context`, `seamdeck_record_decision`, `seamdeck_record_check`) làm ở P2; M1 thu thành một dòng "chưa có check phủ" trong MR drawer; M2, M3, M5 gác; bỏ P1.5. Chốt 2026-12-11 17:27 | M1–M5 là báo cáo cho người, không giúp agent hiểu ngữ cảnh (sếp, sau khi xem wireframe) |
| D15 | `seamdeck init` = quét repo, ghi source base `docs/insights/base.json` + `MAP.md`; `seamdeck map` + MCP `seamdeck_map` cho agent đọc trước khi đi cây. Lệnh cài MCP/skill vào harness (G4 của `06`) đổi tên `seamdeck setup`. Chốt 2026-12-12 (sếp yêu cầu) | Type 2 |

## Phần đã bị thay (trong `01`)
C2, entity `TestCase`/`Run`, BR-I07..I10, BR-I13, AC-I04/I05/I08/I11, R4, phần `evidence/` + account của BR-I02. Đã gạch và ghi chú tại chỗ.

## Còn mở
1. ~~Tên~~ Đã chốt `seamdeck` (D10).
2. QC tham gia pilot 2 tuần.
3. Baseline KPI: đo 4 tuần trước pilot.

## Bước tiếp theo (chưa làm, chờ sếp xác nhận tạo repo)
- Tạo repo, đưa bộ spec này vào `docs/spec/`.
- Tách P0 → P3 thành issue: P0 (Cargo workspace + type schema + `seamdeck validate` + skill + fixture + wheel Linux) → Duy; P1 port core Rust (Duy) + UI TS (Phong); P2 hosts + release 5 target; P3 migrate + archive 3 repo (bước archive cần sếp xác nhận ngay lúc làm).
