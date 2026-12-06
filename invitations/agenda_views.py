from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.serializers import DateField
from rest_framework.views import APIView

from invitations.agenda_serializers import (
    AttendanceUpdateSerializer,
    LessonCreateSerializer,
    LessonSerializer,
)
from invitations.models import (
    MakeupAppointment,
    MakeupCase,
    Registration,
    ScheduledLesson,
)
from invitations.serializers import RegistrationSerializer


def owner_lessons(user):
    return ScheduledLesson.objects.filter(
        registration__invitation__owner=user,
    ).select_related("registration")


class LessonStudentListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        students = Registration.objects.filter(
            invitation__owner=request.user,
            status__in=[Registration.Status.REVIEWED, Registration.Status.DONE],
        ).select_related("invitation")
        return Response(RegistrationSerializer(students, many=True).data)


class LessonListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        day_value = request.query_params.get("day", timezone.localdate().isoformat())
        day = DateField(input_formats=["%Y-%m-%d"]).run_validation(day_value)
        lessons = owner_lessons(request.user).filter(lesson_date=day).exclude(
            makeup_appointment__status=MakeupAppointment.Status.CANCELLED,
        )
        return Response(LessonSerializer(lessons, many=True).data)

    def post(self, request):
        serializer = LessonCreateSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        lesson = ScheduledLesson.objects.create(**serializer.validated_data)
        return Response(LessonSerializer(lesson).data, status=status.HTTP_201_CREATED)


class LessonAttendanceUpdateView(APIView):
    permission_classes = [IsAuthenticated]

    @transaction.atomic
    def patch(self, request, pk):
        lesson = get_object_or_404(owner_lessons(request.user), pk=pk)
        serializer = AttendanceUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        new_status = serializer.validated_data["attendance_status"]
        appointment_snapshot = MakeupAppointment.objects.filter(
            lesson=lesson,
        ).select_related("makeup_case").first()

        if appointment_snapshot:
            original = get_object_or_404(
                owner_lessons(request.user).select_for_update(),
                pk=appointment_snapshot.makeup_case.original_lesson_id,
            )
            case = MakeupCase.objects.select_for_update().get(
                pk=appointment_snapshot.makeup_case_id,
            )
            lesson = get_object_or_404(owner_lessons(request.user).select_for_update(), pk=pk)
            appointment = MakeupAppointment.objects.select_for_update().get(
                pk=appointment_snapshot.pk,
            )
        else:
            lesson = get_object_or_404(owner_lessons(request.user).select_for_update(), pk=pk)
            case = MakeupCase.objects.select_for_update().filter(original_lesson=lesson).first()
            appointment = None

        if appointment and appointment.status == MakeupAppointment.Status.CANCELLED:
            return Response(
                {"detail": "Uma reposição cancelada não pode receber presença."},
                status=status.HTTP_409_CONFLICT,
            )

        lesson.attendance_status = new_status
        lesson.save(update_fields=["attendance_status", "updated_at"])

        if appointment:
            if new_status == ScheduledLesson.AttendanceStatus.PRESENT:
                other_active = MakeupAppointment.objects.select_for_update().filter(
                    makeup_case=case,
                    status=MakeupAppointment.Status.SCHEDULED,
                ).exclude(pk=appointment.pk)
                for active in other_active:
                    active.status = MakeupAppointment.Status.CANCELLED
                    active.save(update_fields=["status", "updated_at"])
                appointment.status = MakeupAppointment.Status.COMPLETED
                case.status = MakeupCase.Status.COMPLETED
            else:
                appointment.status = MakeupAppointment.Status.MISSED
                case.status = MakeupCase.Status.PENDING
            appointment.save(update_fields=["status", "updated_at"])
            case.save(update_fields=["status", "updated_at"])
        else:
            if new_status == ScheduledLesson.AttendanceStatus.ABSENT:
                if case is None:
                    MakeupCase.objects.create(original_lesson=lesson)
            elif case is not None:
                active_appointment = MakeupAppointment.objects.select_for_update().filter(
                    makeup_case=case,
                    status=MakeupAppointment.Status.SCHEDULED,
                ).first()
                if active_appointment is not None:
                    active_appointment.status = MakeupAppointment.Status.CANCELLED
                    active_appointment.save(update_fields=["status", "updated_at"])
                    case.status = MakeupCase.Status.PENDING
                    case.save(update_fields=["status", "updated_at"])

        return Response(LessonSerializer(lesson).data)
