import { useEffect, useRef, useState, type RefObject, type ReactNode, type CSSProperties } from "react";
import { Badge } from "./Badge";
import { Button } from "./Button";
import { Card, CardContent } from "./Card";
import { Message } from "primereact/message";
import { Skeleton } from "./Skeleton";
import { RoomJoinNotice, roomJoinWindowMessage, type JoinWindowInfo } from "./RoomJoinNotice";
import { ArrowLeft, Mic, MicOff, Video, VideoOff, PhoneOff } from "./DentAiIcons";
import { useFloatingVideo } from "./useFloatingVideo";
import "./CallStage.css";

export type CallStatus = "idle" | "connecting" | "reconnecting" | "connected" | "ended" | "error";
interface Props {
  /** The consultation mode adapts its frame using CSS without replacing either video. */
  displayMode?: "standard" | "consultation";
  readingMode?: boolean;
  onReadingModeChange?: (reading: boolean) => void;
  onElapsedChange?: (seconds: number) => void;
  status: CallStatus;
  permissionStatus: "unknown" | "requesting" | "granted" | "denied";
  localVideoRef: RefObject<HTMLVideoElement | null>;
  remoteVideoRef: RefObject<HTMLVideoElement | null>;
  isMicOn: boolean;
  isCamOn: boolean;
  canJoin: boolean;
  joinBlockReason?: string | null;
  joinWindow?: JoinWindowInfo;
  roomEnded?: boolean;
  otherRole: "Bác sĩ" | "Bệnh nhân";
  errorMessage?: string | null;
  peerLeft: boolean;
  requestPermissions: () => void | Promise<void>;
  join: () => void | Promise<void>;
  toggleMic: () => void | Promise<void>;
  toggleCam: () => void | Promise<void>;
  endCall: () => void | Promise<void>;
  onBack: () => void | Promise<void>;
  panelControl?: ReactNode;
}
const LABELS: Record<CallStatus, string> = {
  idle: "Chưa tham gia", connecting: "Đang kết nối", reconnecting: "Đang kết nối lại",
  connected: "Đang gọi", ended: "Đã kết thúc", error: "Kết nối chưa thành công",
};

