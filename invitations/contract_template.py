from dataclasses import dataclass
from decimal import Decimal
from io import BytesIO
from pathlib import Path
from xml.sax.saxutils import escape

import reportlab
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer


@dataclass(frozen=True)
class ContractData:
    professional_name: str
    student_name: str
    student_email: str
    student_whatsapp: str
    plan: str
    monthly_fee: str
    due_day: int
    issued_at: str


def render_contract_pdf(data: ContractData) -> bytes:
    font_dir = Path(reportlab.__file__).parent / "fonts"
    pdfmetrics.registerFont(TTFont("TrainerOS-Vera", str(font_dir / "Vera.ttf")))
    pdfmetrics.registerFont(TTFont("TrainerOS-Vera-Bold", str(font_dir / "VeraBd.ttf")))

    output = BytesIO()
    document = SimpleDocTemplate(
        output,
        pagesize=A4,
        rightMargin=24 * mm,
        leftMargin=24 * mm,
        topMargin=22 * mm,
        bottomMargin=22 * mm,
        title="Contrato demonstrativo de personal training",
        author="TrainerOS",
    )
    title_style = ParagraphStyle(
        "ContractTitle",
        fontName="TrainerOS-Vera-Bold",
        fontSize=17,
        leading=22,
        alignment=TA_CENTER,
        textColor=colors.HexColor("#172d29"),
        spaceAfter=5 * mm,
    )
    subtitle_style = ParagraphStyle(
        "ContractSubtitle",
        fontName="TrainerOS-Vera",
        fontSize=10,
        leading=14,
        alignment=TA_CENTER,
        textColor=colors.HexColor("#49615b"),
        spaceAfter=14 * mm,
    )
    body_style = ParagraphStyle(
        "ContractBody",
        fontName="TrainerOS-Vera",
        fontSize=11,
        leading=18,
        textColor=colors.HexColor("#172d29"),
    )
    signature_style = ParagraphStyle(
        "ContractSignature",
        parent=body_style,
        spaceBefore=14 * mm,
    )

    amount = Decimal(data.monthly_fee)
    whole, cents = f"{amount:.2f}".split(".")
    formatted_whole = f"{int(whole):,}".replace(",", ".")
    money = f"R$ {formatted_whole},{cents}"
    fields = (
        ("Profissional", data.professional_name),
        ("Aluno(a)", data.student_name),
        ("E-mail", data.student_email),
        ("WhatsApp", data.student_whatsapp),
        ("Plano", data.plan),
        ("Mensalidade", money),
        ("Vencimento", f"dia {data.due_day} de cada mês"),
        ("Emitido em", data.issued_at),
    )

    story = [
        Paragraph("CONTRATO DE PERSONAL TRAINING", title_style),
        Paragraph("Modelo demonstrativo · TrainerOS", subtitle_style),
    ]
    story.extend(
        Paragraph(f"<b>{escape(label)}:</b> {escape(value)}", body_style)
        for label, value in fields
    )
    story.extend(
        [
            Spacer(1, 18 * mm),
            Paragraph("Assinatura da profissional: ______________________________", signature_style),
            Paragraph("Assinatura do(a) aluno(a): ______________________________", signature_style),
        ]
    )
    document.build(story)
    return output.getvalue()
