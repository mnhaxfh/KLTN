import time, logging, traceback
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import PlainTextResponse

logger = logging.getLogger("app")
logging.basicConfig(level=logging.DEBUG)

class LoggingMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        start = time.time()
        try:
            response = await call_next(request)
        except Exception as exc:
            logger.error(f"Unhandled exception: {traceback.format_exc()}")
            return PlainTextResponse("Internal Server Error", status_code=500)
        duration = (time.time() - start) * 1000
        logger.info(
            f"{request.method} {request.url.path} "
            f"status={response.status_code} time={duration:.1f}ms"
        )
        return response