/** Video giữ phần tử và ref của LiveKit; thao tác dùng nền tảng PrimeReact chung. */
export function CallStage(props: Props) {
  const { status, permissionStatus, localVideoRef, remoteVideoRef, isMicOn, isCamOn,
    canJoin, roomEnded, otherRole, errorMessage, peerLeft, panelControl, onElapsedChange } = props;
  const consultation = props.displayMode === "consultation";
  const lock = useRef(false);
  const [busy, setBusy] = useState("");
  const [actionError, setActionError] = useState("");
  const [seconds, setSeconds] = useState(0);
  const videoFrame = useRef<HTMLDivElement>(null);
  const floating = useFloatingVideo(videoFrame, consultation && !!props.readingMode);
  useEffect(() => { onElapsedChange?.(seconds); }, [seconds, onElapsedChange]);
  useEffect(() => {
    if (status !== "connected") return;
    const timer = setInterval(() => setSeconds(value => value + 1), 1000);
    return () => clearInterval(timer);
  }, [status]);
  const connected = status === "connected";
  const connecting = status === "connecting" || status === "reconnecting";
  const ended = status === "ended" || roomEnded;
  const showPeerLeft = connected && !ended && peerLeft;
  const blocked = Boolean(busy) || connecting;
  async function act(name: string, action: () => void | Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(name);
    setActionError("");
    try {
      // Gọi ngay trong sự kiện bấm để giữ quyền getUserMedia trên iOS.
      await action();
    } catch {
      setActionError("Không thực hiện được thao tác. Kiểm tra thiết bị hoặc kết nối rồi thử lại.");
    } finally {
      lock.current = false;
      setBusy("");
    }
  }
  return (
    <Card data-reading-mode={!!props.readingMode} className={`min-w-0 overflow-hidden ${consultation ? "call-stage-consultation" : ""}`}>
      <CardContent className={consultation ? "p-0 md:p-0" : "p-0"}>
        <div className="call-status-bar flex flex-wrap items-center justify-between gap-2 border-b border-border p-3">
          <Button type="button" variant="outline" aria-label="Về lịch hẹn" onClick={() => void props.onBack()} className="min-h-11">
            <ArrowLeft size={16} /><span className={consultation ? "hidden md:inline" : undefined}>Về lịch hẹn</span>
          </Button>
          <div className="flex flex-wrap items-center gap-3">
            <Badge variant={connected ? "success" : status === "error" ? "danger" : "info"}>
              {roomEnded ? "Đã kết thúc" : LABELS[status]}
            </Badge>
            {(connected || status === "reconnecting") && <span aria-label="Thời gian kết nối trên thiết bị" className="text-sm font-mono text-muted-foreground">
              {String(Math.floor(seconds / 60)).padStart(2, "0")}:{String(seconds % 60).padStart(2, "0")}
            </span>}
            {panelControl}
            {consultation && props.onReadingModeChange && <Button type="button" variant="outline" className="mobile-video-mode min-h-11 px-2 text-xs" disabled={!connected && !connecting}
              aria-pressed={!!props.readingMode} onClick={() => props.onReadingModeChange?.(!props.readingMode)}>{props.readingMode ? "Xem video" : "Thu nhỏ video"}</Button>}
            {consultation && props.readingMode && <Button type="button" variant="ghost" className="mobile-video-mode min-h-11 px-2 text-xs" onClick={floating.cycleCorner}
              aria-label={`Đổi góc PiP, hiện ở ${{ "top-right": "trên phải", "bottom-right": "dưới phải", "bottom-left": "dưới trái", "top-left": "trên trái" }[floating.corner]}`} title="Đổi góc video nổi"><span className="pip-cycle-icon" aria-hidden="true">↗</span><span className="pip-cycle-label">Đổi góc PiP</span></Button>}
          </div>
        </div>
        <div ref={videoFrame} data-dragging={floating.dragging} className={`call-video-frame relative w-full min-w-0 max-w-full overflow-hidden bg-foreground ${consultation ? "aspect-video" : "aspect-[4/3] min-h-[24rem] sm:aspect-video"}`}
          style={consultation ? { "--pip-x": `${floating.position.x}px`, "--pip-y": `${floating.position.y}px` } as CSSProperties : undefined}
          onClick={event => { if (consultation && props.readingMode && matchMedia("(max-width: 767px)").matches && !floating.consumeClick(event.detail)) props.onReadingModeChange?.(false); }}
          onPointerDown={floating.down} onPointerMove={floating.move} onPointerUp={floating.up} onPointerCancel={floating.up}>
          <video ref={remoteVideoRef} autoPlay playsInline className="absolute inset-0 h-full w-full object-contain" aria-label={`Video ${otherRole.toLowerCase()}`} />
          <div className="call-self-view absolute right-3 top-3 z-10 w-24 overflow-hidden rounded-lg border border-border bg-foreground sm:w-40">
            <div className="relative aspect-video">
              <video ref={localVideoRef} autoPlay playsInline muted className="h-full w-full object-cover" aria-label="Video của bạn" />
              {connected && !isCamOn && <div className="absolute inset-0 grid place-items-center bg-foreground text-background"><VideoOff size={20} /></div>}
            </div>
            <p className="bg-card px-2 py-1 text-xs text-card-foreground">Bạn{connected && !isCamOn ? " · Camera tắt" : ""}</p>
          </div>
          {consultation && props.readingMode && <Button type="button" variant="ghost" aria-label="Xem video lớn" className="mobile-pip-tap absolute inset-0 z-10 h-full w-full rounded-none p-0"><span className="sr-only">Xem video</span></Button>}
          {(!connected || ended) && (
            <div className="absolute inset-0 z-20 flex items-center justify-center overflow-y-auto bg-foreground/95 p-4">
              <div className="max-w-md space-y-4 text-center text-background">
                {connecting ? <>
                  <div role="status" aria-label={LABELS[status]}><Skeleton className="mx-auto h-2 w-40" /></div>
                  <p>{LABELS[status]}…</p>
                </> : ended ? <>
                  <PhoneOff size={32} className="mx-auto" />
                  <h2 className="text-lg font-semibold">Cuộc gọi đã kết thúc</h2>
                  <p className="text-sm">Bạn có thể trở về lịch hẹn để theo dõi kết quả tư vấn.</p>
                </> : <>
                  <Video size={32} className="mx-auto" />
                  <h2 className="text-lg font-semibold">Phòng tư vấn trực tuyến</h2>
                  <p className="text-sm">{canJoin ? 'Cho phép camera và microphone, sau đó tham gia cuộc gọi.' : 'Vui lòng chờ phòng tư vấn mở để tham gia.'}</p>
                  {props.joinWindow && <RoomJoinNotice room={props.joinWindow} />}
                  {permissionStatus === "denied" && <Message severity="warn" text="Quyền camera/microphone bị từ chối. Mở cài đặt quyền của trang trong trình duyệt rồi thử lại." />}
                  {permissionStatus !== "granted" ? (
                    <Button type="button" loading={permissionStatus === "requesting"} disabled={!canJoin || blocked} onClick={() => void act("permission", props.requestPermissions)} className="min-h-11 whitespace-normal">
                      Cho phép Camera & Micro
                    </Button>
                  ) : (
                    <Button type="button" disabled={!canJoin || blocked} loading={busy === "join"} onClick={() => void act("join", props.join)} className="min-h-11">
                      {status === "error" ? "Thử kết nối lại" : "Tham gia cuộc gọi"}
                    </Button>
                  )}
                  {!canJoin && !roomJoinWindowMessage(props.joinWindow ?? {}) && <p className="text-sm">{props.joinBlockReason || 'Chờ thông tin lịch hẹn và phòng gọi tải thành công để tham gia.'}</p>}
                </>}
              </div>
            </div>
          )}
        </div>
        {(errorMessage || actionError) && <div className="space-y-2 p-3" role="alert">
          {errorMessage && <Message severity="warn" text={errorMessage} className="w-full" />}
          {actionError && <Message severity="error" text={actionError} className="w-full" />}
        </div>}
        {showPeerLeft && <div className="p-3" role="status">
          <Message severity="warn" text="Người kia đã rời cuộc gọi." className="w-full" />
        </div>}
        {(connected || status === "reconnecting") && !roomEnded && <div className="call-controls flex flex-wrap items-center justify-center gap-3 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Button type="button" variant={isMicOn ? "outline" : "danger"} disabled={blocked} loading={busy === "mic"} aria-pressed={isMicOn} aria-label={isMicOn ? "Tắt Mic" : "Bật Mic"} onClick={() => void act("mic", props.toggleMic)} className="min-h-11 min-w-11">
            {isMicOn ? <Mic size={16} /> : <MicOff size={16} />}<span className={consultation ? "sr-only sm:not-sr-only" : undefined}>{isMicOn ? "Tắt Mic" : "Bật Mic"}</span>
          </Button>
          <Button type="button" variant={isCamOn ? "outline" : "danger"} disabled={blocked} loading={busy === "camera"} aria-pressed={isCamOn} aria-label={isCamOn ? "Tắt Camera" : "Bật Camera"} onClick={() => void act("camera", props.toggleCam)} className="min-h-11 min-w-11">
            {isCamOn ? <Video size={16} /> : <VideoOff size={16} />}<span className={consultation ? "sr-only sm:not-sr-only" : undefined}>{isCamOn ? "Tắt Camera" : "Bật Camera"}</span>
          </Button>
          <Button type="button" variant="danger" disabled={Boolean(busy)} loading={busy === "end"} onClick={() => void act("end", props.endCall)} className="min-h-11">
            <PhoneOff size={16} /> Kết thúc cuộc gọi
          </Button>
        </div>}
      </CardContent>
    </Card>
  );
}
