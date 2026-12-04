"""Medir antes de optimizar: cabecera Server-Timing en cada respuesta y registro de las peticiones lentas.

En Vercel, antes de enviar la respuesta espera (como mucho lo que quede de later.AFTER_BUDGET) a que terminen
los avisos y correos lanzados en paralelo por la petición: ver app/later.py.
"""
import logging
import time
from concurrent.futures import wait

import anyio

from . import later

log = logging.getLogger("rehomi.timing")
SLOW_MS = 300


class TimingMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        start = time.perf_counter()

        async def send_timed(message):
            if message["type"] == "http.response.start":
                state = scope.get("state") or {}
                pending = state.get("after")
                waited = 0.0
                if pending:
                    left = later.AFTER_BUDGET - (time.monotonic() - state.get("after_started", time.monotonic()))
                    if left > 0:
                        t = time.perf_counter()
                        await anyio.to_thread.run_sync(lambda: wait(pending, timeout=left))
                        waited = (time.perf_counter() - t) * 1000
                ms = (time.perf_counter() - start) * 1000
                timing = f"app;dur={ms:.1f}" + (f", after;dur={waited:.1f}" if pending else "")
                message.setdefault("headers", [])
                message["headers"] = [*message["headers"], (b"server-timing", timing.encode()),
                                      (b"timing-allow-origin", b"*")]
                if ms > SLOW_MS:
                    log.warning("Petición lenta: %s %s · %d ms · %s", scope["method"], scope["path"],
                                ms, message["status"])
            await send(message)

        await self.app(scope, receive, send_timed)
