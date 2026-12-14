"""Excel and PDF of any report: a title, a line under it and a table.

Every report describes its columns once (``Column``) and gets both files from the
same rows, so what is downloaded is always what the screen shows. The PDF leaves
out the long columns (``pdf=False``) to fit a landscape letter page.
"""
import io
from app.core.clock import local_today
from dataclasses import dataclass

from fastapi.responses import Response

XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


@dataclass
class Column:
    key: str
    label: str
    width: int = 15  # Excel characters; the PDF uses it as a proportion
    pdf: bool = True
    align: str = "L"  # L / C / R
    pdf_width: float | None = None  # proportion in the PDF (defaults to width)
    pdf_label: str | None = None  # a shorter heading for the PDF
    filter: bool = False  # the screen offers a filter by this column's values
    fmt: str = "text"  # text | money | pct | number

    def public(self) -> dict:
        return {"key": self.key, "label": self.label, "align": self.align,
                "filter": self.filter, "fmt": self.fmt}


def _text(value, fmt: str = "text") -> str:
    if value is None or value == "":
        return ""
    if fmt == "money" and isinstance(value, (int, float)):
        return f"${value:,.2f}"
    if fmt == "pct" and isinstance(value, (int, float)):
        return f"{value:g} %"
    return str(value)


_XLSX_FORMATS = {"money": '"$"#,##0.00', "pct": '0.0" %"'}


def table_xlsx(title: str, subtitle: str, columns: list[Column], rows: list[dict]) -> bytes:
    from openpyxl import Workbook
    from openpyxl.styles import Font

    wb = Workbook()
    ws = wb.active
    ws.title = title[:31].replace("/", "-") or "Reporte"
    ws.append([title])
    ws["A1"].font = Font(bold=True, size=13)
    ws.append([subtitle])
    ws.append([])
    ws.append([c.label for c in columns])
    for cell in ws[4]:
        cell.font = Font(bold=True)
    for row in rows:
        ws.append([row.get(c.key) if row.get(c.key) is not None else "" for c in columns])
    for i, col in enumerate(columns, start=1):
        if col.fmt in _XLSX_FORMATS:
            for (cell,) in ws.iter_rows(min_row=5, min_col=i, max_col=i):
                if isinstance(cell.value, (int, float)):
                    cell.number_format = _XLSX_FORMATS[col.fmt]
        ws.column_dimensions[ws.cell(row=4, column=i).column_letter].width = col.width
    ws.freeze_panes = "A5"
    buffer = io.BytesIO()
    wb.save(buffer)
    return buffer.getvalue()


def _latin1(s: str) -> str:
    # the PDF core fonts are latin-1: accents and ñ are there; a few typographic
    # characters are not
    s = s.replace("–", "-").replace("—", "-").replace("…", "...").replace("“", '"').replace("”", '"')
    return s.encode("latin-1", "replace").decode("latin-1")


def table_pdf(title: str, subtitle: str, columns: list[Column], rows: list[dict],
              institution: str = "") -> bytes:
    from fpdf import FPDF
    from fpdf.fonts import FontFace

    cols = [c for c in columns if c.pdf]
    pdf = FPDF(orientation="L", unit="mm", format="Letter")
    pdf.set_margins(10, 10, 10)
    pdf.set_auto_page_break(True, margin=12)
    pdf.alias_nb_pages()
    generated = local_today().strftime("%d/%m/%Y")

    def footer():
        pdf.set_y(-10)
        pdf.set_font("Helvetica", size=7)
        pdf.set_text_color(120)
        pdf.cell(0, 4, _latin1(f"{institution}  ·  Generado el {generated}"), align="L")
        pdf.set_x(10)
        pdf.cell(0, 4, f"Página {pdf.page_no()} de {{nb}}", align="R")
        pdf.set_text_color(0)

    pdf.footer = footer  # type: ignore[method-assign]
    pdf.add_page()
    if institution:
        pdf.set_font("Helvetica", size=9)
        pdf.set_text_color(90)
        pdf.cell(0, 5, _latin1(institution), new_x="LMARGIN", new_y="NEXT")
        pdf.set_text_color(0)
    pdf.set_font("Helvetica", "B", 14)
    pdf.multi_cell(0, 7, _latin1(title), new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", size=9)
    pdf.set_text_color(90)
    pdf.multi_cell(0, 5, _latin1(subtitle), new_x="LMARGIN", new_y="NEXT")
    pdf.set_text_color(0)
    pdf.ln(2)

    if not rows:
        pdf.set_font("Helvetica", "I", 10)
        pdf.cell(0, 8, "Sin alumnos con estos filtros.")
        return bytes(pdf.output())

    weights = [c.pdf_width or c.width for c in cols]
    usable = pdf.w - pdf.l_margin - pdf.r_margin
    widths = tuple(w * usable / sum(weights) for w in weights)
    pdf.set_font("Helvetica", size=7.5)
    heading = FontFace(emphasis="BOLD", fill_color=(235, 235, 235))
    with pdf.table(
        col_widths=widths,
        text_align=tuple("CENTER" if c.align == "C" else "RIGHT" if c.align == "R" else "LEFT"
                         for c in cols),
        headings_style=heading,
        line_height=4,
        repeat_headings=1,
        borders_layout="HORIZONTAL_LINES",
    ) as table:
        header = table.row()
        for c in cols:
            header.cell(_latin1(c.pdf_label or c.label))
        for row in rows:
            r = table.row()
            for c in cols:
                r.cell(_latin1(_text(row.get(c.key), c.fmt)))
    return bytes(pdf.output())


def file_response(content: bytes, kind: str, filename: str) -> Response:
    media = XLSX_TYPE if kind == "excel" else "application/pdf"
    ext = "xlsx" if kind == "excel" else "pdf"
    return Response(
        content, media_type=media,
        headers={"Content-Disposition": f'attachment; filename="{filename}.{ext}"'},
    )
