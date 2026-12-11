# 04. Mở rộng lộ trình: 5 module + 2 field schema (Accepted 2026-12-10)

Người viết: Lia. Duyệt: sếp Học, 2026-12-10 23:43 ("chọn cả 5 module vào lộ trình và có thêm 2 field").
File này thắng `01`–`03` khi mâu thuẫn. Spec chi tiết (BR/AC đầy đủ) của từng module viết riêng trước khi vào phase của module đó; ở đây chỉ chốt phạm vi, vị trí trong lộ trình, phụ thuộc và cổng kiểm.

## 0. Nguyên tắc: plugin, không phải harness (D9)

`seamdeck` **không** dựng harness hay agent runner mới. Nó là plugin gắn vào các harness phổ biến (omp, Codex, Claude Code, Hermes, Antigravity…) để hỗ trợ. Không module nào được spawn, lập lịch, chạy hay dừng agent; mọi thao tác "điều khiển" chỉ là mở/nhảy tới thứ host đã có (session, worktree, issue, MR).

**Ranh giới dữ liệu (D13, chốt 2026-12-11):** seamdeck chỉ giữ sự thật của topic/issue trong repo (`docs/insights/`). Sở thích, quy ước và cách làm việc của người dùng thuộc hệ memory của harness; không module nào lưu, suy diễn hay đồng bộ chúng.

## 1. Vì sao mở rộng

Work + Insight trả lời "làm gì" và "đã chứng minh được gì". Chuỗi đầy đủ của dev là **Intent → Change → Proof → Ship**; các khoảng trống còn lại:

| Khoảng trống | Số liệu (≤ 90 ngày tại 2026-12-10) |
|---|---|
| Review là nút thắt | 45% coi năng lực review là nút thắt lớn nhất; 18% nói reviewer thường đủ ngữ cảnh đánh giá tầm ảnh hưởng; 68% không biết thay đổi nào cần soi kỹ (LeadDev AI Code Review Report 2026, VentureBeat 2026-11-23) |
| Hiểu code và ngữ cảnh agent | 65% nói đọc/hiểu code chiếm > 1/4 thời gian team; 10% có các agent dùng chung một góc nhìn về codebase (Sourcegraph Big Code 2026, 2026-11-16) |
| Tin AI cần nguồn | 93% cần AI ghi nguồn (Stack Overflow Developer Survey 2026, 2026-10-06) |
| Xác minh là thách thức chính | Qodo State of AI Code Quality 2026 (2026-09-23) |

Chưa hỏi dev/QC thật nào; các module dưới đây là giả thuyết, kiểm bằng pilot.

## 2. Hai field schema thêm vào P0 (Type 1 sau P1)

| Field | Kiểu | Bắt buộc | Quy tắc |
|---|---|---|---|
| `check.covers` | `string[]` | Không | Glob đường dẫn tương đối gốc repo mà check này phủ (vd. `apps/crm/src/partner/**`). Cấm đường dẫn tuyệt đối, cấm `..`. Thiếu hoặc rỗng = **chưa biết phủ gì**, không phải "phủ tất cả" |
| `check.by` | object `{kind, name?, harness?, session?}` | Khi `status` là `pass`/`fail` | `kind`: `agent` \| `human`. `harness`: `omp`/`codex`/`claude-code`/`hermes`/`antigravity`/… (chuỗi tự do, không enum). `session`: ID phiên của host nếu có. **Thay** `by` dạng chuỗi trong `02` §5 |

- **BR-S01** `seamdeck validate` báo lỗi khi `covers` có glob sai cú pháp, đường dẫn tuyệt đối hoặc `..`.
- **BR-S02** `pass`/`fail` thiếu `by.kind` → lỗi (cùng nhóm với BR-N03 thiếu evidence).
- **BR-S03** `by.kind = agent` + `pass` vẫn là verdict `self`; verdict `qc` không bao giờ lấy từ file (giữ `03`).

## 3. Năm module

| ID | Module | Phase | Làm gì | Dữ liệu dùng lại | Phụ thuộc |
|---|---|---|---|---|---|
| **M1** | Review packet | **P1.5** (sau P1, trước P2) | Mỗi MR/PR một trang: file thay đổi nhóm theo rủi ro; check nào phủ file nào (`covers` ∩ diff); check stale theo head; file thay đổi **không có check nào phủ**; những gì agent ghi là chưa kiểm. Xuất Markdown dán vào mô tả MR | Work (diff + head MR), Insight (checks, open items) | `covers`, `commit`, Work tracker adapter |
| **M2** | Agent board | **P2** | Agent nào đang làm issue nào, ở worktree/branch nào (chỉ vậy). Từ mỗi dòng nhảy được tới issue/MR (Work), worktree, session của host | `serve` (JSON-RPC), host adapter báo phiên, `git worktree list` | `by.harness/session`, P2 hosts |
| **M3** | Release seal | **P3** | Release gồm MR nào; mỗi MR: check đã QC xác nhận / chưa; pipeline deploy; ghi chú thay đổi theo module/app | Work (MR, pipeline, tag), biên nhận QC (`03`) | Parser biên nhận QC |
| **M4** | Context pack | **P3** | Gói ngữ cảnh theo topic (Brief + Decisions + open items còn mở + link nguồn) xuất cho bất kỳ agent nào qua CLI/MCP; mọi câu có link nguồn | Brief, Decisions | `crates/mcp` nếu xuất qua MCP (kéo một phần P4 lên) |
| **M5** | Spend | **P4, có cổng spike** | Token/chi phí theo issue cộng dồn qua mọi agent; host không đo được thì ghi `unknown`, **không bao giờ là 0** | Session log của từng host | `by.session`; cổng spike §4 |

