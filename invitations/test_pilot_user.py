from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase


class PilotUserCommandTests(TestCase):
    @patch("invitations.management.commands.create_pilot_user.getpass", side_effect=[
        "Strong!PilotPassword2026",
        "Strong!PilotPassword2026",
    ])
    def test_creates_a_regular_account_with_full_name(self, _prompt):
        call_command(
            "create_pilot_user",
            username="pilot-leticia",
            full_name="Letícia Teste",
            verbosity=0,
        )
        user = get_user_model().objects.get(username="pilot-leticia")
        self.assertEqual(user.get_full_name(), "Letícia Teste")
        self.assertTrue(user.check_password("Strong!PilotPassword2026"))
        self.assertFalse(user.is_staff)
        self.assertFalse(user.is_superuser)

    @patch("invitations.management.commands.create_pilot_user.getpass", side_effect=[
        "Strong!PilotPassword2026",
        "Different!PilotPassword2026",
    ])
    def test_rejects_mismatched_passwords(self, _prompt):
        with self.assertRaises(CommandError):
            call_command("create_pilot_user", username="pilot-leticia", verbosity=0)
        self.assertFalse(get_user_model().objects.filter(username="pilot-leticia").exists())
