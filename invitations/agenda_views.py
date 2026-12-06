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
from invitations.models import Registration, ScheduledLesson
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
        lessons = owner_lessons(request.user).filter(lesson_date=day)
        return Response(LessonSerializer(lessons, many=True).data)

    def post(self, request):
        serializer = LessonCreateSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        lesson = ScheduledLesson.objects.create(**serializer.validated_data)
        return Response(LessonSerializer(lesson).data, status=status.HTTP_201_CREATED)


class LessonAttendanceUpdateView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request, pk):
        lesson = get_object_or_404(owner_lessons(request.user), pk=pk)
        serializer = AttendanceUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        lesson.attendance_status = serializer.validated_data["attendance_status"]
        lesson.save(update_fields=["attendance_status", "updated_at"])
        return Response(LessonSerializer(lesson).data)
