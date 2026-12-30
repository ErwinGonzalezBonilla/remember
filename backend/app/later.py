"""Responder primero y trabajar después: avisos push, correos y geocodificación no hacen esperar a nadie.

- Fuera de Vercel (local, Railway, tests): BackgroundTasks de FastAPI. Se ejecutan después de enviar la respuesta.
- En Vercel no hay garantía de que la función siga viva después de responder: el runtime de Python no tiene
  `waitUntil` y Vercel no documenta que BackgroundTasks terminen (hay informes de tareas que no se ejecutan).
  Por eso allí el trabajo empieza al momento en hilos, todo en paralelo, y la respuesta espera como mucho
  AFTER_BUDGET segundos EN TOTAL (desde la primera tarea). Lo que no termine a tiempo sigue en su hilo, sin garantías.

Uso en un endpoint: `later: Later = Depends(get_later)` y `later.add(funcion, *args)`.
"""
import logging
import time
from concurrent.futures import Future, ThreadPoolExecutor

from fastapi import BackgroundTasks, Request

from .config import settings

log = logging.getLogger("rehomi.later")
AFTER_BUDGET = 2.0            # segundos que puede esperar una respuesta en Vercel por su trabajo pendiente
_pool = ThreadPoolExecutor(max_workers=8, thread_name_prefix="rehomi-after")


def inline() -> bool:
    """True donde no se puede confiar en el trabajo después de responder (Vercel)."""
    return settings.on_vercel


def _safe(fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except Exception:  # noqa: BLE001 - un aviso o un correo fallido nunca rompe nada
        log.exception("Falló una tarea en segundo plano (%s)", getattr(fn, "__name__", fn))


class Later:
    def __init__(self, background: BackgroundTasks | None = None, state=None):
        self.background = background
        self.state = state       # request.state: el middleware espera aquí las tareas de Vercel

    def add(self, fn, *args, **kwargs):
        self._add(fn, args, kwargs, wait=True)

    def add_nowait(self, fn, *args, **kwargs):
        """Como add(), pero en Vercel la respuesta no lo espera (p. ej. las coordenadas del mapa, que se pueden
        completar más tarde). Si la función se congela antes de terminar, se pierde: úsalo solo para eso."""
        self._add(fn, args, kwargs, wait=False)

    def hold(self):
        """En Vercel la respuesta espera a sus tareas, y así se notaría si hubo algo que enviar. Con esto espera
        siempre lo mismo (AFTER_BUDGET). Fuera de Vercel no hace nada: ya se responde antes de empezar."""
        if inline() and self.state is not None:
            if not getattr(self.state, "after", None):
                self.state.after = []
                self.state.after_started = time.monotonic()
            self.state.after.append(Future())    # nunca termina: el middleware agota la espera

    def _add(self, fn, args, kwargs, wait: bool):
        if self.background is None and self.state is None:   # sin petición (scripts, cron): al momento
            _safe(fn, *args, **kwargs)
        elif inline() or self.background is None:
            future = _pool.submit(_safe, fn, *args, **kwargs)
            if wait and self.state is not None:
                if not getattr(self.state, "after", None):
                    self.state.after = []
                    self.state.after_started = time.monotonic()
                self.state.after.append(future)
        else:
            self.background.add_task(_safe, fn, *args, **kwargs)


def get_later(request: Request, background: BackgroundTasks) -> Later:
    return Later(background, request.state)
