from fastapi import APIRouter, WebSocket, WebSocketDisconnect, Query
from app.websocket.manager import manager
from app.core.security import decode_access_token

router = APIRouter()

@router.websocket("/ws/appointments")
async def appointment_ws(websocket: WebSocket, token: str = Query(...)):
    try:
        payload = decode_access_token(token)
        user_id = payload["sub"]
    except Exception:
        await websocket.close(code=4401)
        return

    await manager.connect(user_id, websocket)
    try:
        while True:
            await websocket.receive_text()  # giữ kết nối sống, không cần xử lý input
    except WebSocketDisconnect:
        manager.disconnect(user_id, websocket)