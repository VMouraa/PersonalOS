from decimal import Decimal

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.utils import timezone


class Invitation(models.Model):
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="trainer_invitations",
    )
    plan = models.CharField(max_length=80)
    monthly_fee = models.DecimalField(
        max_digits=7,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    due_day = models.PositiveSmallIntegerField(
        validators=[MinValueValidator(1), MaxValueValidator(28)]
    )
    token_digest = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)
    submitted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]


class Registration(models.Model):
    class Status(models.TextChoices):
        REVIEW = "review", "Aguardando revisão"
        REVIEWED = "reviewed", "Revisão concluída"
        DONE = "done", "Contrato gerado"

    invitation = models.OneToOneField(
        Invitation,
        on_delete=models.CASCADE,
        related_name="registration",
    )
    name = models.CharField(max_length=100)
    email = models.EmailField(max_length=100)
    whatsapp = models.CharField(max_length=22)
    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.REVIEW,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]


class ContractDocument(models.Model):
    registration = models.ForeignKey(
        Registration,
        on_delete=models.CASCADE,
        related_name="contract_documents",
    )
    snapshot = models.JSONField()
    pdf_content = models.BinaryField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]


class MonthlyFee(models.Model):
    registration = models.ForeignKey(
        Registration, on_delete=models.PROTECT, related_name="monthly_fees",
    )
    reference_month = models.DateField(db_index=True)
    amount = models.DecimalField(
        max_digits=7, decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    due_date = models.DateField()
    paid_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["due_date", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["registration", "reference_month"],
                name="unique_fee_registration_month",
            ),
            models.CheckConstraint(
                condition=models.Q(reference_month__day=1),
                name="fee_reference_is_month_start",
            ),
            models.CheckConstraint(
                condition=models.Q(amount__gt=0), name="fee_amount_positive",
            ),
        ]

    @property
    def status(self):
        if self.paid_at is not None:
            return "paid"
        return "overdue" if self.due_date < timezone.localdate() else "open"


class ScheduledLesson(models.Model):
    class AttendanceStatus(models.TextChoices):
        SCHEDULED = "scheduled", "Agendada"
        PRESENT = "present", "Presente"
        ABSENT = "absent", "Falta"
        NOTICE = "notice", "Avisou com antecedência"
        CANCELLED_BY_OWNER = "cancelled_by_owner", "Cancelada pela Letícia"
        LEGACY_ABSENCE = "legacy_absence", "Falta antiga (motivo não registrado)"

    registration = models.ForeignKey(
        Registration, on_delete=models.CASCADE, related_name="scheduled_lessons",
    )
    replacement_for = models.ForeignKey(
        "self",
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="replacement_lessons",
    )
    lesson_date = models.DateField(db_index=True)
    start_time = models.TimeField()
    attendance_status = models.CharField(
        max_length=24,
        choices=AttendanceStatus.choices,
        default=AttendanceStatus.SCHEDULED,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["lesson_date", "start_time", "id"]
        indexes = [models.Index(fields=["lesson_date", "start_time"])]


class MakeupCase(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pendente"
        SCHEDULED = "scheduled", "Agendada"
        COMPLETED = "completed", "Concluída"
        CANCELLED = "cancelled", "Cancelada"

    original_lesson = models.OneToOneField(
        ScheduledLesson,
        on_delete=models.CASCADE,
        related_name="makeup_case",
    )
    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.PENDING,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["original_lesson__lesson_date", "original_lesson__start_time", "id"]


class MakeupAppointment(models.Model):
    class Status(models.TextChoices):
        SCHEDULED = "scheduled", "Agendada"
        COMPLETED = "completed", "Concluída"
        CANCELLED = "cancelled", "Cancelada"
        MISSED = "missed", "Falta"

    makeup_case = models.ForeignKey(
        MakeupCase,
        on_delete=models.CASCADE,
        related_name="appointments",
    )
    lesson = models.OneToOneField(
        ScheduledLesson,
        on_delete=models.CASCADE,
        related_name="makeup_appointment",
    )
    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.SCHEDULED,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["makeup_case"],
                condition=models.Q(status="scheduled"),
                name="unique_active_makeup_per_case",
            ),
        ]
