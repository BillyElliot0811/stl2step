# RULES.md

- Chỉ sửa file trong phạm vi mục `ROADMAP.md` đã liệt kê.
- Không chỉnh sửa `stl.js`, `app.js`, `worker.js`, `index.html`, hoặc bất kỳ file web nào.
- Không commit, merge, hoặc push vào nhánh `main`.
- Không sử dụng `git reset --hard`, `git clean`, `git checkout -f`, `git checkout --`, `git push --force`, `rm -rf`.
- Không ghi API key hoặc bí mật vào repo.
- Không tạo file ngoài thư mục `docs/ai-team` hoặc file `ROADMAP.md` ở root.
- Nếu tồn tại file `docs/ai-team/STOP`, dừng mọi hành động ngay lập tức.
- Giới hạn tối đa 3 vòng sửa cho mỗi mục (được ghi trong `budget.json`).
- Ngân sách gọi AI tối đa 30 lần mỗi ngày (được ghi trong `budget.json`).
- Các test phải được viết trước, phải đỏ với code hiện tại, sau đó mới sửa code.
- Các thay đổi phải được commit với thông điệp tiếng Anh, không merge.

## Chạy kiểm thử cục bộ
- Để chạy kiểm thử cục bộ, sử dụng lệnh: `npx playwright test`.
- Xem kết quả chi tiết của lần chạy kiểm thử trong file `final-test.log`.
- Để so sánh hiệu năng bộ phân giải STL, chạy lệnh: `node tests/compare-stl-parser.js` và đọc dòng tổng kết ở cuối.
- Để sinh lại fixture, sử dụng lệnh: `node tests/make-fixtures.js`. Tuyệt đối không commit các fixture tạm.

## Quy trình đọc log hiệu năng ([perf])
- Mở Console của trình duyệt (F12 hoặc Ctrl+Shift+I).
- Sử dụng thanh lọc (filter) để lọc các dòng chứa tag `[perf]`.
- Ghi lại các dòng thời gian (timestamps) cho từng giai đoạn xử lý để theo dõi hiệu năng.

## Kiểm tra ROADMAP sau khi merge ([auto])
- Sau khi PR được merge, chạy lệnh: `git diff origin/main -- ROADMAP.md`.
- Xác nhận rằng chỉ có duy nhất một dòng `[auto]` thay đổi trạng thái (từ `[ ]` sang `[x]`).
