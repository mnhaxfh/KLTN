// hooks/useVideoCall.ts (copy giống nhau ở cả 2 app)
import { useState, useRef, useCallback, useEffect } from "react";
import { Room, RoomEvent, Track, createLocalTracks, type RemoteTrack, type RemoteParticipant, type LocalTrack } from "livekit-client";
import { api } from "../api";
import { createVideoApi, useAuthStore } from "@app/api-client";
import { confirmCallEnded } from '../lib/finishConsultation';

const videoApi = createVideoApi(api);

export type PermissionStatus = "unknown" | "granted" | "denied" | "requesting";

interface JoinPolicy {
  canJoin: () => boolean;
  onJoinRejected: () => void;
}

export function useVideoCall(appointmentId: string, policy: JoinPolicy) {
  const policyRef = useRef(policy);
  policyRef.current = policy;
  const [status, setStatus] = useState<"idle" | "connecting" | "reconnecting" | "connected" | "ended" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [peerLeft, setPeerLeft] = useState(false);
  const [transcriptRoomName, setTranscriptRoomName] = useState<string | undefined>();
  const [isMicOn, setIsMicOn] = useState(true);
  const [isCamOn, setIsCamOn] = useState(true);
  const [permissionStatus, setPermissionStatus] = useState<PermissionStatus>("unknown");

  const roomRef = useRef<Room | null>(null);
  const localTracksRef = useRef<LocalTrack[]>([]);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const permissionStreamRef = useRef<MediaStream | null>(null);
  const sessionRevokedRef = useRef(false);
  const releaseMedia = useCallback(() => {
    localTracksRef.current.forEach(track => { track.detach(); track.stop(); });
    localTracksRef.current = [];
    permissionStreamRef.current?.getTracks().forEach(track => track.stop());
    permissionStreamRef.current = null;
  }, []);

  const requestPermissions = useCallback(async () => {
    if (sessionRevokedRef.current || !policyRef.current.canJoin()) return;
    setErrorMessage(null);
    setPermissionStatus("requesting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      if (sessionRevokedRef.current || !policyRef.current.canJoin()) {
        stream.getTracks().forEach(track => track.stop());
        setPermissionStatus("unknown");
        return;
      }
      permissionStreamRef.current = stream;
      setPermissionStatus("granted");
    } catch (err: any) {
      console.error("Permission denied:", err);
      setPermissionStatus("denied");
      const isDenied = err?.name === "NotAllowedError" || err?.name === "PermissionDeniedError";
      setErrorMessage(
        isDenied
          ? "Bạn đã từ chối quyền truy cập Camera/Microphone. Vui lòng vào Cài đặt → Safari → Camera & Micro để cấp quyền."
          : "Không thể truy cập Camera/Microphone. Thiết bị có thể đang được ứng dụng khác sử dụng."
      );
    }
  }, []);

  // Đọc quyền mới nhất sau mỗi lần render; chỉ dừng media đang chờ tham gia.
  // Kết nối đã được cấp quyền tiếp tục khi dữ liệu chính sách được làm mới.
  useEffect(() => {
    if ((status === "idle" || status === "error") && !policy.canJoin()) {
      releaseMedia();
      setPermissionStatus(current => current === "granted" || current === "requesting" ? "unknown" : current);
    }
  }, [status, policy, releaseMedia]);

  const join = useCallback(async () => {
    if (sessionRevokedRef.current || !policyRef.current.canJoin()) return;
    setStatus("connecting");
    setErrorMessage(null);
    setPeerLeft(false);
    try {
      // Máy chủ chấp nhận tham gia trước khi tạo media hoặc kết nối LiveKit.
      const { livekit_url, token } = await videoApi.join(appointmentId);
      if (sessionRevokedRef.current) { releaseMedia(); return; }

      // 1. Tạo local tracks — dừng stream tạm từ bước permission trước
      let tracks: LocalTrack[] = [];
      try {
        if (permissionStreamRef.current) {
          permissionStreamRef.current.getTracks().forEach((t) => t.stop());
          permissionStreamRef.current = null;
        }
        tracks = await createLocalTracks({ audio: true, video: true });
        if (sessionRevokedRef.current) { tracks.forEach(track => track.stop()); return; }
        localTracksRef.current = tracks;
        const localVideoTrack = tracks.find((t) => t.kind === Track.Kind.Video);
        if (localVideoTrack && localVideoRef.current) {
          localVideoTrack.attach(localVideoRef.current);
        }
      } catch (mediaErr: any) {
        console.error("Lỗi xin quyền media:", mediaErr);
        setStatus("error");
        setErrorMessage(
          "Không thể truy cập Camera/Microphone. Vui lòng kiểm tra và cấp quyền trong cài đặt trình duyệt."
        );
        return;
      }

      // 3. Khởi tạo LiveKit Room
      const room = new Room();
      roomRef.current = room;

      const localAudioElements = new Map<RemoteTrack, HTMLAudioElement>();

      const attachRemoteTrack = (track: RemoteTrack) => {
        console.log("[LiveKit] attachRemoteTrack kind=", track.kind, "sid=", track.sid);
        if (track.kind === Track.Kind.Video && remoteVideoRef.current) {
          track.attach(remoteVideoRef.current);
        } else if (track.kind === Track.Kind.Audio) {
          // Attach vào <audio> element thực trong DOM để tránh autoplay policy block
          const audioEl = document.createElement("audio");
          audioEl.autoplay = true;
          audioEl.style.display = "none";
          document.body.appendChild(audioEl);
          track.attach(audioEl);
          localAudioElements.set(track, audioEl);
          console.log("[LiveKit] audio element created & attached, autoplay=", audioEl.autoplay, "paused=", audioEl.paused);
          // Nếu browser vẫn block autoplay, thử play() thủ công
          audioEl.play().catch((e) => console.warn("[LiveKit] audioEl.play() blocked:", e));
        }
      };

      const detachRemoteTrack = (track: RemoteTrack) => {
        track.detach();
        const audioEl = localAudioElements.get(track);
        if (audioEl) {
          audioEl.remove();
          localAudioElements.delete(track);
        }
      };

      // Nhận track của người bên kia (bác sĩ/bệnh nhân) khi họ publish track mới
      room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
        console.log("[LiveKit] TrackSubscribed event fired kind=", track.kind);
        attachRemoteTrack(track);
      });

      room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
        detachRemoteTrack(track);
      });

      let peerWasPresent = false;
      const syncPeerPresence = () => {
        if (roomRef.current !== room || sessionRevokedRef.current) return;
        const peerPresent = [...room.remoteParticipants.keys()].some(identity => identity.startsWith("patient:"));
        peerWasPresent ||= peerPresent;
        setPeerLeft(peerWasPresent && !peerPresent);
      };
      room.on(RoomEvent.ParticipantConnected, syncPeerPresence);
      room.on(RoomEvent.ParticipantDisconnected, syncPeerPresence);
      room.on(RoomEvent.Reconnecting, () => setStatus("reconnecting"));
      room.on(RoomEvent.SignalReconnecting, () => setStatus("reconnecting"));
      room.on(RoomEvent.Reconnected, () => {
        if (sessionRevokedRef.current) return;
        setStatus("connected");
        syncPeerPresence();
      });

      room.on(RoomEvent.Disconnected, () => {
        setPeerLeft(false);
        releaseMedia();
        setStatus("ended");
        void videoApi.getRoomStatus(appointmentId).then(state => {
          if (state.end_reason === 'appointment_no_show') {
            setErrorMessage('Phòng chờ đã đóng vì lịch hẹn được ghi nhận vắng mặt. Vui lòng liên hệ lễ tân nếu cần hỗ trợ.');
          } else if (state.end_reason && state.end_reason !== 'completed') {
            setErrorMessage('Cuộc gọi đã dừng vì trạng thái tài khoản hoặc phiên đăng nhập thay đổi.');
          }
        }).catch(() => {});
      });

      // 4. Kết nối tới server LiveKit
      await room.connect(livekit_url, token);
      if (sessionRevokedRef.current) { releaseMedia(); void room.disconnect(); return; }
      syncPeerPresence();
      setTranscriptRoomName(room.name);

      // 5. Gắn track của participant đã ở sẵn trong phòng (nếu người đó vào phòng trước mình)
      room.remoteParticipants.forEach((participant: RemoteParticipant) => {
        console.log("[LiveKit] existing participant", participant.identity, "publications:", participant.trackPublications.size);
        participant.trackPublications.forEach((pub) => {
          console.log("[LiveKit] publication kind=", pub.kind, "subscribed=", pub.isSubscribed, "track=", !!pub.track);
          if (pub.track) {
            attachRemoteTrack(pub.track as RemoteTrack);
          }
        });
      });

      // 6. Publish local tracks đã tạo lên phòng
      for (const track of tracks) {
        if (sessionRevokedRef.current) return;
        await room.localParticipant.publishTrack(track);
      }
      if (sessionRevokedRef.current) return;

      setIsMicOn(true);
      setIsCamOn(true);
      setStatus("connected");
    } catch (err: any) {
      releaseMedia();
      void roomRef.current?.disconnect();
      if (sessionRevokedRef.current) return;
      console.error("Lỗi join room LiveKit:", err);
      setStatus("error");
      if (err?.response?.status === 409) policyRef.current.onJoinRejected();
      const detail = err?.response?.data?.detail;
      setErrorMessage(typeof detail === 'string' ? detail : "Không thể kết nối tới phòng gọi LiveKit. Vui lòng kiểm tra lại kết nối mạng hoặc máy chủ.");
    }
  }, [appointmentId, releaseMedia]);

  const toggleMic = useCallback(async () => {
    if (!roomRef.current) return;
    const nextState = !isMicOn;
    await roomRef.current.localParticipant.setMicrophoneEnabled(nextState);
    setIsMicOn(nextState);
  }, [isMicOn]);

  const toggleCam = useCallback(async () => {
    if (!roomRef.current) return;
    const nextState = !isCamOn;
    await roomRef.current.localParticipant.setCameraEnabled(nextState);
    setIsCamOn(nextState);
  }, [isCamOn]);

  const endCall = useCallback(async () => {
    const revision = useAuthStore.getState().revision;
    const userId = useAuthStore.getState().user?.id;
    const current = () => !sessionRevokedRef.current && useAuthStore.getState().user?.id === userId
      && useAuthStore.getState().revision === revision;
    const closedRoom = await confirmCallEnded(videoApi, appointmentId, current);
    releaseMedia();
    roomRef.current?.disconnect();
    setStatus("ended");
    return closedRoom;
  }, [appointmentId, releaseMedia]);

  useEffect(() => {
    if (status !== 'connected') return;
    // Backend xác minh người tham gia từ LiveKit, không tin cờ do trình duyệt gửi.
    const observe = () => { void videoApi.getRoomStatus(appointmentId).catch(() => {}); };
    observe();
    const timer = window.setInterval(observe, 15_000);
    return () => window.clearInterval(timer);
  }, [appointmentId, status]);

  useEffect(() => {
    sessionRevokedRef.current = false;
    const revoke = (event: Event) => {
      sessionRevokedRef.current = true;
      releaseMedia();
      void roomRef.current?.disconnect();
      setStatus('ended');
      setErrorMessage(event.type === 'tele-session-access-lost'
        ? 'Vui lòng xác thực lại phiên để tham gia cuộc gọi.'
        : 'Tài khoản bị khóa hoặc phiên đăng nhập đã bị thu hồi.');
    };
    window.addEventListener('tele-session-revoked', revoke);
    window.addEventListener('tele-session-access-lost', revoke);
    return () => {
      sessionRevokedRef.current = true;
      window.removeEventListener('tele-session-revoked', revoke);
      window.removeEventListener('tele-session-access-lost', revoke);
      releaseMedia();
      void roomRef.current?.disconnect();
    };
  }, [releaseMedia]);

  return {
    status,
    transcriptRoomName,
    errorMessage,
    peerLeft,
    isMicOn,
    isCamOn,
    permissionStatus,
    requestPermissions,
    toggleMic,
    toggleCam,
    join,
    endCall,
    localVideoRef,
    remoteVideoRef,
  };
}
