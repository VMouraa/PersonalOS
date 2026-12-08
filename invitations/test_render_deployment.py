from pathlib import Path
from tempfile import TemporaryDirectory
from django.test import TestCase, override_settings
from django.urls import Resolver404, resolve

from traineros.settings import database_config_from_url


class RenderDatabaseSettingsTests(TestCase):
    def test_parses_render_postgresql_url_and_ssl_options(self):
        config = database_config_from_url(
            "postgresql://pilot-user:p%40ssword@db.example.test:5432/personalos?sslmode=require"
        )
        self.assertEqual(config["ENGINE"], "django.db.backends.postgresql")
        self.assertEqual(config["NAME"], "personalos")
        self.assertEqual(config["USER"], "pilot-user")
        self.assertEqual(config["PASSWORD"], "p@ssword")
        self.assertEqual(config["HOST"], "db.example.test")
        self.assertEqual(config["OPTIONS"], {"sslmode": "require"})


class RenderSingleOriginRoutingTests(TestCase):
    def test_react_routes_fall_back_to_index_while_api_admin_and_static_are_reserved(self):
        with TemporaryDirectory() as temp_dir:
            frontend_dist = Path(temp_dir)
            (frontend_dist / "index.html").write_text(
                '<!doctype html><div id="root">React pilot</div>',
                encoding="utf-8",
            )
            with override_settings(FRONTEND_DIST=frontend_dist):
                for url in ("/login", "/convite/fake-token", "/painel/alunos"):
                    response = self.client.get(url)
                    self.assertEqual(response.status_code, 200)
                    self.assertContains(response, "React pilot")

        self.assertEqual(resolve("/admin/login/").url_name, "login")
        self.assertEqual(resolve("/api/csrf/").url_name, "csrf-token")
        with self.assertRaises(Resolver404):
            resolve("/static/assets/app.js")
