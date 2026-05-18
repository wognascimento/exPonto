from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import Image, PageBreak, Paragraph, SimpleDocTemplate, Spacer
from reportlab.platypus.flowables import HRFlowable


ROOT = Path(__file__).resolve().parent
PDF_PATH = ROOT / "Manual_exPonto_com_Telas.pdf"
ASSETS = ROOT / "assets" / "manual-telas"


def footer(canvas, doc):
    canvas.saveState()
    canvas.setFont("Helvetica", 8)
    canvas.setFillColor(colors.HexColor("#666666"))
    canvas.drawString(2 * cm, 1.2 * cm, "ExPonto - Manual com Telas")
    canvas.drawRightString(A4[0] - 2 * cm, 1.2 * cm, f"Pagina {doc.page}")
    canvas.restoreState()


def fit_image(path: Path, max_width: float = 8.5 * cm, max_height: float = 13.8 * cm):
    image = Image(str(path))
    ratio = min(max_width / image.imageWidth, max_height / image.imageHeight)
    image.drawWidth = image.imageWidth * ratio
    image.drawHeight = image.imageHeight * ratio
    image.hAlign = "CENTER"
    return image


def add_title(story, text, styles):
    story.append(Spacer(1, 0.2 * cm))
    story.append(Paragraph(text, styles["Heading"]))
    story.append(HRFlowable(width="100%", color=colors.HexColor("#D9E8C4"), thickness=0.8))
    story.append(Spacer(1, 0.2 * cm))


def add_bullets(story, items, styles):
    for item in items:
        story.append(Paragraph(f"- {item}", styles["Bullet"]))


def add_screen(story, title, image_name, bullets, styles, extra=None):
    story.append(PageBreak())
    add_title(story, title, styles)
    image_path = ASSETS / image_name
    if image_path.exists():
        story.append(fit_image(image_path))
        story.append(Spacer(1, 0.25 * cm))
    if extra:
        story.append(Paragraph(extra, styles["Body"]))
    add_bullets(story, bullets, styles)


