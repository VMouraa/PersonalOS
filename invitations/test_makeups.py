import hashlib
from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from invitations.models import (
    Invitation,
    MakeupAppointment,
    MakeupCase,
    Registration,
    ScheduledLesson,
)


class MakeupApiTests(TestCase):
    def setUp(self):
        user_model = get_user_model()
        self.owner = user_model.objects.create_user(username="makeup-owner")
        self.other_owner = user_model.objects.create_user(username="makeup-other")
        self.student = self.make_student(self.owner, "owner")
        self.other_student = self.make_student(self.other_owner, "other")
        self.client = APIClient()
        self.client.force_authenticate(self.owner)

    def make_student(self, owner, key):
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
            status=Registration.Status.REVIEWED,
        )

    def create_absence(self, student=None, lesson_date="2026-12-10", start_time="09:30"):
        lesson = ScheduledLesson.objects.create(
            registration=student or self.student,
            lesson_date=lesson_date,
            start_time=start_time,
            attendance_status=ScheduledLesson.AttendanceStatus.LEGACY_ABSENCE,
        )
        MakeupCase.objects.create(original_lesson=lesson)
        return lesson

    def schedule(self, original, lesson_date="2026-12-11", start_time="10:00"):
        return self.client.post(
            f"/api/lessons/{original.pk}/makeup/",
            {"lesson_date": lesson_date, "start_time": start_time},
            format="json",
        )

    def case(self, original):
        return self.client.get("/api/makeups/").data[0]

    def test_makeup_is_scheduled_for_same_student_after_original_and_duplicate_is_blocked(self):
        original = self.create_absence()
        response = self.schedule(original)
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["status"], MakeupCase.Status.SCHEDULED)
        replacement = response.data["replacement"]["lesson"]
        self.assertEqual(replacement["student_id"], self.student.pk)
        self.assertEqual(replacement["lesson_date"], "2026-12-11")
        self.assertEqual(replacement["start_time"], "10:00")
        self.assertEqual(
            ScheduledLesson.objects.get(pk=replacement["id"]).replacement_for_id,
            original.pk,
        )
        duplicate = self.schedule(original, "2026-12-12", "10:00")
        self.assertEqual(duplicate.status_code, 409)
        self.assertEqual(MakeupAppointment.objects.filter(
            makeup_case__original_lesson=original,
            status=MakeupAppointment.Status.SCHEDULED,
        ).count(), 1)

    def test_database_constraint_allows_only_one_active_appointment(self):
        original = self.create_absence()
        self.schedule(original)
        case = MakeupCase.objects.get(original_lesson=original)
        extra_lesson = ScheduledLesson.objects.create(
            registration=self.student,
            replacement_for=original,
            lesson_date="2026-12-12",
            start_time="11:00",
        )
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                MakeupAppointment.objects.create(makeup_case=case, lesson=extra_lesson)

    def test_replacement_must_be_later_than_the_original(self):
        original = self.create_absence()
        self.assertEqual(self.schedule(original, "2026-12-10", "09:30").status_code, 400)
        self.assertEqual(self.schedule(original, "2026-12-10", "09:29").status_code, 400)
        self.assertEqual(self.schedule(original, "2026-12-09", "10:00").status_code, 400)
        self.assertFalse(original.replacement_lessons.exists())

    def test_only_an_owned_absence_can_be_scheduled(self):
        lesson = ScheduledLesson.objects.create(
            registration=self.student,
            lesson_date="2026-12-10",
            start_time="09:30",
        )
        self.assertEqual(self.schedule(lesson).status_code, 409)

        anonymous = APIClient()
        self.assertEqual(anonymous.post(
            f"/api/lessons/{lesson.pk}/makeup/",
            {"lesson_date": "2026-12-11", "start_time": "10:00"},
            format="json",
        ).status_code, 403)

    def test_reschedule_keeps_old_lesson_and_cancel_returns_case_to_pending(self):
        original = self.create_absence()
        scheduled = self.schedule(original)
        first = scheduled.data["replacement"]
        rescheduled = self.client.patch(
            f"/api/makeups/{first['id']}/reschedule/",
            {"lesson_date": "2026-12-12", "start_time": "11:00"},
            format="json",
        )
        self.assertEqual(rescheduled.status_code, 200)
        self.assertEqual(rescheduled.data["status"], MakeupCase.Status.SCHEDULED)
        history = rescheduled.data["appointments"]
        self.assertEqual([item["status"] for item in history], [
            MakeupAppointment.Status.CANCELLED,
            MakeupAppointment.Status.SCHEDULED,
        ])
        self.assertEqual(ScheduledLesson.objects.filter(replacement_for=original).count(), 2)

        current = rescheduled.data["replacement"]
        cancelled = self.client.post(f"/api/makeups/{current['id']}/cancel/")
        self.assertEqual(cancelled.status_code, 200)
        self.assertEqual(cancelled.data["status"], MakeupCase.Status.PENDING)
        self.assertIsNone(cancelled.data["replacement"])
        self.assertEqual(cancelled.data["appointments"][-1]["status"], MakeupAppointment.Status.CANCELLED)

        again = self.schedule(original, "2026-12-13", "12:00")
        self.assertEqual(again.status_code, 201)

    def test_presence_completes_absence_and_corrected_new_absence_reopens_it(self):
        original = self.create_absence()
        scheduled = self.schedule(original)
        replacement_id = scheduled.data["replacement"]["lesson"]["id"]
        url = f"/api/lessons/{replacement_id}/attendance/"
        present = self.client.patch(url, {"attendance_status": "present"}, format="json")
        self.assertEqual(present.status_code, 200)
        self.assertEqual(self.case(original)["status"], MakeupCase.Status.COMPLETED)

        corrected = self.client.patch(url, {"attendance_status": "absent"}, format="json")
        self.assertEqual(corrected.status_code, 200)
        reopened = self.case(original)
        self.assertEqual(reopened["status"], MakeupCase.Status.PENDING)
        self.assertEqual(reopened["appointments"][0]["status"], MakeupAppointment.Status.MISSED)

        corrected_again = self.client.patch(url, {"attendance_status": "present"}, format="json")
        self.assertEqual(corrected_again.status_code, 200)
        self.assertEqual(self.case(original)["status"], MakeupCase.Status.COMPLETED)
        self.assertEqual(self.schedule(original, "2026-12-12", "12:00").status_code, 409)

    def test_correcting_original_presence_requires_confirmation_then_cancels_active_makeup(self):
        original = self.create_absence()
        scheduled = self.schedule(original)
        active = scheduled.data["replacement"]
        payload = {"attendance_status": "present"}
        response = self.client.patch(
            f"/api/lessons/{original.pk}/attendance/",
            payload,
            format="json",
        )
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data["code"], "active_replacement_confirmation_required")
        self.assertEqual(response.data["affected_appointment"]["lesson_date"], "2026-12-11")
        self.assertEqual(
            MakeupAppointment.objects.get(pk=active["id"]).status,
            MakeupAppointment.Status.SCHEDULED,
        )
        payload["confirm_cancel_replacement"] = True
        response = self.client.patch(
            f"/api/lessons/{original.pk}/attendance/", payload, format="json",
        )
        self.assertEqual(response.status_code, 200)
        case = self.client.get("/api/makeups/").data[0]
        self.assertEqual(case["status"], MakeupCase.Status.CANCELLED)
        self.assertEqual(case["appointments"][0]["status"], MakeupAppointment.Status.CANCELLED)
        self.assertEqual(
            MakeupAppointment.objects.get(pk=active["id"]).status,
            MakeupAppointment.Status.CANCELLED,
        )
        self.assertEqual(
            self.client.get("/api/lessons/?day=2026-12-11").data,
            [],
        )

        corrected = self.client.patch(
            f"/api/lessons/{original.pk}/attendance/",
            {"attendance_status": "absent"},
            format="json",
        )
        self.assertEqual(corrected.status_code, 200)
        self.assertEqual(corrected.data["attendance_status"], ScheduledLesson.AttendanceStatus.ABSENT)
        revoked = self.client.get("/api/makeups/").data[0]
        self.assertEqual(revoked["status"], MakeupCase.Status.CANCELLED)
        self.assertIn("histórico", revoked["eligibility_notice"])
        self.assertEqual(self.schedule(original, "2026-12-14", "13:00").status_code, 409)

    def test_correcting_an_older_makeup_to_present_cancels_a_newer_active_one(self):
        original = self.create_absence()
        first = self.schedule(original)
        first_lesson_id = first.data["replacement"]["lesson"]["id"]
        self.client.patch(
            f"/api/lessons/{first_lesson_id}/attendance/",
            {"attendance_status": "absent"}, format="json",
        )
        second = self.schedule(original, "2026-12-12", "11:00")
        second_attempt_id = second.data["replacement"]["id"]

        corrected = self.client.patch(
            f"/api/lessons/{first_lesson_id}/attendance/",
            {"attendance_status": "present"}, format="json",
        )
        self.assertEqual(corrected.status_code, 200)
        case = self.case(original)
        self.assertEqual(case["status"], MakeupCase.Status.COMPLETED)
        self.assertEqual(MakeupAppointment.objects.get(pk=second_attempt_id).status,
                         MakeupAppointment.Status.CANCELLED)
        self.assertFalse(MakeupAppointment.objects.filter(
            makeup_case__original_lesson=original,
            status=MakeupAppointment.Status.SCHEDULED,
        ).exists())

    def test_only_the_owner_can_read_schedule_reschedule_cancel_or_mark_replacements(self):
        original = self.create_absence()
        scheduled = self.schedule(original)
        replacement = scheduled.data["replacement"]
        foreign_original = self.create_absence(student=self.other_student)

        anonymous = APIClient()
        self.assertEqual(anonymous.get("/api/makeups/").status_code, 403)
        self.assertEqual(self.client.post(
            f"/api/lessons/{foreign_original.pk}/makeup/",
            {"lesson_date": "2026-12-12", "start_time": "11:00"}, format="json",
        ).status_code, 404)

        self.client.force_authenticate(self.other_owner)
        own_cases = self.client.get("/api/makeups/").data
        self.assertEqual([item["original"]["student_name"] for item in own_cases], ["Aluno other"])
        self.assertNotIn("Aluno owner", [item["original"]["student_name"] for item in own_cases])
        self.assertEqual(self.client.post(
            f"/api/makeups/{replacement['id']}/cancel/",
        ).status_code, 404)
        self.assertEqual(self.client.patch(
            f"/api/makeups/{replacement['id']}/reschedule/",
            {"lesson_date": "2026-12-12", "start_time": "11:00"}, format="json",
        ).status_code, 404)
        self.assertEqual(self.client.patch(
            f"/api/lessons/{replacement['lesson']['id']}/attendance/",
            {"attendance_status": "present"}, format="json",
        ).status_code, 404)

    def test_marking_absence_in_agenda_adds_a_pending_makeup_case(self):
        lesson = ScheduledLesson.objects.create(
            registration=self.student,
            lesson_date="2026-12-10",
            start_time="09:30",
        )
        response = self.client.patch(
            f"/api/lessons/{lesson.pk}/attendance/",
            {"attendance_status": "absent"},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get("/api/makeups/").data, [])

    def test_notice_requires_a_manual_decision_while_owner_cancellation_creates_pending_case(self):
        lessons = [
            ScheduledLesson.objects.create(
                registration=self.student,
                lesson_date="2026-12-10",
                start_time=f"{hour:02d}:00",
            )
            for hour in (8, 9, 10, 11)
        ]
        results = ("present", "notice", "absent", "cancelled_by_owner")
        for lesson, result in zip(lessons, results):
            response = self.client.patch(
                f"/api/lessons/{lesson.pk}/attendance/",
                {"attendance_status": result},
                format="json",
            )
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.data["attendance_status"], result)

        cases = self.client.get("/api/makeups/").data
        self.assertEqual([case["original"]["id"] for case in cases], [lessons[3].pk])
        self.assertEqual(cases[0]["status"], MakeupCase.Status.PENDING)

        decision = self.client.post(
            f"/api/lessons/{lessons[1].pk}/makeup/",
            {"generate": True},
            format="json",
        )
        self.assertEqual(decision.status_code, 201)
        self.assertEqual(decision.data["status"], MakeupCase.Status.PENDING)
        cases = self.client.get("/api/makeups/").data
        self.assertCountEqual(
            [case["original"]["id"] for case in cases],
            [lessons[1].pk, lessons[3].pk],
        )
        repeated_decision = self.client.post(
            f"/api/lessons/{lessons[1].pk}/makeup/",
            {"generate": True}, format="json",
        )
        self.assertEqual(repeated_decision.status_code, 200)
        self.assertEqual(MakeupCase.objects.filter(original_lesson=lessons[1]).count(), 1)

    def test_completed_makeup_is_preserved_and_explained_when_original_eligibility_is_removed(self):
        original = self.create_absence()
        scheduled = self.schedule(original)
        appointment = scheduled.data["replacement"]
        self.client.patch(
            f"/api/lessons/{appointment['lesson']['id']}/attendance/",
            {"attendance_status": "present"},
            format="json",
        )

        corrected = self.client.patch(
            f"/api/lessons/{original.pk}/attendance/",
            {"attendance_status": "absent"},
            format="json",
        )
        self.assertEqual(corrected.status_code, 200)
        self.assertIn("já foi concluída", corrected.data["attendance_notice"])
        case = self.client.get("/api/makeups/").data[0]
        self.assertEqual(case["status"], MakeupCase.Status.COMPLETED)
        self.assertIn("foram preservados", case["eligibility_notice"])
        self.assertEqual(
            MakeupAppointment.objects.get(pk=appointment["id"]).status,
            MakeupAppointment.Status.COMPLETED,
        )

    def test_cancelled_original_creates_makeup_without_becoming_an_absence(self):
        lesson = ScheduledLesson.objects.create(
            registration=self.student,
            lesson_date="2026-12-10",
            start_time="09:30",
        )
        response = self.client.patch(
            f"/api/lessons/{lesson.pk}/attendance/",
            {"attendance_status": "cancelled_by_owner"},
            format="json",
        )
        self.assertEqual(response.data["attendance_status"], "cancelled_by_owner")
        self.assertEqual(response.status_code, 200)
        case = self.client.get("/api/makeups/").data[0]
        self.assertEqual(case["original"]["id"], lesson.pk)
        self.assertEqual(case["status"], MakeupCase.Status.PENDING)
