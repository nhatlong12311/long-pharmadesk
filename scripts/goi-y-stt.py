"""List candidate STTs for human review when the count template or master changes."""
import argparse
import csv
import re
import sys
import unicodedata
from collections import defaultdict

from openpyxl import load_workbook


def normalized(value):
    text = unicodedata.normalize("NFD", str(value or "").casefold().replace("đ", "d"))
    return " ".join(re.findall(r"[a-z0-9]+", "".join(c for c in text if not unicodedata.combining(c))))


def name_tokens(value):
    # A shared strength or dosage form alone is not evidence of a name match.
    ignore = {"vien", "ong", "lo", "tui", "chai", "tiem", "goi", "bom", "dung", "dich", "miu", "mcg"}
    return {t for t in normalized(value).split() if len(t) >= 3 and t.isalpha() and t not in ignore}


def records(path, sheet=None, max_col=None):
    book = load_workbook(path, read_only=True, data_only=True)
    try:
        worksheet = book[sheet] if sheet else book.worksheets[0]
        yield from worksheet.iter_rows(max_col=max_col, values_only=True)
    finally:
        book.close()


def after_header(rows, label):
    for row in rows:
        headers = [normalized(value) for value in row]
        if label in headers:
            return headers.index(label)
    raise ValueError("Thiếu tiêu đề " + label)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ["mau_kk", "danh_muc", "ton_kho"]:
        parser.add_argument(arg)
    args = parser.parse_args()
    stock = records(args.ton_kho)
    col = after_header(stock, "stt")
    present = {str(row[col]).strip().upper() for row in stock if row[col] and any(isinstance(n, (int, float)) for n in row)}
    master = records(args.danh_muc, max_col=16)
    after_header(master, "ma thong tu")
    candidates = defaultdict(set)
    for row in master:
        if not row[2] or not row[15] or str(row[2]).isdigit():
            continue
        name, strength, unit, code = (str(row[i] or "").strip() for i in (2, 5, 8, 15))
        for token in name_tokens(name):
            candidates[token].add((code.upper(), name, strength, unit))
    report = csv.writer(sys.stdout)
    report.writerow(["Tên trong mẫu", "STT ứng viên", "Tên dược", "Hàm lượng", "ĐVT", "Có trong file tồn"])
    template = records(args.mau_kk, "kiemke")
    col = after_header(template, "ten thuoc")
    for row in template:
        label = str(row[col] or "").strip()
        if not label:
            continue
        scores = defaultdict(int)
        for token in name_tokens(label):
            # Include short suffix variants for review, e.g. Noradrenalin / Noradrenaline.
            options = set(candidates.get(token, ()))
            if len(token) >= 6:
                for word in candidates:
                    if word.startswith(token) and len(word) - len(token) in (1, 2):
                        options.update(candidates[word])
            for item in options:
                scores[item] += 1
        best = max(scores.values(), default=0)
        matches = [item for item, score in scores.items() if score == best]
        for code, name, strength, unit in sorted(matches, key=lambda x: (x[0] not in present, x)):
            report.writerow([label, code, name, strength, unit, "Có" if code in present else "Không"])
        if not matches:
            report.writerow([label, "", "", "", "", "Cần tra tay"])


if __name__ == "__main__":
    main()
