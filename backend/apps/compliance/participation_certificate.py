"""Certificate of Participation: a PDF made on request for a year in which a youth earned enough Activity Credits."""
import io

from reportlab.lib.colors import HexColor, white
from reportlab.lib.pagesizes import A4, landscape
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen import canvas

BLUE = HexColor('#0038a8')
GOLD = HexColor('#d99a00')
INK = HexColor('#1f2937')
MUTED = HexColor('#6b7280')


def number_for(user, year):
    return f'LYDO-PART-{year}-{user.pk:05d}'


def _fit(text, size, width, font='Helvetica-Bold', floor=16):
    while size > floor and stringWidth(text, font, size) > width:
        size -= 1
    return size


def build_pdf(user, year, credits):
    from apps.courses.models import CertificateSetting
    branding = CertificateSetting.get()
    name = (user.full_name or user.email).strip()
    w, h = landscape(A4)
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(w, h))
    c.setTitle(f'Certificate of Participation {year}')
    c.setAuthor(branding.organization_name)
    c.setFillColor(white)
    c.rect(0, 0, w, h, stroke=0, fill=1)
    c.setStrokeColor(BLUE)
    c.setLineWidth(8)
    c.rect(18, 18, w - 36, h - 36, stroke=1, fill=0)
    c.setStrokeColor(GOLD)
    c.setLineWidth(2)
    c.rect(30, 30, w - 60, h - 60, stroke=1, fill=0)

    c.setFillColor(MUTED)
    c.setFont('Helvetica', 12)
    c.drawCentredString(w / 2, h - 80, branding.organization_name.upper())
    c.setFillColor(BLUE)
    c.setFont('Helvetica-Bold', 34)
    c.drawCentredString(w / 2, h - 135, 'Certificate of Participation')
    c.setFillColor(MUTED)
    c.setFont('Helvetica', 14)
    c.drawCentredString(w / 2, h - 185, 'This certificate is proudly given to')
    c.setFillColor(INK)
    size = _fit(name, 40, w - 160)
    c.setFont('Helvetica-Bold', size)
    c.drawCentredString(w / 2, h - 245, name)
    c.setStrokeColor(GOLD)
    c.line(w / 2 - 200, h - 258, w / 2 + 200, h - 258)
    c.setFillColor(INK)
    c.setFont('Helvetica', 14)
    c.drawCentredString(w / 2, h - 292, f'for active participation in the youth programs of Lucena City in {year},')
    c.drawCentredString(w / 2, h - 314, f'earning {credits} Activity Credits through events, learning, polls and surveys.')

    signatories = branding.signatories()[:2]
    for i, s in enumerate(signatories):
        x = w * (0.3 if len(signatories) == 2 and i == 0 else 0.7 if len(signatories) == 2 else 0.5)
        c.setStrokeColor(INK)
        c.line(x - 110, 120, x + 110, 120)
        c.setFont('Helvetica-Bold', 12)
        c.drawCentredString(x, 104, s['name'])
        c.setFillColor(MUTED)
        c.setFont('Helvetica', 10)
        c.drawCentredString(x, 90, s['title'])
        c.setFillColor(INK)
    c.setFillColor(MUTED)
    c.setFont('Helvetica', 9)
    c.drawCentredString(w / 2, 52, f'Certificate No. {number_for(user, year)}  ·  {branding.footer_note}')
    c.showPage()
    c.save()
    return buf.getvalue()
