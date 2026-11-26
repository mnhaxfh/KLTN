# PROFILE-01 — Kế hoạch sửa đồng bộ hồ sơ và nghiệm thu trước push

> Cập nhật sau khi SESSION-01 (#153) vào `dev` tại `12cf1c5`: bộ điều phối
> phiên của #153 xác minh danh tính, quản lý JWT, gia hạn và thu hồi. IndexedDB
> trong bản ghép chỉ lưu tên/email hiển thị, ràng buộc theo `sid`, người dùng
> và vai trò. Thời điểm đọc hồ sơ từ dentAI giúp giao dịch loại dữ liệu cũ
> đến muộn. Cache lỗi hoặc bị chặn vẫn dùng hồ sơ từ phản hồi đã xác minh.
> Các thiết kế lưu token và giữ chỗ SSO trong IndexedDB bên dưới thuộc lịch sử
> trước khi ghép; kết quả của bản ghép được ghi trên PR #152.

- Ngày lập: 05/11/2026, múi giờ Asia/Saigon.
- Trạng thái: **Đã thực thi, kiểm thử và review theo phương án IndexedDB; đủ cổng kỹ thuật để commit/push PR #152. Chưa merge/deploy.**
- Repository: `phineasnguyn/AIRC-UMP`.
- PR: [#152 — Đồng bộ hồ sơ hiển thị Tele](https://github.com/phineasnguyn/AIRC-UMP/pull/152), đích `dev`.
- Nhánh: `feature/dong-bo-ho-so-hien-thi-tele`.
- HEAD làm mốc: `cd4a78f7e2bb1ac3edc208a5b68b9f682515df41`.
- Base làm mốc: `fa818e8c2da59f28e16bb06232eb1da3a913326d`.
- Phạm vi: sửa các lỗi còn lại trong PR #152, kiểm thử và review toàn bộ PR trước khi push tiếp.

## 1. Bối cảnh và lỗi đã xác nhận

PR đã bổ sung tên/email dentAI cho các luồng phục hồi phiên và lọc email định danh nội bộ khỏi menu. Tuy nhiên, phần áp dụng hồ sơ giữa các tab còn các lỗi sau:

1. **P2 — Renew/bootstrap ghi đè cập nhật mới sau bước đối soát.** Tab A tính `preserveSharedProfile=false`; tab B ghi tên/email mới sau bước đó; tab A tiếp tục ghi response cũ vào `user`. Storage event đến muộn đọc lại bản đã bị ghi đè nên không cứu được cập nhật.
2. **P2 — Bootstrap resolve nhưng chưa hoàn tất khôi phục.** Khi đã chọn giữ hồ sơ chia sẻ, cache có thể bị xóa hoặc hỏng trước lần đọc trong `setAuth`. Action `return` im lặng, coordinator vẫn resolve, trong khi `hydrated=false`; giao diện kẹt ở “Đang khôi phục phiên…”.
3. **Đường SSO còn bỏ sót cùng lỗi mất cập nhật.** `acceptTeleSsoSession` vẫn dựa vào `profileRevision` trong RAM. Nếu tab khác đã ghi storage nhưng event chưa được xử lý, response SSO cũ vẫn có thể ghi đè tên/email mới.

Các lỗi đã được tái hiện trên module của HEAD làm mốc bằng storage/fetch được điều khiển. Những ca mất cập nhật giữ nguyên user, sid, role và `approved`. Đây là kiểm thử điều khiển thứ tự sự kiện, không phải E2E full stack/domain.

Review liên quan:

- [Review 5771921092](https://github.com/phineasnguyn/AIRC-UMP/pull/152#pullrequestreview-5771921092).
- [Review 5774063850](https://github.com/phineasnguyn/AIRC-UMP/pull/152#pullrequestreview-5774063850).
- [Writer xen sau đối soát](https://github.com/phineasnguyn/AIRC-UMP/pull/152#discussion_r4471957190).
- [Bootstrap hoàn tất im lặng](https://github.com/phineasnguyn/AIRC-UMP/pull/152#discussion_r4471957205).

## 2. Các điều kiện phải luôn đúng

- Response cũ không làm mất tên/email mới khi writer khác xen vào bất kỳ khoảng nào giữa đọc, đối soát và áp dụng.
- Hồ sơ gắn đúng `sid/sub/role`; logout hoặc đổi tài khoản/phiên vô hiệu hóa tác vụ cũ.
- Thiếu hoặc hỏng cache không được coi là bằng chứng phiên server hết hiệu lực.
- Bootstrap kết thúc bằng trạng thái thành công, bị thay thế hoặc lỗi hữu hạn có thể xử lý; không resolve bình thường trong khi giao diện vẫn chờ vô hạn.
- Backend tiếp tục quyết định danh tính và quyền. Dữ liệu cache phục vụ hiển thị không cấp quyền hoặc sửa `approval_status` của response đã xác minh.
- Response thiếu trường không xóa tên/email đã biết của đúng tài khoản/phiên.
- Menu không lộ email định danh `@dentai.local` và không giữ hồ sơ tài khoản trước.
- Giữ nguyên TTL, quyền, quy tắc thu hồi, polling, query key và quy trình lưu/hoàn tất ca.

## 3. Bước 1 — Xác nhận trạng thái và kiểm kê mọi điểm ghi

- [x] Kiểm tra repository, branch, HEAD, base và review mới nhất trước khi sửa; nếu HEAD thay đổi, cập nhật mốc của kế hoạch.
- [x] Kiểm tra working tree và giữ nguyên thay đổi có sẵn; chỉ stage file/hunk thuộc tác vụ.
- [x] Đọc hướng dẫn cục bộ. Trước khi sửa UI, đọc toàn bộ `tele/frontend/DESIGN.md` và `tele/frontend/UI_FOUNDATION.md`.
- [x] Kiểm kê mọi điểm ghi/xóa `user`, `access_token`, dấu logout và mọi điểm cập nhật auth store.
- [x] Lần theo SSO, bootstrap, renew, interceptor 401, logout, storage listener và hai app shell.
- [x] Phân biệt rõ dữ liệu backend đã xác minh, snapshot của request, RAM từng tab và cache chia sẻ.

**Đầu ra:** danh sách writer/caller và các trạng thái áp dụng phải xử lý; chưa chọn một bản vá chỉ dựa vào thêm cờ hoặc counter trong RAM.

## 4. Bước 2 — Viết regression thất bại trên bản hiện tại

Chuyển các probe đã tái hiện thành test được version hóa, chạy qua module thực. Không chỉ kiểm thử một bản sao của thuật toán.

- [x] Renew: tab B ghi hồ sơ mới, event chưa giao, response tab A cũ hoàn tất, sau đó mới giao event.
- [x] Bootstrap với `user` trong response renew: cùng thứ tự trên.
- [x] Bootstrap qua `/auth/me` của runtime cũ: cùng thứ tự trên.
- [x] Writer xen sau khi tính cờ đối soát nhưng trước thao tác ghi cache đầu tiên.
- [x] Cache bị xóa giữa kiểm tra của coordinator và lần đọc trong action.
- [x] Cache thành JSON hỏng trong đúng khoảng đó.
- [x] Response SSO cũ về sau cập nhật của tab khác nhưng storage event chưa được xử lý.
- [x] Logout, đổi tài khoản, đổi sid hoặc đổi role trong các khoảng trên.

Với mỗi ca, kiểm tra storage, store và trạng thái hoàn tất; kiểm tra cả trước và sau event muộn. Giữ bác sĩ `approved` trong dữ liệu thử để lỗi quyền không che lỗi hồ sơ. Kiểm tra số lần thử lại và số lần ghi khi cần chứng minh không có retry/ghi lặp.

**Cổng bắt buộc:** xác nhận các regression tương ứng thất bại trên HEAD làm mốc trước khi sửa. Test đạt sẵn không chứng minh đã bắt đúng lỗi.

## 5. Bước 3 — Thiết kế đã chốt: cache phiên IndexedDB có transaction

Dùng IndexedDB native, không thêm dependency hoặc thay backend. Một bản ghi giữ token, UserOut, sid/sub/role, thế hệ phiên, thứ tự tác vụ và tombstone logout.

- Đăng ký tác vụ trong transaction readwrite ngắn trước request; không giữ transaction trong lúc chờ mạng.
- Transaction áp dụng kiểm tra lại epoch, danh tính và thứ tự. Tác vụ bắt đầu sau được ưu tiên; logout/SSO đổi thế hệ vô hiệu hóa tác vụ cũ.
- SSO/bootstrap/renew/logout dùng một coordinator; chỉ cập nhật RAM/phát tín hiệu sau oncomplete. Cập nhật hồ sơ cùng phiên không tăng revision danh tính hoặc thu hồi media.
- Mọi caller đọc token đã xác minh qua accessor RAM trong unified mode. Legacy mode giữ hợp đồng cũ.
- Khóa user/access_token cũ chỉ làm tín hiệu/hint hiển thị đúng sid/sub/role; không nhập quyền/approval_status. Response mới không ghi đè hồ sơ legacy.
- BroadcastChannel chỉ phát tín hiệu; storage event dự phòng và kiểm tra khi tab active.
- Logout xóa RAM/media ngay và ghi tombstone; server logout giữ handler hiện có.
- Kết quả: applied, superseded, session_changed, retryable, failed, applied_volatile. Cache mất/hỏng xác minh lại tối đa một lần; lỗi IndexedDB có thể dùng response đã xác minh trong RAM, có cảnh báo/retry.
- SSO chờ áp dụng trước điều hướng. Bootstrap không resolve khi chưa có trạng thái hợp lệ; hydrated chỉ bật sau áp dụng.
- Không đổi TTL, quyền, thu hồi, polling hoặc luồng hoàn tất ca.

Reservation SSO local hết hạn sau 30 giây; request đổi vé có timeout 10 giây. Chờ successor tối đa 12 giây, sau đó trả lỗi hữu hạn; candidate đã được backend xác minh chỉ được nhận kết quả mới đúng danh tính và chưa logout. App xóa lỗi cũ khi đã áp dụng thành công. Các thời hạn local này không thay TTL server/JWT. Tín hiệu cache legacy chỉ hủy/đối soát response và yêu cầu xác minh mới; không cấp quyền hoặc thu hồi media khi mất cache mà server chưa xác nhận hết phiên.

Kiểm tra nguyên tử bằng IndexedDB thật Chromium nhiều tab; mock chỉ dùng điều khiển lỗi/thứ tự tác vụ. Cổng push gồm tích hợp Web/Tele/PostgreSQL thật, đủ bốn role/ba viewport, type/lint/build hai app, tự review và review độc lập toàn PR, diễn tập riêng #149.

## 6. Bước 4 — Sửa kết quả áp dụng và trạng thái bootstrap

- [x] Các action trả kết quả rõ ràng, ví dụ: đã áp dụng, bị tác vụ mới thay thế, cần xác minh lại, phiên đã đổi hoặc thất bại. Đây là kết quả nội bộ, không phải thay đổi API backend.
- [x] Coordinator kiểm tra kết quả action; không bỏ qua `return` rồi resolve như đã khôi phục thành công.
- [x] Chỉ chuyển `hydrated=true` khi đã có ngữ cảnh phiên hợp lệ được áp dụng.
- [x] Khi cache đổi trong lúc xử lý, cho phép xác minh lại tối đa một lần cho một thao tác phục hồi; nếu vẫn thất bại thì hiện lỗi cùng thao tác thử lại.
- [x] Logout/đổi phiên hủy hoặc vô hiệu hóa công việc đang chờ, gồm công việc đang đợi quyền ghi.
- [x] Rà cả hai `App.tsx`, SSO entry, interceptor 401 và logout để caller không bỏ qua kết quả mới.
- [x] Giữ cách phân loại lỗi tạm thời và phiên thực sự hết hạn/thu hồi; không bật `hydrated` vô điều kiện để làm mất loading.

**Đầu ra:** cả SSO/bootstrap/renew dùng cùng quy tắc áp dụng; mọi nhánh hoàn tất có trạng thái quan sát được và không tạo vòng thử lại vô hạn.

## 7. Bước 5 — Kiểm thử theo ba lớp

### 7.1. Test điều khiển thứ tự sự kiện

- [x] Giữ các test hiện có và chạy toàn bộ regression ở bước 2.
- [x] Cho writer xen trước đối soát, sau đối soát, trước ghi và tại bước áp dụng cuối.
- [x] Đảo thứ tự response; trì hoãn storage event; thử mất/hỏng cache và lỗi ghi storage.
- [x] Kiểm tra cùng tài khoản khác sid, khác tài khoản cùng role, đổi role và logout.
- [x] Kiểm tra thiếu/null/blank của tên/email, email nội bộ và trường quyền được giữ từ nguồn đã xác minh.
- [x] Kiểm tra thời gian chờ và giới hạn retry bằng điều khiển promise/event; không dùng sleep ngẫu nhiên để giả lập thứ tự.

### 7.2. Chromium nhiều tab

- [x] Dùng localStorage thật giữa các tab, điều khiển thời điểm trả response và giao event.
- [x] Xác nhận event thật sự đã vào hàng chờ trước khi thả response trong ca tương ứng.
- [x] Kiểm tra hai writer hoạt động gần nhau, SSO, reload, mở Tele trực tiếp và renew.
- [x] Kiểm tra admin, lễ tân, bác sĩ và bệnh nhân.
- [x] Kiểm tra menu, bàn phím, Escape/trả focus, vùng bấm và không cuộn ngang tại 375/768/1280px.
- [x] Ghi rõ các bài dùng API mô phỏng; không gọi chúng là E2E full stack.

### 7.3. Tích hợp local với backend thật

- [x] Dùng Web backend, Tele backend và database thử PostgreSQL riêng, tài khoản/dữ liệu giả.
- [x] Kiểm tra SSO lần đầu, mở trực tiếp khi còn phiên, reload, renew, đổi tên/email tại dentAI và đổi tài khoản.
- [x] Kiểm tra lỗi nguồn tạm thời, phục hồi sau lỗi và thu hồi phiên thực sự.
- [x] Chạy test backend PROFILE/SSO/browser session/TTL; mở rộng theo các phần backend thực sự bị thay đổi.
- [x] Chạy typecheck, lint và build hai app; lint trực tiếp package và test thay đổi.
- [x] Chạy `git diff --check` và ghi lại lệnh, kết quả, môi trường, phần chưa kiểm chứng.

Các số 28 test store, 18 test Chromium và 36 test backend là kết quả của bản trước, không phải tiêu chí đủ để nghiệm thu bản sửa mới. Mọi cổng kiểm tra chưa chạy được phải báo rõ, không đánh dấu đạt.

## 8. Bước 6 — Review toàn bộ PR trước push

- [x] Tự review toàn bộ diff cuối so với `dev`, không chỉ commit sửa mới nhất.
- [x] Có một lượt review độc lập với ngữ cảnh mới, đọc toàn bộ PR và biết các lỗi đã tái hiện.
- [x] Reviewer tìm thêm thứ tự sự kiện chưa có test, đặc biệt mọi điểm ghi/xóa cache và mọi đường action trả kết quả.
- [x] Review logout/đổi người, chờ khóa, lỗi storage, trạng thái bootstrap và tính nhất quán giữa token, hồ sơ, RAM và cache.
- [x] Review dữ liệu backend, nguồn đã xác thực, scope và khả năng tương thích runtime cũ.
- [x] Với finding mới: tái hiện, thêm regression, sửa, chạy lại kiểm thử bị ảnh hưởng và review lại bản cuối.
- [x] Ghi rõ finding đã xử lý, không áp dụng hoặc còn tồn tại cùng bằng chứng/lý do.

Mốc hiện tại có 24 file thay đổi. Phạm vi review phải bao gồm mọi file phát sinh thêm khi thực thi kế hoạch này. Các nhóm cần đọc gồm:

- Backend Tele: auth/me, renew, SSO consume, dependency xác minh phiên, DentAI client và service dựng hồ sơ.
- Backend dentAI: session subject, session read/exchange và các kiểm tra chủ thể/scope.
- Frontend dùng chung: auth store, session coordinator, logout, interceptor, helper hồ sơ, export và type liên quan.
- Hai SSO page, hai layout, menu tài khoản và example.
- Toàn bộ test được thêm hoặc chỉnh trong PR.

**Cổng review:** không còn finding P0/P1/P2 chưa xử lý trong phạm vi PR. Các vấn đề khác phải có kết luận rõ ràng; số test đạt không thay thế review.

## 9. Bước 7 — Kiểm tra tích hợp với SESSION-01 #149

- [x] Đọc HEAD/review mới nhất của [PR #149](https://github.com/phineasnguyn/AIRC-UMP/pull/149).
- [x] Diễn tập tích hợp riêng, ghi lại HEAD của hai PR và các conflict.
- [x] Khi xử lý bản ghép, giữ guard mất cache/logout/sid, cập nhật hồ sơ và test của cả hai PR; không chọn nguyên file của một bên.
- [x] Chỉ tuyên bố nghiệm thu tích hợp khi có bản ghép cụ thể đã chạy test. Chạy riêng hai bộ test không chứng minh bản ghép đã đạt.
- [x] Không tự trộn #149 vào #152 chỉ để hết conflict. Phạm vi/thứ tự tích hợp phải được ghi rõ.

Kết quả ở mốc trước: còn content conflict tại `authStore.ts` và `browserSession.ts`. Phải kiểm tra lại vì HEAD của #149 có thể thay đổi.

## 10. Bước 8 — Commit và push sau cùng

- [ ] Xác nhận đúng branch và base mới nhất; xử lý thay đổi base ảnh hưởng kết quả test/review nếu có.
- [ ] Chỉ stage file/hunk thuộc tác vụ; không stage dữ liệu bệnh nhân, token, ảnh fixture hoặc báo cáo local.
- [ ] Bản commit phải khớp bản đã test/review. Nếu hook hoặc chỉnh sửa cuối làm đổi mã, chạy lại kiểm tra phù hợp trước push.
- [ ] Commit và push vào nhánh PR #152 sau khi các cổng bắt buộc đạt.
- [ ] Cập nhật mô tả PR bằng kết quả thực tế, các regression mới, giới hạn kiểm chứng và trạng thái tích hợp #149.
- [ ] Không tự merge hoặc triển khai trong phạm vi kế hoạch sửa/review trước push này.

## 11. Điều kiện được phép push

Tất cả điều kiện sau phải đồng thời đạt:

- [x] Các lỗi đã tái hiện có regression đúng thứ tự và đều đạt trên bản sửa.
- [x] Kiểm thử bắt buộc đã hoàn tất; không có bước bị bỏ qua nhưng ghi là đạt.
- [x] SSO/bootstrap/renew không làm mất hồ sơ mới hoặc phục hồi nhầm ngữ cảnh cũ.
- [x] Bootstrap không resolve như thành công khi chưa áp dụng được trạng thái; lỗi có kết quả hữu hạn và retry có giới hạn.
- [x] Typecheck/lint/build và các test phù hợp đạt.
- [x] Review toàn bộ PR hoàn tất, không còn finding P0/P1/P2 chưa xử lý.
- [ ] Bản push khớp chính xác bản đã test/review và không chứa dữ liệu local ngoài phạm vi.

Nếu một điều kiện chưa đạt, giữ bản sửa local, báo rõ điểm chưa đạt và tiếp tục xử lý trước khi push.

## Nhật ký thực thi

- 05/11: xác nhận branch/HEAD cd4a78f; probe baseline tái hiện 5/5 tình huống lỗi (renew/bootstrap writer, cache mất/hỏng, SSO). Các writer/lỗi đều xác nhận đã tiêm. Đây là mốc bắt đầu, trước khi có kết quả nghiệm thu bên dưới.

### Bằng chứng và các finding trong lượt thực thi

- Baseline `cd4a78f`: 28 test cũ đạt; hai regression writer xen ngay trước ghi thất bại. Probe riêng xác nhận thêm SSO ghi đè và cache mất/hỏng resolve khi chưa hydrate. Không dùng số bài cũ để nghiệm thu bản mới.
- Review độc lập fresh context đọc toàn bộ 42 file PR/task, gồm cả backend có sẵn. Phát hiện ban đầu 4 P2: SSO reservation bị bỏ quên; cold bootstrap bị supersede trước winner commit; mất guard khi legacy đổi ngữ cảnh; JWT JSON null/claims sai kiểu. Các finding này đã có regression.
- Review lại tìm thêm 2 P2: cùng sid nhưng SSO đổi epoch làm renew thu hồi media; cold bootstrap cạnh tranh SSO chưa có identity bị bỏ sót. Đã thêm test native nhiều tab cho cold/warm/pending/committed và sửa việc nhận successor. Review cuối đọc lại toàn bộ delta, xác nhận không còn finding P0/P1/P2. Reviewer tự chạy 54 PROFILE unit và 7 regression Chromium, kiểm tra diff; test-only bổ sung /auth/me sau đó cũng được đọc và xác nhận không có vấn đề.
- Tự review bổ sung: callback cache cũ đến RAM muộn; logout sid cũ không được xóa phiên mới; snapshot sau commit bị giữ lại đến sau tín hiệu logout; mất cache legacy khi nguồn 503 vẫn giữ RAM/media; token event đã trùng danh tính RAM chỉ đồng bộ display. Mất/hỏng cache chuẩn khi nguồn 503 cũng giữ RAM/media, chỉ tombstone đúng sid hoặc backend xác nhận mới thu hồi. Đều có kiểm thử bằng module/component thật.
- Toàn bộ api-client cuối cùng **85/85 đạt (55 bài PROFILE/store/coordinator)**, gồm fallback /auth/me khi runtime renew cũ không trả user. Typecheck/lint hai app và build hai app đạt; doctor build còn cảnh báo chunk >500 kB. Không thêm dependency.
- Tích hợp local thật: PostgreSQL 16 container `profile01-postgres-test`, chỉ `127.0.0.1:55452`; database Web `profile_test`, Tele `tele_profile_test`. Chạy migration Django/Alembic thật. 68 test Web trên PostgreSQL và 36 test Tele/41 subtest đạt. Các unit fixture chạy cấu hình riêng, không dùng allowlist/cờ của server tích hợp.
- Bài `profileFullstack.browser.test.mjs` không route/mock API: Web 8192, Tele 8191, apps 5197/5198; bốn role đạt SSO/reload/renew/sửa hồ sơ qua Web API/mở trực tiếp/đổi tài khoản/thu hồi, cùng WebSocket thật. Database và tài khoản đều giả. Thiết lập tám user `profile01-{admin,receptionist,doctor,patient}` và hậu tố `-b`, password thử `Profile01Test123!`, tên user phụ `Người mới {role}`, email `profile01-{role}[-b]@example.test`; không dùng dữ liệu production.
- Diễn tập ngắt/chạy lại Web backend thật giữ nguyên tab Chromium: renew lỗi hữu hạn, RAM/profile/revision còn nguyên; khởi động lại và renew thành công. Log, ảnh, script môi trường chỉ giữ `.production-smoke`, không stage.
- Bộ Chromium mock API + native IndexedDB cuối cùng **56/56 đạt** (241 giây), gồm ma trận 4 role × 375/768/1280px, keyboard/Escape/focus, HTTP/WS/ảnh/PDF/POST đang chờ khi renew, native isolation/abort/timeout, SSO/renew/bootstrap đảo thứ tự, lỗi cache, volatile retry, legacy queued/delivered và callback logout muộn. Đợt trước tìm được reverify thừa sau token event cùng identity; bản cuối đã sửa và chạy lại toàn bộ. Bộ này không phải E2E domain/full stack.
- `dev` đã lên `82c77304b76678f57b585b52f05cbc65062cfc6e` (PDF/lịch trực/transcript); merge base của PR vẫn `fa818e8`. Diễn tập ba chiều, chuẩn hóa LF, cả ba file giao nhau (`BookAppointmentPage.tsx`, `index.ts`, `AuthenticatedPdf.tsx`) ghép sạch; các hunk PDF/booking/transcript của base được giữ. Chưa nhập dev vào nhánh hoặc tuyên bố đã build một bản ghép dev mới.
- #149 hiện đóng, chưa merge; HEAD `1abf11a113f447e6f89c5488b2240126383f664a`. Diễn tập từng hunk ba chiều với working tree, không nhập PR đó: chuẩn hóa LF trước khi đối chiếu, còn conflict `authStore.ts`, `axiosInstance.ts`, `browserSession.ts`, `sessionRevocation.ts`; `notificationConnection.ts` ghép sạch. Chưa có bản ghép chạy test, không tuyên bố nghiệm thu tích hợp #149.

Các cổng kiểm thử/type/lint/build và review độc lập đã đạt. Đây là bản ghi đóng băng trước commit/push; kết quả thao tác Git được đối chiếu trong lịch sử nhánh PR #152. Không merge hoặc deploy.

### Lệnh kiểm chứng đã dùng

Môi trường: Windows/PowerShell, Node 25.8.2, Chromium Playwright 1243, PostgreSQL 16; dependency hiện có, không sửa manifest/lockfile. Chạy từ root repository trừ khi ghi rõ cwd.

```powershell
node --import ./tele/frontend/packages/api-client/tests/registerTypeScript.mjs --test tele/frontend/packages/api-client/tests/*.test.ts
# PLAYWRIGHT_MODULE trỏ tới Playwright cài riêng cho harness; không thêm dependency app.
# PLAYWRIGHT_CHROMIUM_EXECUTABLE trỏ tới Chromium 1243 trên máy kiểm thử.
node --test --test-concurrency=1 tele/frontend/apps/doctor-admin-app/tests/displayProfile.browser.test.mjs tele/frontend/apps/doctor-admin-app/tests/sessionCache.browser.test.mjs tele/frontend/apps/doctor-admin-app/tests/sessionConsumers.browser.test.mjs
node --test tele/frontend/apps/doctor-admin-app/tests/profileFullstack.browser.test.mjs
# cwd tele/frontend/packages/ui
node scripts/build-theme.mjs
# cwd từng app doctor-admin-app và patient-app
node node_modules/typescript/bin/tsc -b
node node_modules/vite/bin/vite.js build
# cwd tele/frontend: oxlint src của hai app, packages/api-client/src và các test/component thay đổi
apps/doctor-admin-app/node_modules/.bin/oxlint.cmd packages/api-client/src packages/api-client/tests packages/ui/src/AuthenticatedImage.tsx packages/ui/src/AuthenticatedPdf.tsx apps/doctor-admin-app/src apps/patient-app/src
# cwd tele/backend, env giả cho unit fixture (UNIFIED_SESSIONS_ENABLED=false; từng test bật cờ theo fixture)
python -m pytest -q tests/test_display_profile.py tests/test_sso.py tests/test_browser_sessions.py tests/test_session_lifetime.py
# cwd web/backend, DATABASE_URL trỏ PostgreSQL thử, cấu hình fixture unit mặc định
python manage.py test apps.telemedicine.test_browser_sessions.SessionGrantTests apps.telemedicine.tests apps.users.test_browser_sessions --noinput
# cwd root
git diff --check
```

Vite mock API dùng staff 5187/patient 5188, `VITE_UNIFIED_SESSIONS_ENABLED=true`, `VITE_API_BASE_URL=/api/v1`, `VITE_DENTAI_WEB_URL` cùng origin app. Vite full stack dùng staff 5197/patient 5198, API `http://127.0.0.1:8191/api/v1`, Web `http://127.0.0.1:8192`; Web allowlist đúng ba origin 8192/5197/5198 và service scope session.read/session.exchange/sso.exchange/account_state.read. Script env/harness ngắt/chạy server và dữ liệu giả giữ local, không đưa vào Git.

Giới hạn nghiệm thu: chưa E2E trên domain production/HTTPS; không tuyên bố đã test WebRTC cuộc gọi dài hoặc bản ghép #149/dev mới. Bộ trình duyệt mock kiểm UI/token/transaction; bài full stack riêng kiểm backend/PG/WS thật. Những phần ngoài PROFILE-01 không triển khai trong lượt này.
