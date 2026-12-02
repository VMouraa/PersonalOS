from rest_framework import serializers

from invitations.models import Invitation, Registration


class InvitationCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = Invitation
        fields = ("plan", "monthly_fee", "due_day")


class PublicRegistrationSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=100, trim_whitespace=True)
    email = serializers.EmailField(max_length=100)
    whatsapp = serializers.CharField(max_length=22, trim_whitespace=True)


class PublicInvitationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Invitation
        fields = ("plan", "monthly_fee", "due_day", "expires_at")


class RegistrationSerializer(serializers.ModelSerializer):
    plan = serializers.CharField(source="invitation.plan", read_only=True)
    monthly_fee = serializers.DecimalField(
        source="invitation.monthly_fee",
        max_digits=7,
        decimal_places=2,
        read_only=True,
    )
    due_day = serializers.IntegerField(source="invitation.due_day", read_only=True)

    class Meta:
        model = Registration
        fields = (
            "id",
            "name",
            "email",
            "whatsapp",
            "status",
            "plan",
            "monthly_fee",
            "due_day",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "status", "created_at", "updated_at")


class RegistrationReviewSerializer(serializers.ModelSerializer):
    status = serializers.ChoiceField(choices=Registration.Status.choices, required=False)

    class Meta:
        model = Registration
        fields = ("name", "email", "whatsapp", "status")
