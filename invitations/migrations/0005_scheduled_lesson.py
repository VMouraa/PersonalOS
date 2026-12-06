from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ("invitations", "0004_monthly_fees"),
    ]

    operations = [
        migrations.CreateModel(
            name="ScheduledLesson",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("lesson_date", models.DateField(db_index=True)),
                ("start_time", models.TimeField()),
                ("attendance_status", models.CharField(
                    choices=[("scheduled", "Agendada"), ("present", "Presente"), ("absent", "Falta")],
                    default="scheduled",
                    max_length=10,
                )),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("registration", models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name="scheduled_lessons",
                    to="invitations.registration",
                )),
            ],
            options={
                "ordering": ["lesson_date", "start_time", "id"],
                "indexes": [models.Index(fields=["lesson_date", "start_time"], name="invitations_lesson__6dab35_idx")],
            },
        ),
    ]
