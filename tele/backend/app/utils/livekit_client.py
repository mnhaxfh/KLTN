from livekit.api import (
    LiveKitAPI,
    AccessToken,
    VideoGrants,
    CreateRoomRequest,
    DeleteRoomRequest,
    ListRoomsRequest,
    ListParticipantsRequest,
)
from app.core.config import settings
from datetime import timedelta


def _http_url() -> str:
    import os
    url = settings.LIVEKIT_URL.replace("ws://", "http://").replace("wss://", "https://")
    if os.path.exists("/.dockerenv"):
        url = url.replace("localhost", "livekit-server").replace("127.0.0.1", "livekit-server")
    return url


async def ensure_room(room_name: str):
    """Tạo phòng nếu chưa có — idempotent."""
    async with LiveKitAPI(
        url=_http_url(),
        api_key=settings.LIVEKIT_API_KEY,
        api_secret=settings.LIVEKIT_API_SECRET,
    ) as lk:
        await lk.room.create_room(CreateRoomRequest(name=room_name))


async def room_exists(room_name: str) -> bool:
    async with LiveKitAPI(
        url=_http_url(),
        api_key=settings.LIVEKIT_API_KEY,
        api_secret=settings.LIVEKIT_API_SECRET,
    ) as lk:
        result = await lk.room.list_rooms(ListRoomsRequest(names=[room_name]))
        return any(room.name == room_name for room in result.rooms)


async def room_participants(room_name: str) -> set[str]:
    async with LiveKitAPI(url=_http_url(), api_key=settings.LIVEKIT_API_KEY,
                         api_secret=settings.LIVEKIT_API_SECRET) as lk:
        try:
            result = await lk.room.list_participants(ListParticipantsRequest(room=room_name))
        except Exception as exc:
            if getattr(exc, "code", None) == "not_found":
                return set()
            raise
        return {participant.identity for participant in result.participants}


def generate_token(room_name: str, identity: str, display_name: str, *, ttl: timedelta | None = None) -> str:
    token = (
        AccessToken(settings.LIVEKIT_API_KEY, settings.LIVEKIT_API_SECRET)
        .with_identity(identity)
        .with_name(display_name)
        .with_ttl(ttl if ttl is not None else timedelta(minutes=2))
        .with_grants(VideoGrants(room_join=True, room=room_name, can_publish=True, can_subscribe=True))
    )
    return token.to_jwt()


async def close_room(room_name: str):
    async with LiveKitAPI(
        url=_http_url(),
        api_key=settings.LIVEKIT_API_KEY,
        api_secret=settings.LIVEKIT_API_SECRET,
    ) as lk:
        await lk.room.delete_room(DeleteRoomRequest(room=room_name))
