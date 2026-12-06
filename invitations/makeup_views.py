from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from invitations.agenda_views import owner_lessons
from invitations.makeup_serializers import MakeupCaseSerializer, MakeupScheduleSerializer
from invitations.models import MakeupAppointment, MakeupCase, ScheduledLesson


def owner_makeup_appointments(user):
    return MakeupAppointment.objects.filter(
        makeup_case__original_lesson__registration__invitation__owner=user,
    ).select_related("makeup_case", "makeup_case__original_lesson", "lesson", "lesson__registration")


def makeup_case_queryset(user):
    return MakeupCase.objects.filter(
        original_lesson__registration__invitation__owner=user,
        original_lesson__attendance_status=ScheduledLesson.AttendanceStatus.ABSENT,
    ).select_related(
        "original_lesson", "original_lesson__registration",
    ).prefetch_related(
        "appointments__lesson", "appointments__lesson__registration",
    )


def conflict(message):
    return Response({"detail": message}, status=status.HTTP_409_CONFLICT)


class MakeupCaseListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(MakeupCaseSerializer(
            makeup_case_queryset(request.user), many=True,
        ).data)


class MakeupScheduleView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        original = get_object_or_404(owner_lessons(request.user), pk=pk)
        if original.attendance_status != ScheduledLesson.AttendanceStatus.ABSENT:
            return conflict("A aula original não está elegível para reposição.")

        serializer = MakeupScheduleSerializer(
            data=request.data,
            context={"original_lesson": original},
        )
        serializer.is_valid(raise_exception=True)

        try:
            with transaction.atomic():
                original = get_object_or_404(
                    owner_lessons(request.user).select_for_update(), pk=pk,
                )
                if original.attendance_status != ScheduledLesson.AttendanceStatus.ABSENT:
                    return conflict("A aula original não está elegível para reposição.")
                case, _ = MakeupCase.objects.get_or_create(original_lesson=original)
                case = MakeupCase.objects.select_for_update().get(pk=case.pk)
                if case.status == MakeupCase.Status.COMPLETED:
                    return conflict("Esta falta já foi concluída com uma reposição.")
                if case.status == MakeupCase.Status.SCHEDULED:
                    return conflict("Já existe uma reposição agendada para esta falta.")

                lesson = ScheduledLesson.objects.create(
                    registration=original.registration,
                    replacement_for=original,
                    attendance_status=ScheduledLesson.AttendanceStatus.SCHEDULED,
                    **serializer.validated_data,
                )
                MakeupAppointment.objects.create(makeup_case=case, lesson=lesson)
                case.status = MakeupCase.Status.SCHEDULED
                case.save(update_fields=["status", "updated_at"])
        except IntegrityError:
            return conflict("Já existe uma reposição válida para esta falta.")

        case = makeup_case_queryset(request.user).get(pk=case.pk)
        return Response(MakeupCaseSerializer(case).data, status=status.HTTP_201_CREATED)


class MakeupRescheduleView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request, pk):
        appointment = get_object_or_404(owner_makeup_appointments(request.user), pk=pk)
        original = appointment.makeup_case.original_lesson
        serializer = MakeupScheduleSerializer(
            data=request.data,
            context={"original_lesson": original},
        )
        serializer.is_valid(raise_exception=True)

        try:
            with transaction.atomic():
                original = get_object_or_404(
                    owner_lessons(request.user).select_for_update(),
                    pk=appointment.makeup_case.original_lesson_id,
                )
                case = MakeupCase.objects.select_for_update().get(pk=appointment.makeup_case_id)
                appointment = get_object_or_404(
                    owner_makeup_appointments(request.user).select_for_update(), pk=pk,
                )
                if appointment.status != MakeupAppointment.Status.SCHEDULED:
                    return conflict("Somente uma reposição agendada pode ser remarcada.")
                if original.attendance_status != ScheduledLesson.AttendanceStatus.ABSENT:
                    return conflict("A aula original não está mais elegível para reposição.")

                appointment.status = MakeupAppointment.Status.CANCELLED
                appointment.save(update_fields=["status", "updated_at"])
                lesson = ScheduledLesson.objects.create(
                    registration=original.registration,
                    replacement_for=original,
                    attendance_status=ScheduledLesson.AttendanceStatus.SCHEDULED,
                    **serializer.validated_data,
                )
                MakeupAppointment.objects.create(makeup_case=case, lesson=lesson)
                case.status = MakeupCase.Status.SCHEDULED
                case.save(update_fields=["status", "updated_at"])
        except IntegrityError:
            return conflict("Já existe uma reposição válida para esta falta.")

        case = makeup_case_queryset(request.user).get(pk=case.pk)
        return Response(MakeupCaseSerializer(case).data)


class MakeupCancelView(APIView):
    permission_classes = [IsAuthenticated]

    @transaction.atomic
    def post(self, request, pk):
        appointment_snapshot = get_object_or_404(owner_makeup_appointments(request.user), pk=pk)
        original = get_object_or_404(
            owner_lessons(request.user).select_for_update(),
            pk=appointment_snapshot.makeup_case.original_lesson_id,
        )
        case = MakeupCase.objects.select_for_update().get(pk=appointment_snapshot.makeup_case_id)
        appointment = get_object_or_404(
            owner_makeup_appointments(request.user).select_for_update(), pk=pk,
        )
        if appointment.status != MakeupAppointment.Status.SCHEDULED:
            return conflict("Somente uma reposição agendada pode ser cancelada.")

        appointment.status = MakeupAppointment.Status.CANCELLED
        appointment.save(update_fields=["status", "updated_at"])
        case.status = MakeupCase.Status.PENDING
        case.save(update_fields=["status", "updated_at"])
        case = makeup_case_queryset(request.user).get(pk=case.pk)
        return Response(MakeupCaseSerializer(case).data)

