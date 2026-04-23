from pathlib import Path
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import (
    SimpleDocTemplate,
    Paragraph,
    Spacer,
    PageBreak,
    Table,
    TableStyle,
)


ROOT = Path(__file__).resolve().parent
MANUAL_MD = ROOT / "manual_usuario.md"
ROTEIRO_MD = ROOT / "roteiro_video_3_5_min.md"
PDF_PATH = ROOT / "Manual_exPonto.pdf"


def parse_markdown(path: Path):
    sections = []
    current = None
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line:
            if current:
                current["items"].append(("space", ""))
            continue
        if line.startswith("# "):
            sections.append({"level": 1, "title": line[2:].strip(), "items": []})
            current = sections[-1]
        elif line.startswith("## "):
            sections.append({"level": 2, "title": line[3:].strip(), "items": []})
            current = sections[-1]
        elif line.startswith("- "):
            if current:
                current["items"].append(("bullet", line[2:].strip()))
        elif len(line) > 2 and line[0].isdigit() and ". " in line[:4]:
            if current:
                current["items"].append(("number", line.split(". ", 1)[1].strip()))
        else:
            if current:
                current["items"].append(("paragraph", line))
    return sections


def footer(canvas, doc):
    canvas.saveState()
    canvas.setFont("Helvetica", 8)
    canvas.setFillColor(colors.HexColor("#666666"))
    canvas.drawString(2 * cm, 1.2 * cm, "exPonto - Manual de Utilizacao")
    canvas.drawRightString(A4[0] - 2 * cm, 1.2 * cm, f"Pagina {doc.page}")
    canvas.restoreState()


def add_markdown_sections(story, sections, styles, start_on_new_page=False):
    first = True
    for section in sections:
        if section["level"] == 1:
            if start_on_new_page and first:
                story.append(PageBreak())
            story.append(Paragraph(section["title"], styles["TitlePage"]))
            story.append(Spacer(1, 0.5 * cm))
        else:
            story.append(Spacer(1, 0.25 * cm))
            story.append(Paragraph(section["title"], styles["Heading"]))
            story.append(Spacer(1, 0.15 * cm))

        number = 1
        for kind, text in section["items"]:
            if kind == "space":
                story.append(Spacer(1, 0.08 * cm))
            elif kind == "bullet":
                story.append(Paragraph(f"• {text}", styles["Bullet"]))
            elif kind == "number":
                story.append(Paragraph(f"{number}. {text}", styles["Bullet"]))
                number += 1
            else:
                story.append(Paragraph(text, styles["Body"]))
        first = False


def build_pdf():
    doc = SimpleDocTemplate(
        str(PDF_PATH),
        pagesize=A4,
        rightMargin=2 * cm,
        leftMargin=2 * cm,
        topMargin=2 * cm,
        bottomMargin=2 * cm,
        title="Manual de Utilizacao do exPonto",
        author="exPonto",
    )

    base = getSampleStyleSheet()
    styles = {
        "CoverTitle": ParagraphStyle(
            "CoverTitle",
            parent=base["Title"],
            fontName="Helvetica-Bold",
            fontSize=28,
            leading=34,
            textColor=colors.HexColor("#004D43"),
            alignment=1,
            spaceAfter=18,
        ),
        "CoverSubtitle": ParagraphStyle(
            "CoverSubtitle",
            parent=base["BodyText"],
            fontSize=13,
            leading=18,
            textColor=colors.HexColor("#333333"),
            alignment=1,
        ),
        "TitlePage": ParagraphStyle(
            "TitlePage",
            parent=base["Heading1"],
            fontName="Helvetica-Bold",
            fontSize=20,
            leading=24,
            textColor=colors.HexColor("#004D43"),
            spaceAfter=8,
        ),
        "Heading": ParagraphStyle(
            "Heading",
            parent=base["Heading2"],
            fontName="Helvetica-Bold",
            fontSize=14,
            leading=18,
            textColor=colors.HexColor("#007AFF"),
            spaceBefore=6,
            spaceAfter=4,
        ),
        "Body": ParagraphStyle(
            "Body",
            parent=base["BodyText"],
            fontSize=10.5,
            leading=15,
            textColor=colors.HexColor("#222222"),
            spaceAfter=6,
        ),
        "Bullet": ParagraphStyle(
            "Bullet",
            parent=base["BodyText"],
            fontSize=10.5,
            leading=15,
            leftIndent=0.35 * cm,
            firstLineIndent=-0.15 * cm,
            textColor=colors.HexColor("#222222"),
            spaceAfter=4,
        ),
    }

    story = []
    story.append(Spacer(1, 3.5 * cm))
    story.append(Paragraph("Manual de Utilizacao", styles["CoverTitle"]))
    story.append(Paragraph("exPonto - Controle de Ponto Externo", styles["CoverSubtitle"]))
    story.append(Spacer(1, 0.6 * cm))
    story.append(
        Table(
            [[Paragraph("Aplicativo mobile offline-first para apontamento com GPS, biometria facial e sincronizacao com API.", styles["CoverSubtitle"])]],
            colWidths=[15 * cm],
            style=TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#EEF5DF")),
                    ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#D9E8C4")),
                    ("PADDING", (0, 0), (-1, -1), 16),
                ]
            ),
        )
    )
    story.append(PageBreak())

    manual_sections = parse_markdown(MANUAL_MD)
    add_markdown_sections(story, manual_sections, styles)

    roteiro_sections = parse_markdown(ROTEIRO_MD)
    add_markdown_sections(story, roteiro_sections, styles, start_on_new_page=True)

    doc.build(story, onFirstPage=footer, onLaterPages=footer)


if __name__ == "__main__":
    build_pdf()
    print(PDF_PATH)
