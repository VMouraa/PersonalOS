from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
import hashlib
from threading import Barrier

from django.contrib.auth import get_user_model
from django.db import close_old_connections
from django.test import TestCase, TransactionTestCase
from django.utils import timezone
from rest_framework.test import APIClient

from invitations.models import Invitation, Registration


class InvitationFlowTests(TestCase):
    def setUp(self):
        self.owner = get_user_model().objects.create_user(
            username="personal", password="Safe-test-password-2026"
        )
        self.invitation = self.create_invitation(self.owner)
        self.public_url = f"/api/public/invitations/{self.token}/"
        self.client = APIClient()

    def create_invitation(self, owner, **overrides):
        token = overrides.pop("token", "a" * 43)
        self.token = token
        values = {
            "owner": owner,
            "plan": "Personal presencial",
            "monthly_fee": "350.00",
            "due_day": 10,
            "token_digest": hashlib.sha256(token.encode()).hexdigest(),
            "expires_at": timezone.now() + timedelta(days=1),
        }
        values.update(overrides)
        return Invitation.objects.create(**values)

    def payload(self, **overrides):
        values = {
            "name": "Mariana Exemplo",
            "email": "mariana@example.com",
            "whatsapp": "67900000000",
        }
        values.update(overrides)
        return values

    def test_expired_invitation_cannot_be_read_or_submitted(self):
        self.invitation.expires_at = timezone.now() - timedelta(seconds=1)
        self.invitation.save(update_fields=["expires_at"])

        self.assertEqual(self.client.get(self.public_url).status_code, 410)
        self.assertEqual(
            self.client.post(self.public_url, self.payload(), format="json").status_code,
            410,
        )
        self.assertFalse(Registration.objects.filter(invitation=self.invitation).exists())

    def test_valid_submission_cannot_be_resubmitted_or_read_back_publicly(self):
        response = self.client.post(
            self.public_url, self.payload(), format="json"
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(
            self.client.post(self.public_url, self.payload(), format="json").status_code,
            410,
        )

        public_response = self.client.get(self.public_url)
        self.assertEqual(public_response.status_code, 410)
        self.assertEqual(Registration.objects.filter(invitation=self.invitation).count(), 1)
        self.assertNotIn("Mariana", str(response.data))

    def test_invalid_submission_does_not_consume_invitation(self):
        invalid = self.client.post(
            self.public_url,
            {"name": "Mariana", "email": "invalid", "whatsapp": "123"},
            format="json",
        )
        self.assertEqual(invalid.status_code, 400)
        valid = self.client.post(self.public_url, self.payload(), format="json")
        self.assertEqual(valid.status_code, 201)

    def test_registration_access_is_isolated_by_owner(self):
        self.client.post(self.public_url, self.payload(), format="json")
        registration = Registration.objects.get(invitation=self.invitation)
        other = get_user_model().objects.create_user(
            username="other", password="Safe-test-password-2026"
        )
        self.client.force_authenticate(user=other)

        self.assertEqual(self.client.get("/api/registrations/").data, [])
        self.assertEqual(
            self.client.get(f"/api/registrations/{registration.pk}/").status_code,
            404,
        )
        self.assertEqual(
            self.client.patch(
                f"/api/registrations/{registration.pk}/",
                {"status": "done"},
                format="json",
            ).status_code,
            404,
        )

    def test_authenticated_mutations_require_csrf(self):
        self.client = APIClient(enforce_csrf_checks=True)
        self.client.force_login(self.owner)
        payload = {
            "plan": "Personal presencial",
            "monthly_fee": "350.00",
            "due_day": 10,
        }
        self.assertEqual(
            self.client.post("/api/invitations/", payload, format="json").status_code,
            403,
        )

        self.client.get("/api/csrf/")
        csrf_token = self.client.cookies["csrftoken"].value
        response = self.client.post(
            "/api/invitations/",
            payload,
            format="json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )
        self.assertEqual(response.status_code, 201)


class ConcurrentSubmissionTests(TransactionTestCase):
    reset_sequences = True

    def test_only_one_simultaneous_submission_is_accepted(self):
        owner = get_user_model().objects.create_user(
            username="concurrent", password="Safe-test-password-2026"
        )
        token = "b" * 43
        invitation = Invitation.objects.create(
            owner=owner,
            plan="Plano",
            monthly_fee="200.00",
            due_day=5,
            token_digest=hashlib.sha256(token.encode()).hexdigest(),
            expires_at=timezone.now() + timedelta(days=1),
        )
        barrier = Barrier(2)
        url = f"/api/public/invitations/{token}/"
        payload = {
            "name": "Aluno",
            "email": "aluno@example.com",
            "whatsapp": "67900000000",
        }

        def submit():
            close_old_connections()
            client = APIClient()
            barrier.wait(timeout=10)
            result = client.post(url, payload, format="json").status_code
            close_old_connections()
            return result

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: submit(), range(2)))

        self.assertCountEqual(results, [201, 410])
        self.assertEqual(Registration.objects.filter(invitation=invitation).count(), 1)
