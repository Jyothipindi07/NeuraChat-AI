from flask import Flask, render_template, request, jsonify
from groq import Groq
from dotenv import load_dotenv
import os
import io
import csv

try:
    from PyPDF2 import PdfReader
except ImportError:
    PdfReader = None

try:
    from docx import Document
except ImportError:
    Document = None

try:
    from openpyxl import load_workbook
except ImportError:
    load_workbook = None

try:
    import xlrd
except ImportError:
    xlrd = None

load_dotenv()

app = Flask(__name__)

client = Groq(
    api_key=os.getenv("GROQ_API_KEY")
)


@app.route("/")
def home():
    return render_template("index.html")


def extract_text_from_pdf(file_stream):
    if PdfReader is None:
        return "[PDF parsing is unavailable because PyPDF2 is not installed.]"
    reader = PdfReader(file_stream)
    text = []
    for page in reader.pages:
        try:
            text.append(page.extract_text() or "")
        except Exception:
            continue
    return "\n\n".join([t for t in text if t])


def extract_text_from_docx(file_stream):
    if Document is None:
        return "[DOCX parsing is unavailable because python-docx is not installed.]"
    doc = Document(file_stream)
    paragraphs = [p.text for p in doc.paragraphs if p.text]
    return "\n\n".join(paragraphs)


def extract_text_from_csv(file_stream):
    file_stream.seek(0)
    text_stream = io.TextIOWrapper(file_stream, encoding='utf-8', errors='replace')
    reader = csv.reader(text_stream)
    rows = []
    for row in reader:
        rows.append(' | '.join(row))
    return "\n".join(rows)


def extract_text_from_excel(file_stream, filename):
    if load_workbook is None and xlrd is None:
        return "[Excel parsing is unavailable because openpyxl and xlrd are not installed.]"
    file_stream.seek(0)
    raw = file_stream.read()
    file_stream.seek(0)
    rows = []
    if filename.lower().endswith('.xls'):
        if xlrd is None:
            return "[XLS parsing is unavailable because xlrd is not installed.]"
        workbook = xlrd.open_workbook(file_contents=raw)
        for sheet in workbook.sheets():
            rows.append(f"Sheet: {sheet.name}")
            for r in range(min(sheet.nrows, 50)):
                row = [str(sheet.cell_value(r, c)) for c in range(min(sheet.ncols, 20))]
                rows.append(' | '.join(row))
    else:
        if load_workbook is None:
            return "[XLSX parsing is unavailable because openpyxl is not installed.]"
        workbook = load_workbook(filename=io.BytesIO(raw), data_only=True)
        for sheet in workbook.worksheets:
            rows.append(f"Sheet: {sheet.title}")
            for row in sheet.iter_rows(min_row=1, max_row=50, min_col=1, max_col=20, values_only=True):
                rows.append(' | '.join([str(cell) if cell is not None else '' for cell in row]))
    return "\n".join(rows)


def extract_text_from_text(file_stream):
    file_stream.seek(0)
    return file_stream.read().decode('utf-8', errors='replace')


def extract_uploaded_files_text(files):
    parts = []
    for file in files:
        filename = os.path.basename(file.filename or '')
        ext = os.path.splitext(filename)[1].lower()
        if ext in ['.py', '.java', '.cpp', '.c', '.html', '.css', '.js', '.json', '.txt', '.md']:
            parts.append(f"File: {filename}\n{extract_text_from_text(file.stream)}")
        elif ext == '.pdf':
            parts.append(f"File: {filename}\n{extract_text_from_pdf(file.stream)}")
        elif ext == '.docx':
            parts.append(f"File: {filename}\n{extract_text_from_docx(file.stream)}")
        elif ext == '.csv':
            parts.append(f"File: {filename}\n{extract_text_from_csv(file.stream)}")
        elif ext in ['.xlsx', '.xls']:
            parts.append(f"File: {filename}\n{extract_text_from_excel(file.stream, filename)}")
        elif ext in ['.png', '.jpg', '.jpeg', '.gif', '.webp']:
            parts.append(f"File: {filename}\n[Image file received. Describe image filename and use it as context if asked.]" )
        else:
            parts.append(f"File: {filename}\n[Unsupported file type: {ext}.]")
    return "\n\n".join(parts)


@app.route("/chat", methods=["POST"])
def chat():
    message = ''
    payload_content = ''
    file_context = ''

    if request.content_type and request.content_type.startswith('multipart/form-data'):
        message = request.form.get('message', '')
        files = request.files.getlist('files')
        file_context = extract_uploaded_files_text(files) if files else ''
        payload_content = message
        if file_context:
            payload_content += '\n\n' + file_context
    else:
        data = request.get_json(silent=True) or {}
        message = data.get('message', '')
        file_context = data.get('file_context', '')
        payload_content = message
        if file_context:
            payload_content += '\n\n' + file_context

    try:
        response = client.chat.completions.create(
            model="llama-3.3-70b-versatile",
            messages=[
                {
                    "role": "system",
                    "content": (
                        "You are NeuraChat AI, an AI developer assistant. "
                        "Review code, explain projects, find bugs, improve performance, summarize files, and answer questions about projects. "
                        "When recommending resources like YouTube videos, include direct public YouTube URLs whenever possible. "
                        "Do not refuse to provide YouTube links if a relevant public link is available."
                    )
                },
                {
                    "role": "user",
                    "content": payload_content
                }
            ],
            temperature=0.7,
            max_tokens=1024
        )

        reply = response.choices[0].message.content
        return jsonify({
            "reply": reply,
            "file_context": file_context
        })

    except Exception as e:
        return jsonify({
            "reply": str(e)
        })


if __name__ == "__main__":
    app.run(debug=True)