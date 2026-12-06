import hashlib
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from decimal import Decimal
from threading import Barrier
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.db import IntegrityError, OperationalError, close_old_connections, transaction
from django.db.models.query import QuerySet
from django.test import TestCase, TransactionTestCase
from django.utils import timezone
from rest_framework.test import APIClient

from invitations.models import Invitation, MonthlyFee, Registration
from invitations.billing_serializers import MonthlyFeeCreateSerializer


def make_student(owner, key, status=Registration.Status.REVIEWED):
    invitation = Invitation.objects.create(
        owner=owner,
        plan="Personal presencial",
        monthly_fee=Decimal("1234.56"),
        due_day=28,
        token_digest=hashlib.sha256(key.encode()).hexdigest(),
        expires_at=timezone.now() + timedelta(days=1),
    )
    return Registration.objects.create(
        invitation=invitation, name="João da Conceição", email="joao@example.com",
        whatsapp="67900000000", status=status,
    )


class MonthlyFeeTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = get_user_model().objects.create_user(username="personal-billing")
        cls.other = get_user_model().objects.create_user(username="other-billing")
        cls.student = make_student(cls.owner, "reviewed")
        cls.done = make_student(cls.owner, "done", Registration.Status.DONE)
        cls.pending = make_student(cls.owner, "pending", Registration.Status.REVIEW)
        cls.foreign = make_student(cls.other, "foreign")

    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(self.owner)

    def create_fee(self, student=None, month="2026-02", **extra):
        return self.client.post("/api/monthly-fees/", {
            "registration": (student or self.student).pk,
            "reference_month": month, **extra,
        }, format="json")

    def test_creation_copies_decimal_amount_and_due_date_without_changing_registration(self):
        response = self.create_fee()
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["amount"], "1234.56")
        self.assertEqual(response.data["reference_month"], "2026-02")
        self.assertEqual(response.data["due_date"], "2026-02-28")
        self.assertEqual(response.data["registration_id"], self.student.pk)
        self.assertEqual(response.data["student_name"], "João da Conceição")
        fee = MonthlyFee.objects.get(pk=response.data["id"])
        self.assertIsInstance(fee.amount, Decimal)
        self.student.refresh_from_db()
        self.assertEqual(self.student.status, Registration.Status.REVIEWED)
        self.assertEqual(Registration.objects.count(), 4)

    def test_done_students_are_allowed_but_pending_students_are_not(self):
        self.assertEqual(self.create_fee(self.done).status_code, 201)
        self.assertEqual(self.create_fee(self.pending).status_code, 400)
        self.assertEqual(MonthlyFee.objects.count(), 1)

    def test_creation_rechecks_review_inside_the_write_transaction(self):
        original = MonthlyFeeCreateSerializer.is_valid

        def reopen_review(serializer, *args, **kwargs):
            result = original(serializer, *args, **kwargs)
            Registration.objects.filter(pk=self.student.pk).update(status=Registration.Status.REVIEW)
            return result

        with patch.object(MonthlyFeeCreateSerializer, "is_valid", reopen_review):
            self.assertEqual(self.create_fee().status_code, 400)
        self.assertEqual(MonthlyFee.objects.count(), 0)

    def test_creation_reads_the_current_invitation_inside_the_write_transaction(self):
        original = MonthlyFeeCreateSerializer.is_valid

        def change_invitation(serializer, *args, **kwargs):
            result = original(serializer, *args, **kwargs)
            Invitation.objects.filter(pk=self.student.invitation_id).update(monthly_fee=Decimal("700.15"), due_day=7)
            return result

        with patch.object(MonthlyFeeCreateSerializer, "is_valid", change_invitation):
            response = self.create_fee()
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["amount"], "700.15")
        self.assertEqual(response.data["due_date"], "2026-02-07")

    def test_snapshot_survives_changes_to_the_invitation(self):
        first = self.create_fee()
        self.assertEqual(first.status_code, 201)
        Invitation.objects.filter(pk=self.student.invitation_id).update(
            monthly_fee=Decimal("2345.67"), due_day=5,
        )
        second = self.create_fee(month="2026-03")
        self.assertEqual(second.status_code, 201)
        old = MonthlyFee.objects.get(pk=first.data["id"])
        self.assertEqual(old.amount, Decimal("1234.56"))
        self.assertEqual(old.due_date, date(2026, 2, 28))
        self.assertEqual(second.data["amount"], "2345.67")
        self.assertEqual(second.data["due_date"], "2026-03-05")

    def test_duplicate_month_is_rejected_by_api_and_database(self):
        first = self.create_fee()
        self.assertEqual(first.status_code, 201)
        self.assertEqual(self.create_fee().status_code, 409)
        with self.assertRaises(IntegrityError), transaction.atomic():
            MonthlyFee.objects.create(
                registration=self.student, reference_month=date(2026, 2, 1),
                amount=Decimal("1234.56"), due_date=date(2026, 2, 28),
            )
        self.assertEqual(MonthlyFee.objects.count(), 1)

    def test_database_rejects_noncanonical_month_and_nonpositive_amount(self):
        for month, amount in [(date(2026, 2, 2), "1.00"), (date(2026, 2, 1), "0.00")]:
            with self.assertRaises(IntegrityError), transaction.atomic():
                MonthlyFee.objects.create(
                    registration=self.student, reference_month=month,
                    amount=Decimal(amount), due_date=date(2026, 2, 28),
                )

    def test_list_is_filtered_by_reference_month_and_validates_input(self):
        february = self.create_fee()
        self.create_fee(month="2026-03")
        response = self.client.get("/api/monthly-fees/?month=2026-02")
        self.assertEqual(response.status_code, 200)
        self.assertEqual([fee["id"] for fee in response.data], [february.data["id"]])
        for invalid in ["2026-13", "2026-2", "2026-02-02", "", "0000-01"]:
            self.assertEqual(self.client.get("/api/monthly-fees/", {"month": invalid}).status_code, 400)
            self.assertEqual(self.create_fee(month=invalid).status_code, 400)
        with patch("invitations.billing_views.timezone.localdate", return_value=date(2026, 2, 10)):
            self.assertEqual(len(self.client.get("/api/monthly-fees/").data), 1)

    def test_due_today_is_open_and_overdue_begins_on_the_next_local_day(self):
        self.create_fee()
        for today, expected in [(date(2026, 2, 27), "open"), (date(2026, 2, 28), "open"), (date(2026, 3, 1), "overdue")]:
            with patch("invitations.models.timezone.localdate", return_value=today):
                response = self.client.get("/api/monthly-fees/?month=2026-02")
                self.assertEqual(response.data[0]["status"], expected)

    def test_payment_is_idempotent_and_preserves_amount_and_due_date(self):
        response = self.create_fee()
        url = f'/api/monthly-fees/{response.data["id"]}/pay/'
        paid = self.client.post(url, {}, format="json")
        self.assertEqual(paid.status_code, 200)
        self.assertEqual(paid.data["status"], "paid")
        self.assertIsNotNone(paid.data["paid_at"])
        again = self.client.post(url, {}, format="json")
        self.assertEqual(again.data["paid_at"], paid.data["paid_at"])
        self.assertEqual(again.data["amount"], "1234.56")
        self.assertEqual(again.data["due_date"], "2026-02-28")
        with patch("invitations.models.timezone.localdate", return_value=date(2027, 1, 1)):
            self.assertEqual(self.client.get("/api/monthly-fees/?month=2026-02").data[0]["status"], "paid")

    def test_owner_fields_amount_due_date_and_payment_cannot_be_injected(self):
        response = self.create_fee(amount="0.01", due_date="2099-01-01", paid_at="2026-01-01T00:00:00Z", owner=self.other.pk, status="paid")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["amount"], "1234.56")
        self.assertEqual(response.data["due_date"], "2026-02-28")
        self.assertIsNone(response.data["paid_at"])

    def test_payment_retries_a_transient_sqlite_lock(self):
        fee = self.create_fee()
        original = QuerySet.update
        attempts = []

        def locked_once(queryset, **kwargs):
            if queryset.model is MonthlyFee and "paid_at" in kwargs:
                attempts.append(1)
                if len(attempts) == 1:
                    raise OperationalError("database table is locked")
            return original(queryset, **kwargs)

        with patch.object(QuerySet, "update", locked_once):
            response = self.client.post(f'/api/monthly-fees/{fee.data["id"]}/pay/', {}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["status"], "paid")
        self.assertEqual(len(attempts), 2)

    def test_accounts_cannot_read_create_or_pay_each_others_fees(self):
        own = self.create_fee()
        self.assertEqual(self.create_fee(self.foreign).status_code, 400)
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get("/api/monthly-fees/?month=2026-02").data, [])
        self.assertEqual(self.client.post(f'/api/monthly-fees/{own.data["id"]}/pay/', {}, format="json").status_code, 404)
        self.assertEqual(self.create_fee(self.student).status_code, 400)
        self.assertEqual(self.create_fee(self.foreign).status_code, 201)
        self.assertIsNone(MonthlyFee.objects.get(pk=own.data["id"]).paid_at)

    def test_authentication_and_csrf_are_required(self):
        own = self.create_fee()
        anonymous = APIClient()
        self.assertEqual(anonymous.get("/api/monthly-fees/?month=2026-02").status_code, 403)
        self.assertEqual(anonymous.post("/api/monthly-fees/", {}, format="json").status_code, 403)
        url = f'/api/monthly-fees/{own.data["id"]}/pay/'
        self.assertEqual(anonymous.post(url, {}, format="json").status_code, 403)
        session_client = APIClient(enforce_csrf_checks=True)
        session_client.force_login(self.owner)
        self.assertEqual(session_client.post(url, {}, format="json").status_code, 403)
        self.assertEqual(session_client.post("/api/monthly-fees/", {}, format="json").status_code, 403)
        session_client.get("/api/csrf/")
        csrf = session_client.cookies["csrftoken"].value
        self.assertEqual(session_client.post(url, {}, format="json", HTTP_X_CSRFTOKEN=csrf).status_code, 200)

    def test_existing_fee_survives_reopening_the_student_review(self):
        fee = self.create_fee()
        Registration.objects.filter(pk=self.student.pk).update(status=Registration.Status.REVIEW)
        self.assertEqual(len(self.client.get("/api/monthly-fees/?month=2026-02").data), 1)
        self.assertEqual(self.client.post(f'/api/monthly-fees/{fee.data["id"]}/pay/', {}, format="json").status_code, 200)
        self.assertEqual(self.create_fee(month="2026-03").status_code, 400)


