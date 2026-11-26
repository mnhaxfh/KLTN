import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

// All patient, media and live-scribe data here are browser-test fixtures.
const playwrightModule = process.env.PLAYWRIGHT_MODULE;
const { chromium } = await import(playwrightModule ? pathToFileURL(playwrightModule).href : "playwright");
export const baseUrl = process.env.CALL_SCREEN_URL || "http://127.0.0.1:5173";
const reportVersion = record => createHash("sha256")
  .update(JSON.stringify([record.id, record.doctor_diagnosis, record.prescription]))
  .digest("hex");
const doctor = { id: "doctor-test", role: "doctor", approval_status: "approved", full_name: "BS. Kiểm thử", email: "doctor@example.test" };
export const appointmentId = "appointment-test";
export const draftKey = doctor.id + ":" + appointmentId;
export const serverConclusion = "Kết luận đã lưu trên server.";
export const transcriptStartTs = Date.parse("2026-10-27T08:00:00Z") / 1000;

export const fixtureItem = (text, origin = "ai") => ({ text, origin, source_segment_ids: ["segment-1"] });
export function makeScribeSnapshot(mode) {
  const draft = Object.fromEntries(["trieu_chung", "tien_su", "kham_lam_sang", "chan_doan_so_bo", "huong_dieu_tri", "ket_luan"].map(field => [field, []]));
  if (mode === "default") draft.chan_doan_so_bo = [fixtureItem("Gợi ý chẩn đoán kiểm thử")];
  if (["partial", "full", "locked"].includes(mode)) {
    draft.trieu_chung = [fixtureItem("Chảy máu lợi khi chải răng."), fixtureItem("Triệu chứng xuất hiện trong vài ngày.")];
    draft.chan_doan_so_bo = [fixtureItem("Cần đánh giá thêm tình trạng lợi.")];
  }
  if (["full", "locked"].includes(mode)) {
    draft.tien_su = [fixtureItem("Đã từng điều trị nha chu.")];
    draft.kham_lam_sang = [fixtureItem("Ghi nhận biểu hiện qua trao đổi video.")];
    draft.huong_dieu_tri = [fixtureItem("Bác sĩ sẽ kiểm tra và thống nhất kế hoạch.")];
    draft.ket_luan = [fixtureItem("Cần đối chiếu triệu chứng và thăm khám trực tiếp.")];
  }
  if (mode === "locked") draft.trieu_chung[0] = fixtureItem("Nội dung triệu chứng đã được bác sĩ sửa.", "doctor_edit");
  return { appointment_id: appointmentId, room_name: "test-room", version: 1, draft,
    locked_fields: mode === "locked" ? ["trieu_chung"] : [], field_revisions: {},
    suggested_questions: ["full", "locked"].includes(mode) ? ["Triệu chứng bắt đầu từ khi nào?", "Khi chải răng có chảy máu không?", "Bệnh nhân đã chăm sóc răng miệng thế nào?", "Đã dùng biện pháp nào trước đó?"] : [],
    changed_fields: [], status: "listening", error_code: null, retry_after_sec: null, final: false, finalize_requested: false,
    processed_count: 1, pending_count: 0, consecutive_deferrals: 0, deferral_started_at: null, deferral_elapsed_sec: 0,
    deferral_limit_reached: false, deferral_limit_reason: null, can_resume: false, storage_error: null,
    session_started_at: "2026-10-27T08:00:00Z", model: "fixture", prompt_version: "fixture", processed_cursor: { count: 1, last_segment_id: "segment-1" } };
}

