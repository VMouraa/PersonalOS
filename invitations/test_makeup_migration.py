import hashlib
from datetime import timedelta
from decimal import Decimal

from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TransactionTestCase
from django.utils import timezone

from invitations.models import MakeupAppointment, MakeupCase, ScheduledLesson


class LegacyMakeupMigrationTests(TransactionTestCase):
    migrate_from = ("invitations", "0006_scheduledlesson_replacement_for_makeupcase_and_more")
    migrate_to = ("invitations", "0007_alter_scheduledlesson_attendance_status")

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        executor = MigrationExecutor(connection)
        executor.migrate([cls.migrate_from])
        old_apps = executor.loader.project_state([cls.migrate_from]).apps

        User = old_apps.get_model("auth", "User")
        Invitation = old_apps.get_model("invitations", "Invitation")
        Registration = old_apps.get_model("invitations", "Registration")
        Lesson = old_apps.get_model("invitations", "ScheduledLesson")
        Case = old_apps.get_model("invitations", "MakeupCase")
        Appointment = old_apps.get_model("invitations", "MakeupAppointment")

        owner = User.objects.create(username="migration-legacy-owner")
        invitation = Invitation.objects.create(
            owner=owner,
            plan="Plano fictício",
            monthly_fee=Decimal("100.00"),
            due_day=10,
            token_digest=hashlib.sha256(b"migration-legacy").hexdigest(),
            expires_at=timezone.now() + timedelta(days=1),
        )
        registration = Registration.objects.create(
            invitation=invitation,
            name="Aluno Fictício",
            email="legacy@example.test",
            whatsapp="67999990000",
            status="reviewed",
        )
        original = Lesson.objects.create(
            registration=registration,
            lesson_date="2026-12-10",
            start_time="09:30",
            attendance_status="absent",
        )
        case = Case.objects.create(original_lesson=original)
        replacement = Lesson.objects.create(
            registration=registration,
            replacement_for=original,
            lesson_date="2026-12-11",
            start_time="10:00",
            attendance_status="scheduled",
        )
        appointment = Appointment.objects.create(makeup_case=case, lesson=replacement)
        cls.original_id = original.pk
        cls.case_id = case.pk
        cls.appointment_id = appointment.pk

        executor = MigrationExecutor(connection)
        executor.migrate([cls.migrate_to])

    @classmethod
    def tearDownClass(cls):
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())
        super().tearDownClass()

    def test_unclassified_absence_and_existing_replacement_history_are_preserved(self):
        original = ScheduledLesson.objects.get(pk=self.original_id)
        self.assertEqual(
            original.attendance_status,
            ScheduledLesson.AttendanceStatus.LEGACY_ABSENCE,
        )
        self.assertTrue(MakeupCase.objects.filter(pk=self.case_id, original_lesson=original).exists())
        self.assertEqual(
            MakeupAppointment.objects.get(pk=self.appointment_id).status,
            MakeupAppointment.Status.SCHEDULED,
        )
