from fastapi import APIRouter, WebSocket, WebSocketDisconnect, Query
from app.websocket.manager import manager
from app.core.dependencies import get_current_user
from app.db.database import AsyncSessionLocal
from fastapi import HTTPException

router = APIRouter()

@router.websocket("/ws/appointments")
async def appointment_ws(websocket: WebSocket, token: str = Query(...)):
    try:
        async with AsyncSessionLocal() as db:
            user = await get_current_user(token, db)
        user_id = str(user.id)
    except HTTPException as exc:
        await websocket.close(code=1013 if exc.status_code >= 500 else 4401)
        return

    await manager.connect(user_id, websocket, token)
    try:
        while True:
            await websocket.receive_text()  # giữ kết nối sống, không cần xử lý input
    except WebSocketDisconnect:
        pass
    finally:
        manager.disconnect(user_id, websocket)
