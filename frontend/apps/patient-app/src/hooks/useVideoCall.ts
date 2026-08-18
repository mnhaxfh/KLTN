// hooks/useVideoCall.ts (copy giống nhau ở cả 2 app)
import { useState, useRef, useCallback, useEffect } from "react";
import { Room, RoomEvent, Track, createLocalTracks, type RemoteTrack, type RemoteParticipant, type LocalTrack } from "livekit-client";
import { api } from "../api";
import { createVideoApi } from "@app/api-client";

const videoApi = createVideoApi(api);

export function useVideoCall(appointmentId: string) {
  const [status, setStatus] = useState<"idle" | "connecting" | "connected" | "ended" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isMicOn, setIsMicOn] = useState(true);
  const [isCamOn, setIsCamOn] = useState(true);

  const roomRef = useRef<Room | null>(null);
  const localTracksRef = useRef<LocalTrack[]>([]);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);

  const join = useCallback(async () => {
    setStatus("connecting");
    setErrorMessage(null);
    try {
      // 1. Xin quyền Camera + Mic & tạo local tracks TRƯỚC để trình duyệt hiển thị popup hỏi quyền ngay lập tức
      let tracks: LocalTrack[] = [];
      try {
        tracks = await createLocalTracks({ audio: true, video: true });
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

      // 2. Lấy token & livekit_url từ backend API
      const { livekit_url, token } = await videoApi.join(appointmentId);

      // 3. Khởi tạo LiveKit Room
      const room = new Room();
      roomRef.current = room;

      const attachRemoteTrack = (track: RemoteTrack) => {
        if (track.kind === Track.Kind.Video && remoteVideoRef.current) {
          track.attach(remoteVideoRef.current);
        } else if (track.kind === Track.Kind.Audio) {
          track.attach(); // audio tự phát
        }
      };

      // Nhận track của người bên kia (bác sĩ/bệnh nhân) khi họ publish track mới
      room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
        attachRemoteTrack(track);
      });

      room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
        track.detach();
      });

      // Báo cho UI biết khi người bên kia rời phòng hoặc cuộc gọi bị ngắt
      room.on(RoomEvent.ParticipantDisconnected, () => setErrorMessage("Người kia đã rời cuộc gọi."));
      room.on(RoomEvent.Disconnected, () => setStatus("ended"));

      // 4. Kết nối tới server LiveKit
      await room.connect(livekit_url, token);

      // 5. Gắn track của participant đã ở sẵn trong phòng (nếu người đó vào phòng trước mình)
      room.remoteParticipants.forEach((participant: RemoteParticipant) => {
        participant.trackPublications.forEach((pub) => {
          if (pub.track) {
            attachRemoteTrack(pub.track as RemoteTrack);
          }
        });
      });

      // 6. Publish local tracks đã tạo lên phòng
      for (const track of tracks) {
        await room.localParticipant.publishTrack(track);
      }

      setIsMicOn(true);
      setIsCamOn(true);
      setStatus("connected");
    } catch (err: any) {
      console.error("Lỗi join room LiveKit:", err);
      setStatus("error");
      setErrorMessage("Không thể kết nối tới phòng gọi LiveKit. Vui lòng kiểm tra lại kết nối mạng hoặc máy chủ.");
    }
  }, [appointmentId]);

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
    await videoApi.end(appointmentId).catch(() => {});
    localTracksRef.current.forEach((track) => track.stop());
    roomRef.current?.disconnect();
    setStatus("ended");
  }, [appointmentId]);

  useEffect(() => {
    return () => {
      localTracksRef.current.forEach((track) => track.stop());
      roomRef.current?.disconnect();
    };
  }, []);

  return {
    status,
    errorMessage,
    isMicOn,
    isCamOn,
    toggleMic,
    toggleCam,
    join,
    endCall,
    localVideoRef,
    remoteVideoRef,
  };
}