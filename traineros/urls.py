from django.contrib import admin
from django.urls import include, path, re_path

from invitations.billing_views import MonthlyFeeListCreateView, MonthlyFeePayView
from invitations.agenda_views import (
    LessonAttendanceUpdateView,
    LessonListCreateView,
    LessonStudentListView,
)
from invitations.makeup_views import (
    MakeupCancelView,
    MakeupCaseListView,
    MakeupRescheduleView,
    MakeupScheduleView,
)

from invitations.views import (
    CsrfTokenView,
    ContractDocumentDownloadView,
    ContractDocumentListView,
    InvitationCreateView,
    PublicInvitationView,
    RegistrationContractCreateView,
    RegistrationDetailView,
    RegistrationListView,
)
from traineros.frontend_views import frontend_app

urlpatterns = [
    path("admin/", admin.site.urls),
    path("accounts/", include("django.contrib.auth.urls")),
    path("api/csrf/", CsrfTokenView.as_view(), name="csrf-token"),
    path("api/monthly-fees/", MonthlyFeeListCreateView.as_view(), name="monthly-fee-list-create"),
    path("api/monthly-fees/<int:pk>/pay/", MonthlyFeePayView.as_view(), name="monthly-fee-pay"),
    path("api/lessons/students/", LessonStudentListView.as_view(), name="lesson-students"),
    path("api/lessons/", LessonListCreateView.as_view(), name="lesson-list-create"),
    path("api/lessons/<int:pk>/attendance/", LessonAttendanceUpdateView.as_view(), name="lesson-attendance"),
    path("api/makeups/", MakeupCaseListView.as_view(), name="makeup-list"),
    path("api/lessons/<int:pk>/makeup/", MakeupScheduleView.as_view(), name="makeup-schedule"),
    path("api/makeups/<int:pk>/reschedule/", MakeupRescheduleView.as_view(), name="makeup-reschedule"),
    path("api/makeups/<int:pk>/cancel/", MakeupCancelView.as_view(), name="makeup-cancel"),
    path("api/invitations/", InvitationCreateView.as_view(), name="invitation-create"),
    path(
        "api/public/invitations/<str:token>/",
        PublicInvitationView.as_view(),
        name="public-invitation",
    ),
    path("api/registrations/", RegistrationListView.as_view(), name="registration-list"),
    path("api/documents/", ContractDocumentListView.as_view(), name="contract-document-list"),
    path(
        "api/documents/<int:pk>/download/",
        ContractDocumentDownloadView.as_view(),
        name="contract-document-download",
    ),
    path(
        "api/registrations/<int:pk>/",
        RegistrationDetailView.as_view(),
        name="registration-detail",
    ),
    path(
        "api/registrations/<int:pk>/documents/",
        RegistrationContractCreateView.as_view(),
        name="registration-document-create",
    ),
    re_path(
        r"^(?!(?:admin|accounts|api|static)(?:/|$)).*$",
        frontend_app,
        name="frontend-app",
    ),
]
