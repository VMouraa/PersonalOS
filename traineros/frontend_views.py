from django.conf import settings
from django.http import HttpResponse


def frontend_app(request):
    """Serve the Vite build for React routes on the Django origin."""
    index_file = settings.FRONTEND_DIST / "index.html"
    try:
        page = index_file.read_text(encoding="utf-8")
    except FileNotFoundError:
        return HttpResponse("Frontend build is missing.", status=503)
    return HttpResponse(page, content_type="text/html; charset=utf-8")
