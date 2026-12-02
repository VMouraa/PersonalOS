from django.contrib import admin
from django.urls import include, path

from invitations.views import (
    CsrfTokenView,
    InvitationCreateView,
    PublicInvitationView,
    RegistrationDetailView,
    RegistrationListView,
)

urlpatterns = [
    path("admin/", admin.site.urls),
    path("accounts/", include("django.contrib.auth.urls")),
    path("api/csrf/", CsrfTokenView.as_view(), name="csrf-token"),
    path("api/invitations/", InvitationCreateView.as_view(), name="invitation-create"),
    path(
        "api/public/invitations/<str:token>/",
        PublicInvitationView.as_view(),
        name="public-invitation",
    ),
    path("api/registrations/", RegistrationListView.as_view(), name="registration-list"),
    path(
        "api/registrations/<int:pk>/",
        RegistrationDetailView.as_view(),
        name="registration-detail",
    ),
]
