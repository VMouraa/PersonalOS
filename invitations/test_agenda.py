import hashlib
from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from invitations.models import Invitation, Registration, ScheduledLesson


class AgendaApiTests(TestCase):
    def setUp(self):
        user_model = get_user_model()
        self.owner = user_model.objects.create_user(username="agenda-owner")
        self.other_owner = user_model.objects.create_user(username="agenda-other")
        self.student = self.make_student(self.owner, "reviewed", Registration.Status.REVIEWED)
        self.done_student = self.make_student(self.owner, "done", Registration.Status.DONE)
        self.pending_student = self.make_student(self.owner, "pending", Registration.Status.REVIEW)
        self.foreign_student = self.make_student(self.other_owner, "foreign", Registration.Status.REVIEWED)
        self.client = APIClient()
        self.client.force_authenticate(self.owner)

    def make_student(self, owner, key, status):
        invitation = Invitation.objects.create(
            owner=owner,
            plan="Treino individual",
            monthly_fee=Decimal("350.00"),
            due_day=15,
            token_digest=hashlib.sha256(key.encode()).hexdigest(),
            expires_at=timezone.now() + timedelta(days=1),
        )
        return Registration.objects.create(
            invitation=invitation,
            name=f"Aluno {key}",
            email=f"{key}@example.test",
            whatsapp="67999990000",
            status=status,
        )

    def create_lesson(self, student=None, lesson_date="2026-12-10", start_time="09:30", **extra):
        return self.client.post("/api/lessons/", {
            "registration": (student or self.student).pk,
            "lesson_date": lesson_date,
            "start_time": start_time,
            **extra,
        }, format="json")

    def test_lesson_is_created_for_a_reviewed_student_with_an_initial_scheduled_status(self):
        response = self.create_lesson()
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["student_id"], self.student.pk)
        self.assertEqual(response.data["student_name"], self.student.name)
        self.assertEqual(response.data["lesson_date"], "2026-12-10")
        self.assertEqual(response.data["start_time"], "09:30")
        self.assertEqual(response.data["attendance_status"], ScheduledLesson.AttendanceStatus.SCHEDULED)

    def test_agenda_is_filtered_by_day_and_ordered_by_time(self):
        later = self.create_lesson(start_time="16:45")
        earlier = self.create_lesson(student=self.done_student, start_time="08:15")
        self.create_lesson(lesson_date="2026-12-11", start_time="07:00")
        response = self.client.get("/api/lessons/?day=2026-12-10")
        self.assertEqual(response.status_code, 200)
        self.assertEqual([row["id"] for row in response.data], [earlier.data["id"], later.data["id"]])
        self.assertEqual(self.client.get("/api/lessons/?day=not-a-date").status_code, 400)

    def test_student_choices_only_include_reviewed_students_owned_by_the_user(self):
        response = self.client.get("/api/lessons/students/")
        self.assertEqual(response.status_code, 200)
        self.assertCountEqual(
            [row["id"] for row in response.data],
            [self.student.pk, self.done_student.pk],
        )

    def test_create_rejects_pending_or_foreign_registrations(self):
        self.assertEqual(self.create_lesson(self.pending_student).status_code, 400)
        self.assertEqual(self.create_lesson(self.foreign_student).status_code, 400)
        self.assertEqual(ScheduledLesson.objects.count(), 0)

    def test_attendance_can_be_marked_and_corrected(self):
        lesson = self.create_lesson()
        url = f"/api/lessons/{lesson.data['id']}/attendance/"
        present = self.client.patch(url, {"attendance_status": "present"}, format="json")
        self.assertEqual(present.status_code, 200)
        self.assertEqual(present.data["attendance_status"], "present")
        corrected = self.client.patch(url, {"attendance_status": "absent"}, format="json")
        self.assertEqual(corrected.status_code, 200)
        self.assertEqual(corrected.data["attendance_status"], "absent")
        self.assertEqual(corrected.data["lesson_date"], "2026-12-10")
        self.assertEqual(corrected.data["start_time"], "09:30")

    def test_attendance_rejects_scheduled_as_a_mark_and_foreign_updates(self):
        lesson = self.create_lesson()
        url = f"/api/lessons/{lesson.data['id']}/attendance/"
        self.assertEqual(self.client.patch(url, {"attendance_status": "scheduled"}, format="json").status_code, 400)
        self.client.force_authenticate(self.other_owner)
        self.assertEqual(self.client.patch(url, {"attendance_status": "present"}, format="json").status_code, 404)

    def test_read_and_write_require_authentication_and_are_owner_scoped(self):
        lesson = self.create_lesson()
        anonymous = APIClient()
        self.assertEqual(anonymous.get("/api/lessons/?day=2026-12-10").status_code, 403)
        self.assertEqual(anonymous.get("/api/lessons/students/").status_code, 403)
        self.assertEqual(anonymous.post("/api/lessons/", {}, format="json").status_code, 403)
        self.assertEqual(anonymous.patch(
            f"/api/lessons/{lesson.data['id']}/attendance/",
            {"attendance_status": "present"}, format="json",
        ).status_code, 403)
        self.client.force_authenticate(self.other_owner)
        self.assertEqual(self.client.get("/api/lessons/?day=2026-12-10").data, [])
        self.assertEqual(self.client.patch(
            f"/api/lessons/{lesson.data['id']}/attendance/",
            {"attendance_status": "present"}, format="json",
        ).status_code, 404)
