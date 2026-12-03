# Lộ trình stl2step

Quy ước: `## [ ] N. Tên` là việc chưa làm, `## [x]` là đã xong.  
Mỗi mục có: Tiêu chí (đo được) và Phạm vi (chỉ được sửa các file này).

## [x] 1. Parser ASCII xử lý kiểu xuống dòng hỗn hợp
- **Tiêu chí**: fixture `mixed_line_endings.stl` đỏ với `stl.js` trên `main`, xanh sau khi sửa.  
- **Phạm vi**: `stl.js`, `tests/`

## [x] 2. Nhận dạng mặt trụ thành mặt trụ thật
- **Tiêu chí (đã đạt)**: trụ tổng quát ra đúng 1 mặt CYLINDRICAL_SURFACE, 3 ADVANCED_FACE, EDGE_CURVE ≤ 6 (kiểm tra trong cylinder-general.spec.js); thể tích lệch ≤ 0.1% với lưới ≥ 96 đoạn, ≤ 0.3% với lưới 48–64 đoạn.
- **Phạm vi**: `annulus-browser.js`, `tests/`

## [x] 3. Giữ WASM đã nạp giữa các lần chuyển
- **Tiêu chí (đã đạt)**: lần chuyển thứ hai ≤ 1 giây (đo trong Playwright, thực tế ~0,37–0,46s), số request `oc.wasm` = 1, hỗ trợ hủy giữa chừng và phục hồi sau lỗi (`wasm-reuse.spec.js`).  
- **Phạm vi**: `worker.js`, `app.js`, `tests/`

## [x] 4a. Khung STEP cạnh STL
- **Tiêu chí (đã đạt)**: `index.html` có `#stepCanvas` và `#stepMessage` trong `.viewport.dual`; ở 1366×768 hai canvas cùng hàng, chiều rộng chênh dưới 5 px; ở 600×900 khung STEP nằm dưới khung STL (kiểm tra trong `tests/stl-step-frame.spec.js`).
- **Phạm vi**: `index.html`, `workspace.css`, `tests/`

## [x] 4b. Render STEP vào `#stepCanvas`
- **Tiêu chí (đã đạt)**: sau khi chuyển `cube.stl`, `#stepCanvas` có > 1% pixel không phải nền (đo 30.32%); lưới tessellate từ STEP có số tam giác > 0 (12); thể tích lưới STEP lệch ≤ 0.3% so với lưới STL nguồn (đo 0.0000%) (kiểm tra trong `tests/step-preview.spec.js`).
- **Phạm vi**: `worker.js`, `app.js`, `preview-mesh.js`, `preview.js`, `tests/`

## [ ] 5. Giao diện gọn hơn: bố cục hai cột, trạng thái từng bước, lỗi có thẻ hướng dẫn
- **Tiêu chí**: `#progress` có phần trăm; `#errorBox` hiện gợi ý; ảnh chụp bố cục.  
- **Phạm vi**: `index.html`, `workspace.css`, `app.js`, `tests/`

> **Ghi chú**: “giống meshy” nghĩa là trải nghiệm gọn và rõ trạng thái, không sao chép giao diện hay thương hiệu của họ.

## [x] 6. [auto] Thêm mục "Chạy kiểm thử cục bộ" vào docs/ai-team/RULES.md
- **Tiêu chí**: RULES.md có một mục hướng dẫn chạy `npx playwright test` và đọc `final-test.log`; không đổi quy tắc hiện có.
- **Phạm vi**: `docs/ai-team/RULES.md`

## [x] 7. [auto] Thêm hướng dẫn chạy `node tests/compare-stl-parser.js` vào docs/ai-team/RULES.md
- **Tiêu chí**: RULES.md có một mục hướng dẫn chạy `node tests/compare-stl-parser.js` và đọc dòng tổng kết; không đổi quy tắc hiện có.
- **Phạm vi**: `docs/ai-team/RULES.md`

## [x] 8. [auto] Thêm hướng dẫn tạo fixture bằng `node tests/make-fixtures.js` vào docs/ai-team/RULES.md
- **Tiêu chí**: RULES.md có một mục hướng dẫn chạy `node tests/make-fixtures.js` để sinh lại fixture và không commit fixture tạm; không đổi quy tắc hiện có.
- **Phạm vi**: `docs/ai-team/RULES.md`

## [ ] 9. [auto] Thêm quy trình đọc log `[perf]` vào docs/ai-team/RULES.md
- **Tiêu chí**: RULES.md có một mục hướng dẫn mở console trình duyệt, lọc theo `[perf]`, và ghi lại các dòng thời gian từng giai đoạn; không đổi quy tắc hiện có.
- **Phạm vi**: `docs/ai-team/RULES.md`

## [ ] 10. [auto] Thêm quy trình kiểm tra diff ROADMAP sau mỗi PR vào docs/ai-team/RULES.md
- **Tiêu chí**: RULES.md có một mục hướng dẫn chạy `git diff origin/main -- ROADMAP.md` sau khi merge và xác nhận chỉ một dòng `[auto]` đổi trạng thái; không đổi quy tắc hiện có.
- **Phạm vi**: `docs/ai-team/RULES.md`

