from django.db import IntegrityError, transaction
from django.db.models import Q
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
        lesson = get_object_or_404(
            owner_lessons(request.user).select_for_update(), pk=pk,
        )
        serializer = AttendanceUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        new_status = serializer.validated_data["attendance_status"]
        appointment_snapshot = MakeupAppointment.objects.filter(lesson=lesson).first()
        appointment = None
        case = None
        if appointment_snapshot:
            case = MakeupCase.objects.select_for_update().get(
                pk=appointment_snapshot.makeup_case_id,
            )
            appointment = MakeupAppointment.objects.select_for_update().get(
                pk=appointment_snapshot.pk,
            )
        else:
            case = MakeupCase.objects.select_for_update().filter(
                original_lesson=lesson,
            ).first()

        if appointment and appointment.status == MakeupAppointment.Status.CANCELLED:
            return Response(
                {"detail": "Uma reposição cancelada não pode receber presença."},
                status=status.HTTP_409_CONFLICT,
            )

        attendance_notice = None
        if appointment:
            lesson.attendance_status = new_status
            lesson.save(update_fields=["attendance_status", "updated_at"])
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
            elif new_status == ScheduledLesson.AttendanceStatus.CANCELLED_BY_OWNER:
                appointment.status = MakeupAppointment.Status.CANCELLED
                has_other_active = MakeupAppointment.objects.select_for_update().filter(
                    makeup_case=case,
                    status=MakeupAppointment.Status.SCHEDULED,
                ).exclude(pk=appointment.pk).exists()
                case.status = (
                    MakeupCase.Status.SCHEDULED if has_other_active
                    else MakeupCase.Status.PENDING
                )
            else:
                appointment.status = MakeupAppointment.Status.MISSED
                has_other_active = MakeupAppointment.objects.select_for_update().filter(
                    makeup_case=case,
                    status=MakeupAppointment.Status.SCHEDULED,
                ).exclude(pk=appointment.pk).exists()
                case.status = (
                    MakeupCase.Status.SCHEDULED if has_other_active
                    else MakeupCase.Status.PENDING
                )
            appointment.save(update_fields=["status", "updated_at"])
            case.save(update_fields=["status", "updated_at"])
        else:
            becomes_ineligible = new_status in {
                ScheduledLesson.AttendanceStatus.PRESENT,
                ScheduledLesson.AttendanceStatus.ABSENT,
            }
            active_appointment = None
            completed_appointment = None
            if case is not None:
                appointments = MakeupAppointment.objects.select_for_update().filter(
                    makeup_case=case,
                )
                active_appointment = appointments.filter(
                    status=MakeupAppointment.Status.SCHEDULED,
                ).select_related("lesson").first()
                completed_appointment = appointments.filter(
                    status=MakeupAppointment.Status.COMPLETED,
                ).select_related("lesson").order_by("-created_at", "-id").first()

            if becomes_ineligible and active_appointment is not None:
                if not serializer.validated_data["confirm_cancel_replacement"]:
                    replacement = active_appointment.lesson
                    return Response(
                        {
                            "code": "active_replacement_confirmation_required",
                            "detail": (
                                f"Esta aula tem uma reposição agendada para "
                                f"{replacement.lesson_date:%d/%m/%Y} às "
                                f"{replacement.start_time:%H:%M}. Confirmar a correção "
                                "cancelará essa reposição e manterá o histórico."
                            ),
                            "affected_appointment": {
                                "id": active_appointment.pk,
                                "lesson_date": replacement.lesson_date.isoformat(),
                                "start_time": replacement.start_time.strftime("%H:%M"),
                            },
                        },
                        status=status.HTTP_409_CONFLICT,
                    )

                active_appointment.status = MakeupAppointment.Status.CANCELLED
                active_appointment.save(update_fields=["status", "updated_at"])
                replacement = active_appointment.lesson
                attendance_notice = (
                    f"A reposição de {replacement.lesson_date:%d/%m/%Y} às "
                    f"{replacement.start_time:%H:%M} foi cancelada. O histórico foi preservado."
                )

            lesson.attendance_status = new_status
            lesson.save(update_fields=["attendance_status", "updated_at"])

            if new_status == ScheduledLesson.AttendanceStatus.CANCELLED_BY_OWNER and case is None:
                MakeupCase.objects.create(original_lesson=lesson)

            if becomes_ineligible and case is not None and completed_appointment is None:
                if case.appointments.exists():
                    case.status = MakeupCase.Status.CANCELLED
                    case.save(update_fields=["status", "updated_at"])
                else:
                    case.delete()

            if becomes_ineligible and completed_appointment is not None:
                replacement = completed_appointment.lesson
                attendance_notice = (
                    f"A reposição de {replacement.lesson_date:%d/%m/%Y} às "
                    f"{replacement.start_time:%H:%M} já foi concluída; o registro e "
                    "o histórico foram preservados."
                )

        return Response(LessonSerializer(
            lesson,
            context={"attendance_notice": attendance_notice},
        ).data)
