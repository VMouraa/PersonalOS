from rest_framework import serializers

from invitations.models import Registration, ScheduledLesson


class LessonCreateSerializer(serializers.Serializer):
    registration = serializers.PrimaryKeyRelatedField(queryset=Registration.objects.none())
    lesson_date = serializers.DateField(input_formats=["%Y-%m-%d"])
    start_time = serializers.TimeField(input_formats=["%H:%M", "%H:%M:%S"], format="%H:%M")

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        owner = self.context["request"].user
        self.fields["registration"].queryset = Registration.objects.filter(
            invitation__owner=owner,
            status__in=[Registration.Status.REVIEWED, Registration.Status.DONE],
        ).select_related("invitation")


class LessonSerializer(serializers.ModelSerializer):
    student_id = serializers.IntegerField(source="registration_id", read_only=True)
    student_name = serializers.CharField(source="registration.name", read_only=True)
    start_time = serializers.TimeField(format="%H:%M", read_only=True)
    attendance_notice = serializers.SerializerMethodField()

    class Meta:
        model = ScheduledLesson
        fields = (
            "id", "student_id", "student_name", "lesson_date", "start_time",
            "attendance_status", "attendance_notice",
        )
        read_only_fields = fields

    def get_attendance_notice(self, lesson):
        return self.context.get("attendance_notice")


class AttendanceUpdateSerializer(serializers.Serializer):
    attendance_status = serializers.ChoiceField(
        choices=[
            ScheduledLesson.AttendanceStatus.PRESENT,
            ScheduledLesson.AttendanceStatus.ABSENT,
            ScheduledLesson.AttendanceStatus.NOTICE,
            ScheduledLesson.AttendanceStatus.CANCELLED_BY_OWNER,
        ]
    )
    confirm_cancel_replacement = serializers.BooleanField(default=False)
