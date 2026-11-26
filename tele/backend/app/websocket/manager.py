from fastapi import WebSocket

class ConnectionManager:
    def __init__(self):
        self.active_connections: dict[str, list[WebSocket]] = {}
        self.tokens: dict[WebSocket, str] = {}

    async def connect(self, user_id: str, websocket: WebSocket, token: str = ""):
        await websocket.accept()
        self.active_connections.setdefault(user_id, []).append(websocket)
        self.tokens[websocket] = token

    def disconnect(self, user_id: str, websocket: WebSocket):
        self.tokens.pop(websocket, None)
        if user_id in self.active_connections:
            if websocket in self.active_connections[user_id]:
                self.active_connections[user_id].remove(websocket)
            if not self.active_connections[user_id]:
                del self.active_connections[user_id]

    async def close_user(self, user_id: str, code: int = 4401):
        for ws in list(self.active_connections.get(user_id, [])):
            try:
                await ws.close(code=code, reason="Dịch vụ tạm chưa sẵn sàng." if code == 1013 else "Phiên đăng nhập đã bị thu hồi.")
            except Exception:
                pass
            finally:
                self.disconnect(user_id, ws)

    async def send_to_user(self, user_id: str, message: dict):
        for ws in list(self.active_connections.get(user_id, [])):
            await ws.send_json(message)

manager = ConnectionManager()
