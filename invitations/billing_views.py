import time

from django.db import IntegrityError, OperationalError, connection, transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from invitations.billing_serializers import (
    MonthlyFeeCreateSerializer, MonthlyFeeSerializer, ReferenceMonthField,
)
from invitations.models import MonthlyFee, Registration


class DuplicateMonthlyFee(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "Já existe uma mensalidade para este aluno e mês de referência."
    default_code = "duplicate_monthly_fee"


def owner_fees(user):
    return MonthlyFee.objects.filter(
        registration__invitation__owner=user,
    ).select_related("registration")


def retry_sqlite_write(operation):
    for attempt in range(8):
        try:
            return operation()
        except OperationalError as exc:
            if connection.vendor != "sqlite" or "locked" not in str(exc).lower() or attempt == 7:
                raise
            time.sleep(0.01 * (2 ** attempt))


class MonthlyFeeListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        month = ReferenceMonthField().run_validation(
            request.query_params.get("month", timezone.localdate().strftime("%Y-%m"))
        )
        fees = owner_fees(request.user).filter(reference_month=month)
        return Response(MonthlyFeeSerializer(fees, many=True).data)

    def post(self, request):
        serializer = MonthlyFeeCreateSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        registration_id = serializer.validated_data["registration"].pk
        month = serializer.validated_data["reference_month"]

        def create_fee():
            try:
                with transaction.atomic():
                    registration = Registration.objects.select_for_update().select_related("invitation").filter(
                        pk=registration_id, invitation__owner=request.user,
                        status__in=[Registration.Status.REVIEWED, Registration.Status.DONE],
                    ).first()
                    if registration is None:
                        raise ValidationError({"registration": "Selecione um cadastro da sua conta com revisão concluída."})
                    return MonthlyFee.objects.create(
                        registration=registration,
                        reference_month=month,
                        amount=registration.invitation.monthly_fee,
                        due_date=month.replace(day=registration.invitation.due_day),
                    )
            except IntegrityError:
                if MonthlyFee.objects.filter(registration_id=registration_id, reference_month=month).exists():
                    raise DuplicateMonthlyFee()
                raise

        fee = retry_sqlite_write(create_fee)
        return Response(MonthlyFeeSerializer(fee).data, status=status.HTTP_201_CREATED)


class MonthlyFeePayView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        def pay_fee():
            with transaction.atomic():
                scope = owner_fees(request.user)
                fee = get_object_or_404(scope.select_for_update(), pk=pk)
                scope.filter(pk=pk, paid_at__isnull=True).update(paid_at=timezone.now())
                fee.refresh_from_db(fields=["paid_at"])
                return fee

        fee = retry_sqlite_write(pay_fee)
        return Response(MonthlyFeeSerializer(fee).data)