class ConcurrentMonthlyFeeTests(TransactionTestCase):
    def test_simultaneous_payments_return_the_same_settlement(self):
        owner = get_user_model().objects.create_user(username="concurrent-payments")
        student = make_student(owner, "concurrent-payments")
        fee = MonthlyFee.objects.create(
            registration=student, reference_month=date(2026, 2, 1),
            amount=Decimal("1234.56"), due_date=date(2026, 2, 28),
        )
        barrier = Barrier(2)

        def pay():
            close_old_connections()
            try:
                client = APIClient()
                client.force_authenticate(owner)
                barrier.wait(timeout=10)
                result = client.post(f"/api/monthly-fees/{fee.pk}/pay/", {}, format="json")
                return result.status_code, result.data["paid_at"]
            finally:
                close_old_connections()

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: pay(), range(2)))
        self.assertEqual([result[0] for result in results], [200, 200])
        self.assertEqual(results[0][1], results[1][1])

    def test_only_one_simultaneous_creation_is_accepted(self):
        owner = get_user_model().objects.create_user(username="concurrent-billing")
        student = make_student(owner, "concurrent-billing")
        barrier = Barrier(2)

        def create():
            close_old_connections()
            try:
                client = APIClient()
                client.force_authenticate(owner)
                barrier.wait(timeout=10)
                return client.post("/api/monthly-fees/", {
                    "registration": student.pk, "reference_month": "2026-02",
                }, format="json").status_code
            finally:
                close_old_connections()

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: create(), range(2)))
        self.assertCountEqual(results, [201, 409])
        self.assertEqual(MonthlyFee.objects.count(), 1)
