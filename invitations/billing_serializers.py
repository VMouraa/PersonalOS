import re

from rest_framework import serializers

from invitations.models import MonthlyFee, Registration


class ReferenceMonthField(serializers.DateField):
    def __init__(self, **kwargs):
        super().__init__(input_formats=["%Y-%m"], format="%Y-%m", **kwargs)

    def to_internal_value(self, value):
        if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-(0[1-9]|1[0-2])", value):
            raise serializers.ValidationError("Use o formato AAAA-MM para o mês de referência.")
        return super().to_internal_value(value)


class MonthlyFeeCreateSerializer(serializers.Serializer):
    registration = serializers.PrimaryKeyRelatedField(queryset=Registration.objects.none())
    reference_month = ReferenceMonthField()

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields["registration"].queryset = Registration.objects.filter(
            invitation__owner=self.context["request"].user,
            status__in=[Registration.Status.REVIEWED, Registration.Status.DONE],
        ).select_related("invitation")


class MonthlyFeeSerializer(serializers.ModelSerializer):
    reference_month = ReferenceMonthField(read_only=True)
    registration_id = serializers.IntegerField(read_only=True)
    student_name = serializers.CharField(source="registration.name", read_only=True)
    status = serializers.ReadOnlyField()

    class Meta:
        model = MonthlyFee
        fields = (
            "id", "registration_id", "student_name", "reference_month", "amount",
            "due_date", "paid_at", "status", "created_at",
        )
        read_only_fields = fields
