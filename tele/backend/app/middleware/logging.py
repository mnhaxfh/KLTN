import time, logging, traceback
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import PlainTextResponse
from app.services.system_audit import record_request

logger = logging.getLogger("app")
logging.basicConfig(level=logging.DEBUG)

class LoggingMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        start = time.time()
        private_auth = request.url.path.startswith("/api/v1/auth/session/") or request.url.path == "/api/v1/auth/sso/consume"
        try:
            response = await call_next(request)
        except Exception as exc:
            logger.error(f"Unhandled exception: {traceback.format_exc()}")
            await record_request(request, 500)
            return PlainTextResponse("Internal Server Error", status_code=500,
                                     headers={"Cache-Control": "no-store"} if private_auth else None)
        if private_auth:
            response.headers["Cache-Control"] = "no-store"
        duration = (time.time() - start) * 1000
        logger.info(
            f"{request.method} {request.url.path} "
            f"status={response.status_code} time={duration:.1f}ms"
        )
        await record_request(request, response.status_code)
        return response
