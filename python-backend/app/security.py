"""Applied bounded ASGI request and compute limits before parsing JSON or running models."""
import hmac
import os
from starlette.responses import JSONResponse

MAX_BODY_BYTES = 3 * 1024 * 1024

class RequestSecurityMiddleware:
    def __init__(self, app):
        self.app = app
        self.active = 0
        self.compute_limit = 2
        self.token = os.getenv("FINAPP_INTERNAL_API_TOKEN", "")
        if os.getenv("FINAPP_ENV") == "production" and len(self.token) < 32:
            raise RuntimeError("A strong internal service token is required in production")

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = dict(scope.get("headers", []))
        async def fail(status, message):
            await JSONResponse({"detail": message}, status_code=status, headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})(scope, receive, send)
        if self.token and not hmac.compare_digest(headers.get(b"x-finapp-internal", b""), self.token.encode()):
            return await fail(403, "Internal service access required")
        length = headers.get(b"content-length", b"0")
        try:
            if int(length) > MAX_BODY_BYTES:
                return await fail(413, "Request body is too large")
        except ValueError:
            return await fail(400, "Invalid request length")
        compute = scope.get("path") == "/api/simulate" and scope.get("method") == "POST"
        if compute and self.active >= self.compute_limit:
            return await fail(503, "Simulation capacity is busy; try again shortly")
        if compute:
            self.active += 1
        try:
            # Buffered only a bounded body and included chunked transfers in the same byte limit.
            body = bytearray()
            while True:
                message = await receive()
                if message["type"] == "http.disconnect":
                    return
                body.extend(message.get("body", b""))
                if len(body) > MAX_BODY_BYTES:
                    return await fail(413, "Request body is too large")
                if not message.get("more_body", False):
                    break
            consumed = False
            async def limited_receive():
                nonlocal consumed
                if not consumed:
                    consumed = True
                    return {"type": "http.request", "body": bytes(body)}
                # Preserved disconnect detection without an immediate busy loop in streaming responses.
                return await receive()
            async def secure_send(message):
                if message["type"] == "http.response.start":
                    message["headers"] = list(message.get("headers", [])) + [(b"cache-control", b"no-store"), (b"x-content-type-options", b"nosniff")]
                await send(message)
            await self.app(scope, limited_receive, secure_send)
        finally:
            if compute:
                self.active -= 1