const livekitFixture = `
export const RoomEvent = { TrackSubscribed:'subscribed', TrackUnsubscribed:'unsubscribed', ParticipantConnected:'joined', ParticipantDisconnected:'left', Reconnecting:'reconnecting', SignalReconnecting:'signal-reconnecting', Reconnected:'reconnected', Disconnected:'disconnected' };
export const Track = { Kind: { Video:'video', Audio:'audio' } };
function remoteStream() {
  const canvas = document.createElement('canvas'); canvas.width=1280; canvas.height=720;
  const ctx=canvas.getContext('2d'); ctx.fillStyle='#DDE8E6'; ctx.fillRect(0,0,1280,720);
  ctx.fillStyle='#C5D5D2'; ctx.fillRect(80,80,1120,560); ctx.fillStyle='#315C54';
  ctx.font='32px sans-serif'; ctx.textAlign='center'; ctx.fillText('Bệnh nhân · Luồng video kiểm thử',640,360);
  const stream=canvas.captureStream(12); window.__remoteCanvas=canvas; return stream;
}
export async function createLocalTracks() {
  const stream=await navigator.mediaDevices.getUserMedia({video:true,audio:true});
  return stream.getTracks().map(track=>({kind:track.kind,attach(element){element.srcObject=new MediaStream([track]);},detach(){},stop(){track.stop();}}));
}
export class Room {
  name='test-room';
  handlers=new Map(); remoteParticipants=new Map();
  localParticipant={publishTrack:async()=>{},setMicrophoneEnabled:async()=>{},setCameraEnabled:async()=>{}};
  on(event,handler){this.handlers.set(event,handler);return this;}
  async connect(){ window.__fixtureRoom=this; const stream=remoteStream(); const track={kind:'video',sid:'fixture-video',attach(element){element.srcObject=stream;},detach(){}}; this.remoteParticipants.set('patient:fixture',{identity:'patient:fixture',trackPublications:new Map([['video',{track,isSubscribed:true}]])}); }
  disconnect(){window.__disconnects=(window.__disconnects||0)+1;this.handlers.get('disconnected')?.();}
}`;

