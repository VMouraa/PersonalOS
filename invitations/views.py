import hashlib
import secrets
import time
from dataclasses import asdict
from datetime import timedelta

from django.conf import settings
from django.db import OperationalError, connection, transaction
from django.db.models import QuerySet
from django.http import Http404, HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework import generics, status
from rest_framework.exceptions import APIException
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from invitations.contract_template import ContractData, render_contract_pdf
from invitations.models import ContractDocument, Invitation, Registration
from invitations.serializers import (
    ContractDocumentSerializer,
    InvitationCreateSerializer,
    PublicInvitationSerializer,
    PublicRegistrationSerializer,
    RegistrationReviewSerializer,
    RegistrationSerializer,
)


class InvitationUnavailable(APIException):
    status_code = status.HTTP_410_GONE
    default_detail = "Este convite expirou ou já foi utilizado."
    default_code = "invitation_unavailable"


class RegistrationNotReviewed(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "Conclua a revisão do cadastro antes de gerar o contrato."
    default_code = "registration_not_reviewed"


@method_decorator(ensure_csrf_cookie, name="dispatch")
class CsrfTokenView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        return Response({"detail": "Cookie CSRF definido."})


class InvitationCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = InvitationCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        raw_token = secrets.token_urlsafe(32)
        invitation = serializer.save(
            owner=request.user,
            token_digest=hashlib.sha256(raw_token.encode("utf-8")).hexdigest(),
            expires_at=timezone.now()
            + timedelta(hours=settings.INVITATION_TTL_HOURS),
        )
        return Response(
            {
                "id": invitation.pk,
                "plan": invitation.plan,
                "monthly_fee": str(invitation.monthly_fee),
                "due_day": invitation.due_day,
                "expires_at": invitation.expires_at,
                "url": request.build_absolute_uri(
                    f"/api/public/invitations/{raw_token}/"
                ),
            },
            status=status.HTTP_201_CREATED,
        )


class PublicInvitationView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def _get_invitation(self, token: str) -> Invitation:
        digest = hashlib.sha256(token.encode("utf-8")).hexdigest()
        try:
            return Invitation.objects.get(token_digest=digest)
        except Invitation.DoesNotExist as exc:
            raise Http404("Convite não encontrado.") from exc

    def get(self, request, token):
        invitation = self._get_invitation(token)
        if invitation.submitted_at is not None or invitation.expires_at <= timezone.now():
            raise InvitationUnavailable()
        return Response(PublicInvitationSerializer(invitation).data)

    def post(self, request, token):
        serializer = PublicRegistrationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        digest = hashlib.sha256(token.encode("utf-8")).hexdigest()
        for attempt in range(8):
            try:
                with transaction.atomic():
                    now = timezone.now()
                    claimed = Invitation.objects.filter(
                        token_digest=digest,
                        submitted_at__isnull=True,
                        expires_at__gt=now,
                    ).update(submitted_at=now)
                    if claimed != 1:
                        if not Invitation.objects.filter(token_digest=digest).exists():
                            raise Http404("Convite não encontrado.")
                        raise InvitationUnavailable()

                    invitation = Invitation.objects.get(token_digest=digest)
                    Registration.objects.create(
                        invitation=invitation,
                        **serializer.validated_data,
                    )
                break
            except OperationalError as exc:
                if (
                    connection.vendor != "sqlite"
                    or "locked" not in str(exc).lower()
                    or attempt == 7
                ):
                    raise
                time.sleep(0.01 * (2**attempt))
        return Response(
            {"detail": "Cadastro enviado para revisão."},
            status=status.HTTP_201_CREATED,
        )


class RegistrationListView(generics.ListAPIView):
    serializer_class = RegistrationSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self) -> QuerySet[Registration]:
        return Registration.objects.filter(
            invitation__owner=self.request.user
        ).select_related("invitation")


class RegistrationDetailView(generics.RetrieveUpdateAPIView):
    serializer_class = RegistrationSerializer
    permission_classes = [IsAuthenticated]
    http_method_names = ["get", "patch", "head", "options"]

    def get_queryset(self) -> QuerySet[Registration]:
        return Registration.objects.filter(
            invitation__owner=self.request.user
        ).select_related("invitation")

    def get_serializer_class(self):
        if self.request.method == "PATCH":
            return RegistrationReviewSerializer
        return super().get_serializer_class()


class RegistrationContractCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        registration_scope = Registration.objects.filter(
            pk=pk,
            invitation__owner=request.user,
        )

        for attempt in range(8):
            try:
                with transaction.atomic():
                    claimed = registration_scope.filter(
                        status=Registration.Status.REVIEWED
                    ).update(status=Registration.Status.DONE)
                    if claimed != 1:
                        if not registration_scope.exists():
                            raise Http404("Cadastro não encontrado.")
                        raise RegistrationNotReviewed()

                    registration = registration_scope.select_related(
                        "invitation"
                    ).get()
                    now = timezone.now()
                    snapshot = ContractData(
                        professional_name=(
                            request.user.get_full_name() or request.user.get_username()
                        ),
                        student_name=registration.name,
                        student_email=registration.email,
                        student_whatsapp=registration.whatsapp,
                        plan=registration.invitation.plan,
                        monthly_fee=f"{registration.invitation.monthly_fee:.2f}",
                        due_day=registration.invitation.due_day,
                        issued_at=timezone.localtime(now).strftime("%d/%m/%Y %H:%M"),
                    )
                    document = ContractDocument.objects.create(
                        registration=registration,
                        snapshot=asdict(snapshot),
                        pdf_content=render_contract_pdf(snapshot),
                    )
                break
            except OperationalError as exc:
                if (
                    connection.vendor != "sqlite"
                    or "locked" not in str(exc).lower()
                    or attempt == 7
                ):
                    raise
                time.sleep(0.01 * (2**attempt))

        return Response(
            ContractDocumentSerializer(
                document,
                context={"request": request},
            ).data,
            status=status.HTTP_201_CREATED,
        )


class ContractDocumentListView(generics.ListAPIView):
    serializer_class = ContractDocumentSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self) -> QuerySet[ContractDocument]:
        return ContractDocument.objects.filter(
            registration__invitation__owner=self.request.user
        ).select_related("registration")


class ContractDocumentDownloadView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        document = get_object_or_404(
            ContractDocument.objects.filter(
                registration__invitation__owner=request.user
            ),
            pk=pk,
        )
        response = HttpResponse(
            document.pdf_content,
            content_type="application/pdf",
        )
        response["Content-Disposition"] = (
            f'attachment; filename="traineros-contrato-{document.pk}.pdf"'
        )
        response["Cache-Control"] = "private, no-store"
        return response
