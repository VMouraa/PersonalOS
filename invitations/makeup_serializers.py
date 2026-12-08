from datetime import datetime

from rest_framework import serializers

from invitations.agenda_serializers import LessonSerializer
from invitations.models import MakeupAppointment, MakeupCase, ScheduledLesson


class MakeupScheduleSerializer(serializers.Serializer):
    lesson_date = serializers.DateField(input_formats=["%Y-%m-%d"])
    start_time = serializers.TimeField(input_formats=["%H:%M", "%H:%M:%S"], format="%H:%M")

    def validate(self, attrs):
        original = self.context["original_lesson"]
        original_start = datetime.combine(original.lesson_date, original.start_time)
        replacement_start = datetime.combine(attrs["lesson_date"], attrs["start_time"])
        if replacement_start <= original_start:
            raise serializers.ValidationError(
                "A reposição precisa acontecer depois da aula original."
            )
        return attrs


class MakeupAppointmentSerializer(serializers.ModelSerializer):
    lesson = LessonSerializer(read_only=True)

    class Meta:
        model = MakeupAppointment
        fields = ("id", "status", "lesson", "created_at")


class MakeupCaseSerializer(serializers.ModelSerializer):
    original = LessonSerializer(source="original_lesson", read_only=True)
    appointments = MakeupAppointmentSerializer(many=True, read_only=True)
    replacement = serializers.SerializerMethodField()
    eligibility_notice = serializers.SerializerMethodField()

    class Meta:
        model = MakeupCase
        fields = (
            "id", "status", "original", "replacement", "appointments",
            "eligibility_notice",
        )

    def get_replacement(self, case):
        if case.status == MakeupCase.Status.SCHEDULED:
            appointment = next(
                (item for item in case.appointments.all()
                 if item.status == MakeupAppointment.Status.SCHEDULED),
                None,
            )
        elif case.status == MakeupCase.Status.COMPLETED:
            appointment = next(
                (item for item in reversed(list(case.appointments.all()))
                 if item.status == MakeupAppointment.Status.COMPLETED),
                None,
            )
        else:
            appointment = None
        return MakeupAppointmentSerializer(appointment).data if appointment else None

    def get_eligibility_notice(self, case):
        original_status = case.original_lesson.attendance_status
        if case.status == MakeupCase.Status.CANCELLED:
            return (
                "A marcação da aula original foi corrigida e a reposição agendada foi "
                "cancelada. O histórico continua disponível."
            )
        if (
            case.status == MakeupCase.Status.COMPLETED
            and original_status not in {
                ScheduledLesson.AttendanceStatus.NOTICE,
                ScheduledLesson.AttendanceStatus.CANCELLED_BY_OWNER,
                ScheduledLesson.AttendanceStatus.LEGACY_ABSENCE,
            }
        ):
            return (
                "A marcação da aula original foi corrigida. A reposição concluída "
                "e o histórico foram preservados."
            )
        if original_status == ScheduledLesson.AttendanceStatus.LEGACY_ABSENCE:
            return (
                "Falta antiga: o motivo não foi registrado. O direito de reposição "
                "já existente foi preservado."
            )
        return None