export async function fixture(options = {}) {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.BROWSER_EXECUTABLE || undefined,
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ["camera", "microphone"], timezoneId: options.timezoneId || "Asia/Ho_Chi_Minh", reducedMotion: options.reducedMotion || "no-preference" });
  await context.addInitScript(({ doctor, draftKey, pendingDraft, origin }) => {
    if (location.origin !== origin || !["http:", "https:"].includes(location.protocol)) return;
    if (!sessionStorage.getItem("fixture-initialized")) {
      localStorage.setItem("access_token", "test-token");
      localStorage.setItem("user", JSON.stringify(doctor));
      if (pendingDraft) localStorage.setItem(draftKey, JSON.stringify({ text: pendingDraft, timestamp: Date.now() - 60_000 }));
      sessionStorage.setItem("fixture-initialized", "true");
    }
  }, { doctor, draftKey, pendingDraft: options.pendingDraft, origin: new URL(baseUrl).origin });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const consoleErrors = [];
  page.on("console", entry => { if (entry.type() === "error") consoleErrors.push(entry.text()); });
  page.__fixtureConsoleErrors = consoleErrors;
  const writes = [];
  let failure = !!options.failSave;
  let pdfFailure = !!options.failPdf;
  let recordsError = !!options.recordError;
  let recordDetailError = !!options.recordDetailError;
  let patientError = !!options.patientError;
  let contextError = options.imagesMode === "error";
  let imageFailure = !!options.imageFailure;
  const reads = [];
  let releasePatient, releaseRecords, releaseMedia;
  const patientGate = options.holdPatient ? new Promise(resolve => { releasePatient = resolve; }) : Promise.resolve();
  const recordsGate = options.holdRecords ? new Promise(resolve => { releaseRecords = resolve; }) : Promise.resolve();
  let releaseRecordDetail;
  const recordDetailGate = options.holdRecordDetail ? new Promise(resolve => { releaseRecordDetail = resolve; }) : Promise.resolve();
  const mediaGate = options.holdMedia ? new Promise(resolve => { releaseMedia = resolve; }) : Promise.resolve();
  let releaseContext;
  const contextGate = options.holdContext ? new Promise(resolve => { releaseContext = resolve; }) : Promise.resolve();
  let joined = false;
  let ended = false;
  let historyRevoked = false;
  let scribe = makeScribeSnapshot(options.scribeMode || "default");
  let scribeFailure = !!options.scribeError;
  let conflict = false;
  let transcript = options.transcript ?? (options.emptyTranscript ? [] : [{ id: "segment-1", speaker: "patient", text: "Nội dung trao đổi kiểm thử.", start_ts: transcriptStartTs, end_ts: transcriptStartTs + 4 }]);
  let transcriptError = !!options.transcriptError;
  const scribeReads = [];
  let releaseScribe;
  const scribeGate = options.holdScribe ? new Promise(resolve => { releaseScribe = resolve; }) : Promise.resolve();
  let releaseSummary;
  const summaryGate = options.holdSummary ? new Promise(resolve => { releaseSummary = resolve; }) : Promise.resolve();
  const image = { image_index: 0, status: "done", annotated_url: "/media/appointments/appointment-test/assets/image", caption: "Mô tả AI trong dữ liệu kiểm thử.", detections: [{ tooth_fdi: "11", mgi_level: 2, match_score: 0.83, source: "fixture" }] };
  const records = [{ id: "current-record", patient_id: "patient-test", doctor_id: doctor.id, appointment_id: appointmentId,
    doctor_diagnosis: options.withoutSavedConclusion ? null : serverConclusion, prescription: options.prescription ?? null, created_at: "2026-10-27T08:00:00Z", updated_at: "2026-10-27T08:00:00Z",
    ai_diagnosis_text: options.noAiSummary ? null : "Nhận định AI của ca hiện tại.", ai_result_metadata: { source: "dentai", dental_case_id: 101, pushed_at: "2026-10-27T07:00:00Z", images: [image] } },
  { id: "old-record", patient_id: "patient-test", doctor_id: doctor.id, appointment_id: "previous-visit", doctor_diagnosis: "Kết luận lần khám trước.", prescription: "Dặn dò lần trước.", created_at: "2026-09-20T08:00:00Z", updated_at: "2026-09-20T08:00:00Z", ai_result_metadata: null }];
  for (const record of records) {
    const version = reportVersion(record);
    record.report_source = { version, ready: true, snapshot: {
      recordId: record.id, patientInfo: { fullName: "Bệnh nhân kiểm thử", patientId: "patient-test", dateOfBirth: "1990-01-01", gender: "female" },
      aiRecord: record.ai_result_metadata ? { dentalCaseId: 101, annotatedUrl: image.annotated_url, clinicalCaption: image.caption, meta: record.ai_result_metadata } : null,
      appointmentId: record.appointment_id, scheduledAt: "2026-10-27T08:00:00Z", reportDate: "2026-10-27T08:00:00Z",
      appointmentReason: "Lý do khám kiểm thử", doctorConclusion: record.doctor_diagnosis ?? "", prescription: record.prescription, doctorName: "Bác sĩ kiểm thử",
    } };
    record.pdf_status = "missing";
  }
  if (["first", "unconsulted"].includes(options.historyMode)) records.splice(1);
  if (options.historyMode === "ai-only") Object.assign(records[1], {
    source: "dentai", doctor_id: null, appointment_id: null, doctor_diagnosis: null, prescription: null,
    ai_diagnosis_text: "Kết quả AI của ca trước chưa có kết luận bác sĩ.", ai_result_metadata: { images: [image] },
  });
  if (["one", "many"].includes(options.historyMode)) Object.assign(records[1], {
    ai_diagnosis_text: "Gợi ý AI của lần khám trước.\nBác sĩ cần đối chiếu với dữ kiện đã lưu.",
    pdf_url: "/stored/private-record.pdf",
    pdf_status: "ready",
    pdf_source_version: records[1].report_source.version,
  });
  if (options.historyMode === "many") {
    Object.assign(records[1], { source: "dentai", doctor_diagnosis: "Kết luận lần khám trước.\nDòng chẩn đoán tiếp theo được lưu đầy đủ để bác sĩ đọc khi mở hồ sơ.",
      prescription: "Hướng dẫn đã lưu:\nTiếp tục theo dõi và chăm sóc răng miệng theo hướng dẫn của bác sĩ.", ai_result_metadata: { images: [image, { ...image, image_index: 1 }] } });
    records.push(...[3, 2, 1].map(month => ({ ...records[1], id: "older-record-" + month, appointment_id: "previous-visit-" + month,
      source: month === 2 ? "dentai" : "tele", doctor_id: month === 2 ? null : doctor.id,
      doctor_diagnosis: month === 2 ? null : "Kết luận kiểm thử tháng " + month + ".", prescription: month === 2 ? null : "Đơn thuốc kiểm thử.",
      ai_diagnosis_text: month === 2 ? "Chỉ có gợi ý AI được lưu ở lần khám này." : null, ai_result_metadata: month >= 2 ? { images: [image] } : null,
      pdf_url: null, created_at: "2026-0" + month + "-10T02:00:00Z" })));
  }
  if (["many", "unconsulted"].includes(options.historyMode)) {
    const pending = { ...records[0], id: "pending-other-doctor", doctor_id: "another-doctor", appointment_id: "future-visit",
      doctor_diagnosis: null, ai_diagnosis_text: "Kết quả AI gắn lịch chưa khám.", ai_result_metadata: { images: [image] },
      created_at: "2026-08-01T08:00:00Z" };
    const blank = { ...pending, id: "blank-conclusion", appointment_id: "visit-with-blank-conclusion", doctor_diagnosis: " \t\n ",
      created_at: "2026-07-01T08:00:00Z" };
    records.splice(2, 0, pending, blank);
  }
  if (options.extraCurrentRecord) records.splice(1, 0, { ...records[0], id: "current-ai-only", doctor_id: null, source: "dentai", doctor_diagnosis: null });
  const currentImages = Array.from({ length: 4 }, (_, index) => ({ ...image, image_index: index,
    annotated_url: `/media/appointments/${appointmentId}/assets/current-${index + 1}`,
    caption: `Ảnh răng hiện tại ${index + 1}.\nMô tả kết quả phân tích từ dữ liệu kiểm thử.`,
    detections: index === 3 ? [] : [{ tooth_fdi: String(11 + index), mgi_level: index % 3, match_score: 0.83, source: "fixture" }] }));
  let clinicalContext = { appointment_id: appointmentId, ai_result: null };
  if (options.imagesMode) {
    records[0].ai_result_metadata = options.imagesMode === "annotated" ? { source: "dentai", pushed_at: "2026-10-27T07:05:00Z", images: currentImages } : null;
    if (options.imagesMode !== "empty") clinicalContext = { appointment_id: appointmentId, ai_result: {
      case_id: "case-current-reference", image_id: "image-current-reference", analyzed_at: "2026-10-27T07:05:00Z", summary: "Phân tích ảnh của ca hiện tại.\nBác sĩ kiểm tra kết quả trước khi kết luận.", confidence_percent: options.noConfidence ? null : 87,
      assets: currentImages.map((item, index) => ({ asset_id: `current-${index + 1}`, kind: "annotated_image", download_ticket_endpoint: `/tickets/current-${index + 1}`, download_url: item.annotated_url })),
    } };
    for (const record of records.slice(1)) {
      if (record.appointment_id === appointmentId || !record.ai_result_metadata?.images?.length) continue;
      record.ai_result_metadata = { ...record.ai_result_metadata, source: "dentai", pushed_at: record.created_at,
        images: record.ai_result_metadata.images.map((item, index) => ({ ...item, annotated_url: `/media/history/${record.id}/${index + 1}`, caption: "Ảnh trong hồ sơ trước để bác sĩ đối chiếu." })) };
    }
  }
  await page.route(/\/node_modules\/\.vite\/deps\/livekit-client\.js(?:\?|$)/, route => route.fulfill({ contentType: "text/javascript", body: livekitFixture }));
  await page.route("**/api/v1/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^.*\/api\/v1/, "");
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PATCH,OPTIONS" };
    const send = (data, status = 200) => route.fulfill({ status, headers, contentType: "application/json", body: JSON.stringify(data) });
    if (path === "/medical-records/current-record" && request.method() === "GET") {
      await recordDetailGate;
      return recordDetailError ? send({ detail: "Lỗi nguồn phiếu kiểm thử" }, 503) : send(records[0]);
    }
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.method() === "GET") reads.push({ path, headers: request.headers() });
    if (path === "/medical-records/current-record/upload-pdf") {
      const body = request.postDataBuffer();
      const version = body.toString().match(/name="source_version"\r\n\r\n([^\r]+)/)?.[1];
      writes.push({ path, version });
      if (pdfFailure) return send({ detail: "Lỗi lưu PDF kiểm thử" }, 503);
      if (version !== records[0].report_source.version) return send({ detail: "Stale PDF fixture" }, 409);
      records[0].pdf_status = "ready"; records[0].pdf_url = "/stored/current.pdf"; records[0].pdf_source_version = version;
      return send(records[0]);
    }
    if (request.method() !== "GET") writes.push({ path, body: request.postDataJSON() });
    if (path === `/appointments/${appointmentId}`) return send({ id: appointmentId, patient_id: "patient-test", doctor_id: doctor.id, doctor_name: doctor.full_name, status: "confirmed", reason: "Tái khám tình trạng răng miệng", scheduled_at: "2026-10-27T08:00:00Z", scheduled_end_at: "2026-10-27T08:30:00Z", schedule_revision: 1 });
    if (path === `/appointments/${appointmentId}/completed-history`) {
      const callId = new URL(request.url()).searchParams.get("call_id");
      await recordsGate;
      if (options.recordDelay) await new Promise(resolve => setTimeout(resolve, options.recordDelay));
      if (recordsError) return send({ detail: "fixture unavailable" }, 503);
      if (callId && (callId !== "history-call-test" || historyRevoked || ended)) return send({ detail: "fixture revoked" }, 403);
      if (options.noRecords) return send([]);
      return send(records.filter(record => record.appointment_id?.startsWith("previous-visit")
        && (!options.callHistory || record.id !== "old-record" || callId)).map(record => {
        const otherDoctor = options.callHistory && record.id === "old-record";
        return {
          appointment_id: record.appointment_id,
          scheduled_at: record.id === "old-record" ? "2026-09-19T01:30:00Z" : record.created_at,
          doctor_id: otherDoctor ? "another-doctor" : doctor.id,
          doctor_name: otherDoctor ? "Bác sĩ hồ sơ cũ" : doctor.full_name,
          reason: record.id === "old-record" ? "Lý do khám lần trước." : null,
          record_id: record.doctor_id ? record.id : null,
        };
      }));
    }
    if (path === "/doctor/patient/patient-test") {
      await patientGate;
      if (patientError) return send({ detail: "fixture patient unavailable" }, 503);
      return send({ patient: options.noPatient ? null : { patient_id: "patient-test", full_name: "Bệnh nhân kiểm thử", gender: "female", date_of_birth: "1998-05-12", phone_number: "0900000000", address: "Địa chỉ kiểm thử", medical_history: options.noHistory ? "  " : "Tiền sử điều trị nha chu. Ghi chú đầy đủ dành cho kiểm thử." }, medical_records: records, appointment_history: options.patientAppointments || [], completed_appointments: options.profileCompletedAppointments || [] });
    }
    if (path.startsWith("/video/room/")) return send({ room_name: "test-room", call_state: historyRevoked || ended ? "ended" : joined || options.ongoingHistory ? "ongoing" : "not_started", can_join: !historyRevoked && !ended, schedule_revision: 1,
      history_access_call_id: options.callHistory && !historyRevoked && (joined || options.ongoingHistory) ? "history-call-test" : null });
    if (path === "/video/join") { joined = true; return send({ room_name: "test-room", livekit_url: "ws://fixture.test", token: "fixture" }); }
    if (path === "/video/end") { ended = true; return send({}); }
    if (path === "/appointments") return send(options.appointments || []);
    const priorRecord = records.find(record => record.id !== "current-record" && path === `/medical-records/${record.id}`);
    if (priorRecord) {
      const otherDoctor = options.callHistory && priorRecord.id === "old-record";
      if (otherDoctor && (historyRevoked || ended || !(joined || options.ongoingHistory))) return send({ detail: "fixture revoked" }, 403);
      return send({
        ...priorRecord,
        doctor_id: otherDoctor ? "another-doctor" : priorRecord.doctor_id,
        access_scope: otherDoctor ? "call_history" : "standard",
        access_call_id: otherDoctor ? "history-call-test" : null,
        report_source: { ...priorRecord.report_source, snapshot: {
          ...priorRecord.report_source.snapshot, recordId: priorRecord.id, appointmentId: priorRecord.appointment_id,
          doctorConclusion: priorRecord.doctor_diagnosis, prescription: priorRecord.prescription,
        } },
      });
    }
    if (path.startsWith("/medical-records/by-patient/")) {
      await recordsGate;
      if (options.recordDelay) await new Promise(resolve => setTimeout(resolve, options.recordDelay));
      if (recordsError) return send({ detail: "fixture unavailable" }, 503);
      if (options.callHistory) {
        const expanded = new URL(request.url()).searchParams.has("call_appointment_id") && !historyRevoked;
        return send(records.filter(record => expanded || record.id !== "old-record").map(record => record.id === "old-record"
          ? { ...record, doctor_id: record.doctor_id && "another-doctor", doctor_name: record.doctor_id && "Bác sĩ hồ sơ cũ",
            access_scope: "call_history", access_call_id: "history-call-test" }
          : { ...record, access_scope: "standard", access_call_id: null }));
      }
      return send(options.noRecords ? [] : records);
    }
    if (path.endsWith("/clinical-context")) {
      await contextGate;
      if (options.contextDelay) await new Promise(resolve => setTimeout(resolve, options.contextDelay));
      if (contextError) return send({ detail: "fixture unavailable" }, 503);
      return send(clinicalContext);
    }
    if (path === "/calls/live-scribe/config") return send({ enabled: true });
    if (path.endsWith("/live-scribe") && request.method() === "GET") {
      scribeReads.push({ at: Date.now(), since: new URL(request.url()).searchParams.get("since_version") });
      await scribeGate;
      if (scribeFailure) return send({ detail: "fixture unavailable" }, 503);
      return send(new URL(request.url()).searchParams.get("since_version") === String(scribe.version) ? { version: scribe.version, unchanged: true } : scribe);
    }
    if (path.endsWith("/live-scribe") && request.method() === "PATCH") {
      const body = request.postDataJSON();
      if (conflict && body.operation === "edit") {
        conflict = false;
        scribe = { ...scribe, version: scribe.version + 1,
          field_revisions: { ...scribe.field_revisions, [body.field]: (scribe.field_revisions[body.field] || 0) + 1 },
          draft: { ...scribe.draft, [body.field]: [fixtureItem("Nội dung cập nhật từ phiên khác.", "doctor_edit")] } };
        return send({ detail: { error_code: "live_scribe_stale_version" } }, 409);
      }
      if (body.expected_version !== scribe.version) return send({ detail: { error_code: "live_scribe_stale_version" } }, 409);
      if (body.operation === "edit") scribe = { ...scribe, draft: { ...scribe.draft, [body.field]: body.value.trim() ? [fixtureItem(body.value, "doctor_edit")] : [] },
        locked_fields: [...new Set([...scribe.locked_fields, body.field])],
        field_revisions: { ...scribe.field_revisions, [body.field]: (scribe.field_revisions[body.field] || 0) + 1 } };
      if (body.operation === "unlock") scribe = { ...scribe, locked_fields: scribe.locked_fields.filter(field => field !== body.field),
        field_revisions: { ...scribe.field_revisions, [body.field]: (scribe.field_revisions[body.field] || 0) + 1 } };
      if (body.operation === "resume") scribe = { ...scribe, deferral_limit_reached: false, status: "listening", retry_after_sec: null };
      scribe = { ...scribe, version: scribe.version + 1 };
      return send(scribe);
    }
    if (path.endsWith("/transcript")) return send(transcript);
    if (path.endsWith("/transcript-view")) return transcriptError ? send({ detail: 'synthetic unavailable' }, 503) : send({ appointment_id: appointmentId,
      room_name: new URL(request.url()).searchParams.get('room_name'), segments: transcript, gaps: options.transcriptGaps ?? [] });
    if (path.endsWith("/summarize")) {
      await summaryGate;
      return send({ ket_luan: "Kết luận từ tóm tắt kiểm thử.", chan_doan_so_bo: null, huong_dieu_tri: null });
    }
    if (path === "/doctor/diagnose") {
      if (failure) return send({ detail: "fixture save error" }, 500);
      records[0].doctor_diagnosis = request.postDataJSON().diagnosis;
      if (request.postDataJSON().prescription != null) records[0].prescription = request.postDataJSON().prescription;
      records[0].report_source = { ...records[0].report_source,
        version: reportVersion(records[0]),
        snapshot: { ...records[0].report_source.snapshot, doctorConclusion: records[0].doctor_diagnosis, prescription: records[0].prescription } };
      records[0].pdf_status = "missing"; records[0].pdf_url = null; records[0].pdf_source_version = null;
      return send(records[0]);
    }
    if (path.startsWith("/media/")) await mediaGate;
    if (/^\/media\/medical-records\/[^/]+\/pdf$/.test(path)) return route.fulfill({ headers, contentType: "application/pdf", body: "%PDF-1.4\n% Browser-test PDF fixture\n%%EOF" });
    if (options.imagesMode && path.startsWith("/media/")) {
      if (imageFailure && path.includes("current-1")) return send({ detail: "fixture image unavailable" }, 403);
      const old = path.includes("/history/");
      const number = path.match(/(\d+)$/)?.[1] || "1";
      return route.fulfill({ headers, contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="${old ? "#e8eeee" : "#e9f1fb"}"/><path d="M260 170 Q260 115 330 125 L400 145 L470 125 Q540 115 540 170 L510 400 Q490 460 450 360 L400 285 L350 360 Q310 460 290 400Z" fill="#ffffff" stroke="#7896b9" stroke-width="10"/><text x="400" y="540" font-family="sans-serif" text-anchor="middle" font-size="28" fill="#084cb2">${old ? "Hồ sơ trước" : "Hiện tại"} · Ảnh ${number}</text></svg>` });
    }
    if (path.startsWith("/media/")) return route.fulfill({ headers, contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="480"><rect width="800" height="480" fill="#eff6ff"/><text x="400" y="240" text-anchor="middle" fill="#084cb2" font-size="28">Ảnh răng · Dữ liệu kiểm thử</text></svg>' });
    return send({ results: [], unread_count: 0, count: 0 });
  });
  const editor = page.getByRole("textbox", { name: "Kết luận của bác sĩ", exact: true, includeHidden: true });
  try {
    await page.goto(`${baseUrl}/call/${appointmentId}`);
    await editor.waitFor({ state: "attached" });
  } catch (error) {
    console.error("Synthetic call fixture failed", { url: page.url(), text: await page.locator("body").innerText().catch(() => ""), errors });
    await browser.close(); throw error;
  }
  return { browser, context, page, editor, writes, errors, scribeReads, reads,
    getRecord: () => structuredClone(records[0]),
    setRecord: values => Object.assign(records[0], values),
    recoverPdf: () => { pdfFailure = false; },
    recoverTranscript: () => { transcriptError = false; },
    revokeHistory: () => { historyRevoked = true; },
    recoverContext: () => { contextError = false; }, recoverImages: () => { imageFailure = false; },
    recoverPatient: () => { patientError = false; },
    recoverRecordDetail: () => { recordDetailError = false; },
    releaseRecordDetail: () => releaseRecordDetail?.(),
    releaseMedia: () => releaseMedia?.(),
    releaseAll: () => { releasePatient?.(); releaseRecords?.(); releaseRecordDetail?.(); releaseMedia?.(); releaseContext?.(); releaseScribe?.(); },
    allowSave: () => { failure = false; }, recoverRecords: () => { recordsError = false; },
    setScribe: mode => { scribe = { ...makeScribeSnapshot(mode), version: scribe.version + 1 }; },
    changeScribe: data => { scribe = { ...scribe, ...data, version: scribe.version + 1 }; },
    getScribe: () => structuredClone(scribe), setScribeError: value => { scribeFailure = value; },
    releaseScribe: () => releaseScribe?.(), releaseSummary: () => releaseSummary?.(), conflictNextEdit: () => { conflict = true; },
    setTranscript: count => { transcript = Array.from({ length: count }, (_, index) => ({ id: "segment-" + (index + 1), speaker: index % 2 ? "doctor" : "patient", text: "Nội dung trao đổi kiểm thử số " + (index + 1) + ".", start_ts: transcriptStartTs + index * 4, end_ts: transcriptStartTs + index * 4 + 3 })); },
  };
}

export async function joinCall(page) {
  await page.getByRole("button", { name: "Cho phép Camera & Micro", exact: true }).click();
  await page.getByRole("button", { name: "Tham gia cuộc gọi", exact: true }).click();
  try { await page.getByRole("button", { name: "Kết thúc cuộc gọi", exact: true }).waitFor(); }
  catch (error) {
    console.error("Synthetic join failed", { text: await page.locator("body").innerText(), consoleErrors: page.__fixtureConsoleErrors });
    throw error;
  }
  await page.waitForFunction(() => [...document.querySelectorAll("video")].every(video => video.srcObject?.getVideoTracks().some(track => track.readyState === "live")));
}
