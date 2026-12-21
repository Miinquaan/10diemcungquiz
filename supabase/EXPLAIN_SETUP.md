# Lời giải cho câu sai

Tính năng dùng Gemma 4 26B trên Cloudflare Workers AI. Chỉ đặt khóa ở máy chủ. Tính năng tạo quiz từ lý thuyết có cấu hình riêng.

1. Trong [Workers AI](https://dash.cloudflare.com/), chọn **Use REST API** rồi **Create a Workers AI API Token**. Lấy Account ID và token theo [hướng dẫn chính thức](https://developers.cloudflare.com/workers-ai/get-started/rest-api/). Giữ gói Free nếu muốn dừng khi hết hạn mức miễn phí.
2. Mở [Supabase SQL Editor](https://supabase.com/dashboard/project/tdekbojbfnttitllfltl/sql/new). Chạy nội dung [migration lưu lời giải](migrations/202612210001_quiz_explanations.sql). Bảng và hàm đặt chỗ chỉ dành cho máy chủ.
3. Trong [Edge Function Secrets](https://supabase.com/dashboard/project/tdekbojbfnttitllfltl/functions/secrets), lưu hai secret CLOUDFLARE_ACCOUNT_ID và CLOUDFLARE_API_TOKEN.
4. Vào [Edge Functions](https://supabase.com/dashboard/project/tdekbojbfnttitllfltl/functions), tạo hàm tên **explain-quiz** bằng trình soạn thảo, dùng nội dung [index.ts](functions/explain-quiz/index.ts). Giữ xác thực JWT. Chọn Deploy.
5. Tải lại web, đăng nhập, chọn một câu văn bản chưa có lời giải, cố ý chọn sai. Chờ dòng “AI giải thích”. Mở lại bằng tài khoản có quyền với cùng quiz để kiểm tra việc dùng lại lời giải. Trong chế độ Kiểm tra, đáp án và lời giải chỉ hiện sau khi nộp trên giao diện.

## Phạm vi

- Máy chủ đọc câu hỏi theo quyền Supabase của học sinh. Chỉ nội dung câu hỏi và đáp án hoặc mục từ vựng được gửi tới model, không gửi hồ sơ hay bài làm. Không nhập thông tin cá nhân trong đề. Câu có hình chưa được gửi đến AI.
- Khi đã có lời giải do người tạo cung cấp, web ưu tiên dùng lại. Với từ vựng, thông tin từ vựng gốc vẫn hiển thị.
- Mỗi tài khoản có tối đa 30 yêu cầu tạo lời giải mới mỗi ngày UTC. Lượt đã gửi gặp lỗi có thể được tính. Xem lại nội dung đã lưu không trừ lượt. Hạn mức chung phụ thuộc vào gói Cloudflare.
- Bài dở và hàng chờ nộp được lưu trên trình duyệt hiện tại. Tránh xóa dữ liệu trang trước khi máy chủ xác nhận. Khi đổi thiết bị, bản nháp không tự chuyển theo.
- Kiểm tra phục vụ tự học và bài tập lớp. Đáp án được tải về thiết bị để chấm khi mất mạng. Không dùng làm cơ chế bảo mật cho kỳ thi chính thức.
