from dataclasses import dataclass
from decimal import Decimal
from io import BytesIO
from pathlib import Path
from re import match
from xml.sax.saxutils import escape

import reportlab
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate

from .contract_terms import CONTRACT_TERMS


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
        title="Contrato de prestação de serviços de treinamento",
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
        leading=16,
        spaceAfter=2 * mm,
        textColor=colors.HexColor("#172d29"),
    )
    clause_title_style = ParagraphStyle(
        "ClauseTitle",
        parent=body_style,
        fontName="TrainerOS-Vera-Bold",
        spaceBefore=6 * mm,
        keepWithNext=True,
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
    parties = (
        ("Profissional", data.professional_name),
        ("CPF/CNPJ e CREF", "____________________________________"),
        ("Endereço e contato da profissional", "____________________________________"),
        ("Aluno(a)", data.student_name),
        ("CPF e nascimento", "____________________________________"),
        ("Endereço do(a) aluno(a)", "____________________________________"),
        ("E-mail", data.student_email),
        ("WhatsApp", data.student_whatsapp),
    )
    commercial_fields = (
        ("Modalidade / plano", data.plan),
        ("Frequência, dias e horários (presencial)", "____________________________________"),
        ("Local (presencial)", "____________________________________"),
        ("Valor por sessão / critério de cálculo", "____________________________________"),
        ("Valor do período de cobrança", money),
        ("Vencimento", f"dia {data.due_day} de cada mês"),
        ("Forma de pagamento", "____________________________________"),
        ("Data de início e ciclo de referência", "____________________________________"),
        ("Serviços incluídos / observações", "____________________________________"),
        ("Emitido em", data.issued_at),
    )

    story = [
        Paragraph("CONTRATO DE PRESTAÇÃO DE SERVIÇOS", title_style),
        Paragraph("Personal trainer presencial e consultoria online", subtitle_style),
        Paragraph("MINUTA · Complete os campos antes da assinatura.", body_style),
        Paragraph("1. IDENTIFICAÇÃO DAS PARTES", clause_title_style),
    ]
    story.extend(
        Paragraph(f"<b>{escape(label)}:</b> {escape(value)}", body_style)
        for label, value in parties
    )
    story.append(Paragraph("QUADRO COMERCIAL", clause_title_style))
    story.extend(
        Paragraph(f"<b>{escape(label)}:</b> {escape(value)}", body_style)
        for label, value in commercial_fields
    )
    for clause in CONTRACT_TERMS:
        style = clause_title_style if match(r"^\d+\. ", clause) else body_style
        story.append(Paragraph(escape(clause), style))

    story.extend([
        Paragraph("Local e data: _______________________________________________", signature_style),
        Paragraph("Assinatura da profissional: ______________________________", signature_style),
        Paragraph("Assinatura do(a) aluno(a): ______________________________", signature_style),
        Paragraph("Testemunhas (opcional): ____________________________________", signature_style),
    ])
    document.build(story)
    return output.getvalue()
