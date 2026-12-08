from getpass import getpass

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = "Create a regular (non-staff) account for the PersonalOS pilot."

    def add_arguments(self, parser):
        parser.add_argument("--username", required=True)
        parser.add_argument("--full-name", default="")

    def handle(self, *args, **options):
        User = get_user_model()
        username_field = User.USERNAME_FIELD
        username = options["username"].strip()
        if not username:
            raise CommandError("Informe um identificador de conta válido.")
        if User.objects.filter(**{username_field: username}).exists():
            raise CommandError("Já existe uma conta com esse identificador.")

        password = getpass("Senha da conta do piloto: ")
        confirmation = getpass("Confirme a senha: ")
        if password != confirmation:
            raise CommandError("As senhas não coincidem.")

        candidate = User(**{username_field: username})
        try:
            validate_password(password, candidate)
        except ValidationError as exc:
            raise CommandError(" ".join(exc.messages)) from exc

        full_name = options["full_name"].strip().split()
        user = User.objects.create_user(**{username_field: username}, password=password)
        if hasattr(user, "first_name"):
            user.first_name = full_name[0] if full_name else ""
            user.last_name = " ".join(full_name[1:]) if len(full_name) > 1 else ""
            user.save(update_fields=["first_name", "last_name"])

        self.stdout.write(self.style.SUCCESS("Conta comum criada com sucesso."))