## 4. Cổng kiểm và giới hạn (đọc trước khi lập ticket)

- **M1 exit:** Given fixture có 1 MR sửa 5 file, 3 file nằm trong `covers` của check, When mở Review packet, Then 2 file còn lại hiện "chưa có check phủ"; check có `commit` ≠ head hiện "cần kiểm lại". Markdown xuất ra dán vào GitLab/GitHub hiển thị đúng bảng.
- **M2 phạm vi (chốt 2026-12-10 23:49):** chỉ 3 cột agent ↔ issue ↔ worktree/branch. **Bỏ** lease file và cảnh báo đụng file. Nguồn: phiên do host adapter báo + `git worktree list` + branch → issue ref (quy ước tên branch hoặc `refs` của topic). Phiên không qua host có plugin thì không hiện (không đoán).
- **M2 với Herdr:** chồng chéo có chủ đích; M2 là view riêng của seamdeck, dễ nhìn và dễ thao tác hơn, **không** đọc dữ liệu từ Herdr/Kanban và không phụ thuộc chúng.
- **M2 exit:** Given 2 harness có plugin, mỗi bên 1 phiên ở 2 worktree khác nhau gắn 2 issue, Then board hiện đúng 2 dòng agent/issue/worktree/branch; đóng 1 phiên thì dòng đó biến mất trong ≤ `[PLACEHOLDER]` 10 s.
- **M3** chỉ đọc; không tạo tag, không merge, không chạy pipeline (giữ D4).
- **M5 cổng spike (trước P4):** kiểm từng host có ghi usage theo phiên không (Codex, Claude Code, Hermes, omp, Antigravity). Dưới 3/5 host đo được thì dừng M5, giữ lại ở dạng "chưa biết".
- Thứ tự không đổi: **P0 → P1 → P1.5 (M1) → P2 (+M2) → P3 (migrate/archive + M3, M4) → P4 (MCP/host mới + M5)**. Không module nào được làm trễ P0.

## 5. Còn mở

1. ~~M2 đọc từ Herdr/Kanban~~ Đã chốt: M2 độc lập, chỉ agent ↔ issue ↔ worktree/branch. Còn mở: thao tác "control" trên M2 gồm những gì (đề xuất: mở issue/MR, mở worktree, focus session của host; không spawn/stop agent theo D9).
2. M4 xuất qua MCP ở P3 có kéo `crates/mcp` lên sớm không, hay P3 chỉ có CLI.
3. Ngưỡng "rủi ro" để nhóm file trong M1 (theo đường dẫn, kích thước diff, hay số check phủ).

## 6. Ngôn ngữ theo lớp (D11, chốt 2026-12-11)

| Lớp | Ngôn ngữ | Quy tắc |
|---|---|---|
| Core (`crates/core`, `cli`, `cdp`, `mcp`) | **Rust** | Mọi logic nghiệp vụ: schema, validator, tracker, git, guard read/write, M1–M5 |
| Adapter host (`hosts/*`) | Ngôn ngữ **host bắt buộc** | Chỉ 3 việc: nạp UI, chuyển `invoke` sang `seamdeck serve` (JSON-RPC) hoặc link `seamdeck-core`, khai báo HostCapabilities (§4.3 của `01`). **Không logic nghiệp vụ**, mỗi adapter ≤ ~150 dòng |
| UI (`ui/`) | **TypeScript + TSX** | Build bằng esbuild ra 1 bundle ESM/host; output là JS thuần. Hermes: React để external (dùng React của app, chỉ import `react/jsx-runtime`). Host không có React thì bundle kèm |
| Type dùng chung | Sinh từ Rust | Type TS của contract sinh từ type Rust, không viết tay; CI báo lỗi khi file sinh ra lệch |

Adapter theo host:

| Host | Cách gắn | Ngôn ngữ adapter |
|---|---|---|
| omp (Tauri) | Link `seamdeck-core` in-process | Rust |
| Codex desktop | `crates/cdp` inject UI + `host.js` | Rust + JS |
| Hermes desktop | `plugin.js` (ESM, không JSX syntax) + shim `plugin_api.py` ≤ 80 dòng | JS + Python |
| Claude Code, Codex CLI, agent CLI khác | MCP server `crates/mcp` + skill + hook gọi binary | Rust |
| Antigravity | Plugin (`plugin.json` + sidecar) gọi `seamdeck serve` | JS |

Tham chiếu: `agy-powertools` 2.20.1 viết UI bằng JS thuần dựng DOM (`lib/native-ui.js` 12.320 dòng, `lib/native-panels.js` 12.223 dòng; 1 file `.jsx` 22 dòng build qua esbuild). Chạy tốt cho 1 host; seamdeck chọn TSX vì 7 module × 5 host cần type check contract và component dùng lại.

Chưa kiểm: bundle TSX nạp vào Hermes plugin và inject vào Codex; cơ chế sidecar của Antigravity gọi binary ngoài.