def build_pdf():
    doc = SimpleDocTemplate(
        str(PDF_PATH),
        pagesize=A4,
        rightMargin=2 * cm,
        leftMargin=2 * cm,
        topMargin=2 * cm,
        bottomMargin=2 * cm,
        title="Manual com Telas do ExPonto",
        author="ExPonto",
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
        ),
        "CoverSubtitle": ParagraphStyle(
            "CoverSubtitle",
            parent=base["BodyText"],
            fontSize=12,
            leading=17,
            textColor=colors.HexColor("#333333"),
            alignment=1,
        ),
        "Heading": ParagraphStyle(
            "Heading",
            parent=base["Heading1"],
            fontName="Helvetica-Bold",
            fontSize=16,
            leading=20,
            textColor=colors.HexColor("#007AFF"),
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
            fontSize=10.2,
            leading=14,
            leftIndent=0.3 * cm,
            textColor=colors.HexColor("#222222"),
            spaceAfter=4,
        ),
    }

    story = []
    logo = ASSETS / "logo-ponto.png"
    story.append(Spacer(1, 2.4 * cm))
    if logo.exists():
        story.append(fit_image(logo, max_width=3.5 * cm, max_height=3.5 * cm))
        story.append(Spacer(1, 0.5 * cm))
    story.append(Paragraph("Manual com Telas", styles["CoverTitle"]))
    story.append(Spacer(1, 0.3 * cm))
    story.append(Paragraph("ExPonto - Ponto Eletronico Equipe Externa", styles["CoverSubtitle"]))
    story.append(Spacer(1, 0.5 * cm))
    story.append(Paragraph("Guia visual para operacao do aplicativo em campo.", styles["CoverSubtitle"]))

    add_screen(
        story,
        "1. Login",
        "Login.jpg",
        [
            "Informe o e-mail e a senha do usuario.",
            "Toque em Entrar.",
            "Se recebeu uma senha provisoria, o aplicativo podera solicitar a troca no primeiro acesso.",
        ],
        styles,
    )

    add_screen(
        story,
        "2. Ponto",
        "Ponto.jpg",
        [
            "Verifique a localizacao atual.",
            "Confira os clientes disponiveis dentro do raio.",
            "Toque no cliente correto e posicione o rosto do integrante.",
            "A verificacao facial deve ocorrer somente apos detectar um rosto.",
            "Se nao reconhecer, recapture a biometria e sincronize.",
        ],
        styles,
    )

    add_screen(
        story,
        "3. Integrantes",
        "Integrantes.jpg",
        [
            "Use para consultar integrantes, cadastrar biometria e vincular usuario.",
            "O botao Vincular fica abaixo do icone de biometria.",
            "Sincronize para buscar integrantes, funcoes, biometrias e apontamentos.",
            "O icone laranja indica biometria pendente ou que precisa recapturar.",
        ],
        styles,
    )

    add_screen(
        story,
        "4. Clientes",
        "Clientes.jpg",
        [
            "Use o filtro para localizar clientes.",
            "Solicite ajuste de localizacao quando necessario.",
            "O motivo do ajuste e obrigatorio.",
            "A aprovacao ou recusa chega pela sincronizacao de Clientes.",
        ],
        styles,
    )

    add_screen(
        story,
        "5. Meus Pontos",
        "Meus Pontos.jpg",
        [
            "Mostra clientes que possuem apontamentos.",
            "Permite abrir o dia do apontamento.",
            "Mostra resumo do dia.",
            "Permite solicitar ajuste quando houver batida impar.",
            "Permite enviar relatorio XLSX por email.",
            "Batidas impares nao entram no total de pessoas nem no valor aprovado.",
        ],
        styles,
    )

    add_screen(
        story,
        "6. Recusados",
        "Recusados.jpg",
        [
            "Use para consultar apontamentos ou solicitacoes recusadas.",
            "Toque em Atualizar e aguarde o spinner finalizar.",
            "Leia o alerta de conclusao.",
            "Consulte os itens recusados e seus motivos.",
        ],
        styles,
    )

    add_screen(
        story,
        "7. Config",
        "Config.jpg",
        [
            "Use para configuracoes gerais.",
            "O envio de relatorio por email fica em Meus Pontos.",
            "O endereco da API e definido no arquivo .env usado para gerar o APK.",
            "Variavel: EXPO_PUBLIC_BACKEND_URL=https://api.cipolatti.com.br:5000",
        ],
        styles,
    )

    story.append(PageBreak())
    add_title(story, "8. Sincronizacao recomendada", styles)
    story.append(Paragraph("<b>Antes de iniciar o dia:</b>", styles["Body"]))
    add_bullets(story, ["Sincronize Integrantes e Apontamentos.", "Sincronize Clientes."], styles)
    story.append(Paragraph("<b>Durante o dia:</b>", styles["Body"]))
    add_bullets(story, ["Registre pontos mesmo sem internet.", "O app salva localmente."], styles)
    story.append(Paragraph("<b>Ao final do dia:</b>", styles["Body"]))
    add_bullets(
        story,
        [
            "Sincronize Integrantes e Apontamentos.",
            "Confira Meus Pontos.",
            "Solicite ajustes pendentes.",
            "Envie o relatorio por email quando necessario.",
        ],
        styles,
    )

    story.append(PageBreak())
    add_title(story, "9. Prints ainda recomendados", styles)
    add_bullets(
        story,
        [
            "Captura de biometria.",
            "Detalhe do dia em Meus Pontos.",
            "Ajuste de batida.",
            "Ajuste de localizacao.",
        ],
        styles,
    )

    doc.build(story, onFirstPage=footer, onLaterPages=footer)


if __name__ == "__main__":
    build_pdf()
    print(PDF_PATH)
