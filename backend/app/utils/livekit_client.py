from livekit.api import (
    LiveKitAPI,
    AccessToken,
    VideoGrants,
    CreateRoomRequest,
    DeleteRoomRequest,
)
from app.core.config import settings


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


def generate_token(room_name: str, identity: str, display_name: str) -> str:
    token = (
        AccessToken(settings.LIVEKIT_API_KEY, settings.LIVEKIT_API_SECRET)
        .with_identity(identity)
        .with_name(display_name)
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
