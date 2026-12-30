import pytest


@pytest.fixture(autouse=True)
def sin_red(monkeypatch):
    """Los tests no salen a internet: la vista previa de enlaces ve una red sin DNS (salvo que el test la simule)."""
    from app import linkpreview
    linkpreview._cache.clear()

    def no_dns(host, port):
        raise linkpreview.FetchError(f"Sin red en los tests ({host})")
    monkeypatch.setattr(linkpreview, "resolve", no_dns)


@pytest.fixture
def mails(monkeypatch):
    """Los correos que se habrían enviado: [(para, asunto, texto)]."""
    from app import mailer
    sent = []
    monkeypatch.setattr(mailer, "show_in_console", lambda to, subject, text: sent.append((to, subject, text)))
    return sent
