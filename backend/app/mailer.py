"""Correos de REHOMI.
Orden: Resend (RESEND_API_KEY) → SMTP (SMTP_HOST, SMTP_USER, SMTP_PASSWORD) → consola en desarrollo.
Quien llama ya da los textos en el idioma de quien lo recibe (i18n.lang_of) y lo dice en `lang`.
Un fallo al enviar nunca rompe la petición: se registra y la app sigue."""
import json
import logging
import smtplib
import ssl
import sys
import urllib.request
from email.message import EmailMessage
from email.utils import parseaddr
from html import escape

from .config import settings
from .i18n import DEFAULT, tr
from .logsafe import mask_email

log = logging.getLogger("rehomi.mail")

PETROL = "#00777B"  # los mismos colores que frontend/src/styles/app.css
CORAL = "#FC7B61"
SAND = "#FDF7F1"  # papel
LOGO_BG = "#005A5E"  # mismo fondo que la imagen del logo


def layout(title: str, paragraphs: list[str], button: tuple[str, str] | None = None, footer: str = "", lang: str = DEFAULT) -> str:
    """Plantilla HTML común. `paragraphs` ya vienen escapados o con HTML seguro."""
    logo_url = f"{settings.origins[0]}/brand/email.png" if settings.origins else ""
    body = "".join(f'<p style="margin:0 0 14px;font-size:16px;line-height:1.55;color:#12343D">{p}</p>' for p in paragraphs)
    cta = ""
    if button:
        label, url = button
        cta = (f'<p style="margin:24px 0"><a href="{escape(url)}" style="display:inline-block;background:{PETROL};'
               f'color:#fff;text-decoration:none;font-weight:700;padding:14px 26px;border-radius:999px">{escape(label)}</a></p>')
    return f"""<!doctype html><html lang="{lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:{SAND};font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{SAND};padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:18px;overflow:hidden">
<tr><td style="background:{LOGO_BG};padding:16px 20px 18px;color:#fff;font-size:22px;font-weight:800">
<img src="{escape(logo_url)}" width="240" height="80" alt="Rehomi" style="display:block;border:0;width:240px;height:auto;color:#fff;font-size:24px;font-weight:800">
<div style="font-size:14px;font-style:italic;font-family:Georgia,serif;opacity:.85;margin:4px 0 0 12px">{escape(tr("correo.lema", lang))} <span style="color:{CORAL}">&#9829;</span></div></td></tr>
<tr><td style="padding:28px">
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.25;color:{PETROL}">{escape(title)}</h1>{body}{cta}
<p style="margin:20px 0 0;font-size:13px;color:#5B7179">{footer or tr("correo.pie", lang)}</p>
</td></tr></table></td></tr></table></body></html>"""


def _text_version(title: str, paragraphs: list[str], button: tuple[str, str] | None) -> str:
    import re
    from html import unescape
    plain = [unescape(re.sub(r"<[^>]+>", "", p)) for p in paragraphs]
    out = [title, "", *plain]
    if button:
        out += ["", f"{button[0]}: {button[1]}"]
    return "\n".join(out)


def show_in_console(to: str, subject: str, text: str):
    """Solo en desarrollo (SQLite, sin proveedor de correo): el correo se ve en la terminal. No pasa por el log."""
    out = f"\n--- Correo sin enviar (falta RESEND_API_KEY o SMTP) para {to} · {subject}\n{text}\n---"
    encoding = sys.stdout.encoding or "utf-8"
    print(out.encode(encoding, "replace").decode(encoding), flush=True)


def send_email(to: str, subject: str, title: str, paragraphs: list[str],
               button: tuple[str, str] | None = None, footer: str = "", lang: str = DEFAULT) -> bool:
    html = layout(title, paragraphs, button, footer, lang)
    text = _text_version(title, paragraphs, button)
    try:
        if settings.resend_api_key:
            req = urllib.request.Request(
                "https://api.resend.com/emails",
                data=json.dumps({"from": settings.mail_from, "to": [to], "subject": subject,
                                 "html": html, "text": text}).encode(),
                headers={"Authorization": f"Bearer {settings.resend_api_key}", "Content-Type": "application/json",
                         "User-Agent": "rehomi/1.0"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=10) as res:
                return 200 <= res.status < 300
        if settings.smtp_host and settings.smtp_user and settings.smtp_password:
            msg = EmailMessage()
            msg["From"], msg["To"], msg["Subject"] = settings.mail_from, to, subject
            msg.set_content(text)
            msg.add_alternative(html, subtype="html")
            if settings.smtp_port == 465:
                with smtplib.SMTP_SSL(settings.smtp_host, 465, context=ssl.create_default_context(), timeout=10) as s:
                    s.login(settings.smtp_user, settings.smtp_password)
                    s.send_message(msg)
            else:
                with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as s:
                    s.starttls(context=ssl.create_default_context())
                    s.login(settings.smtp_user, settings.smtp_password)
                    s.send_message(msg)
            return True
        if settings.is_production:
            # En producción no se escriben enlaces ni contenidos en el log.
            log.error("Correo sin enviar a %s: configura RESEND_API_KEY o SMTP.", mask_email(parseaddr(to)[1]))
        else:
            show_in_console(to, subject, text)
        return False
    except Exception as exc:  # noqa: BLE001 - un correo fallido no debe romper la app
        # Sin el asunto (puede llevar un código) ni la respuesta del servidor de correo
        log.error("No se pudo enviar el correo a %s: %s", mask_email(parseaddr(to)[1]), type(exc).__name__)
        return False


def first_name(full_name: str) -> str:
    return escape(full_name.split(" ")[0])
