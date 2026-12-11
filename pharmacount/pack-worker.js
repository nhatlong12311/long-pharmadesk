/* PharmaCount: isolate large XLSX catalog parsing from the counting UI. */
"use strict";
self.onmessage = (event) => {
  try {
    self.postMessage({ type: "progress", message: "Đang đọc Excel trong luồng riêng..." });
    importScripts("https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js");
    const { buffer, codes } = event.data;
    const normalize = (value) => String(value ?? "").normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d")
      .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const catalogCode = value => String(value ?? "").trim().toLowerCase();
    const sourceCodes = new Set(codes.map(catalogCode));
    const index = (row, aliases, partial = true) => {
      const values = row.map(normalize);
      let n = values.findIndex(v => aliases.some(a => v === a));
      if (partial && n < 0) n = values.findIndex(v => aliases.some(a => v.includes(a) && v.length < a.length + 15));
      return n;
    };
    const book = XLSX.read(buffer, { type: "array", cellDates: false, bookVBA: false });
    const result = [];
    let scanned = 0;
    let identifiedSheets = 0;
    for (let si = 0; si < book.SheetNames.length; si++) {
      const sheetName = book.SheetNames[si];
      const sheet = book.Sheets[sheetName];
      if (!sheet?.["!ref"]) continue;
      self.postMessage({ type: "progress", message: "Đang kiểm tra " + sheetName + " (" + (si + 1) + "/" + book.SheetNames.length + ")" });
      const r = XLSX.utils.decode_range(sheet["!ref"]);
      const rows = XLSX.utils.sheet_to_json(sheet, {
        header: 1, raw: true, defval: "", blankrows: false,
        range: { s: { r: 0, c: 0 }, e: { r: r.e.r, c: Math.min(r.e.c, 20) } }
      });
      const codeCols = ["ma", "ma duoc", "ma thuoc", "ma hang", "ma san pham", "ma vat tu"];
      const packCols = ["quy cach dong goi", "quy cach", "dong goi"];
      const nameCols = ["ten thuoc", "ten thuoc nong do ham luong", "ten duoc", "ten duoc vtyt hc", "ten hang"];
      let header = -1;
      for (let i = 0; i < Math.min(100, rows.length); i++) {
        const line = rows[i];
        if (Array.isArray(line) && index(line, codeCols) >= 0 && (index(line, packCols) >= 0 || index(line, nameCols) >= 0)) {
          header = i; break;
        }
      }
      if (header < 0) continue;
      identifiedSheets++;
      const title = rows[header], codeColumn = index(title, codeCols),
        packColumn = index(title, packCols),
        nameColumn = index(title, nameCols),
        strengthColumn = index(title, ["ham luong", "nong do ham luong", "nong do"]),
        ingredientColumn = index(title, ["hoat chat", "ten hoat chat", "hoat chat chinh", "ten hoat chat chinh", "duoc chat", "ten duoc chat", "thanh phan hoat chat", "active ingredient", "inn"], false),
        manufacturerColumn = index(title, ["hang san xuat", "nha san xuat", "ten nha san xuat", "ten hang san xuat", "co so san xuat", "hang sx", "nha sx", "hang sx thuoc", "manufacturer"], false),
        unitColumn = index(title, ["dvt", "don vi tinh", "don vi"]),
        factorColumn = index(title, ["he so quy doi", "vien hop", "so vien hop", "so don vi hop"]);
      for (let i = header + 1; i < rows.length; i++) {
        const line = rows[i];
        if (!Array.isArray(line)) continue;
        const code = String(line[codeColumn] ?? "").trim();
        if (!code) continue;
        scanned++;
        if (!sourceCodes.has(catalogCode(code))) continue;
        const packText = String(line[packColumn] ?? "").trim();
        const baseUnit = normalize(line[unitColumn]);
        let factor = 0;
        const explicit = factorColumn < 0 ? NaN : Number(line[factorColumn]);
        const hasExplicit = factorColumn >= 0 && String(line[factorColumn] ?? "").trim() !== "";
        if (hasExplicit) {
          if (Number.isSafeInteger(explicit) && explicit > 0 && explicit <= 100000000) factor = explicit;
        } else {
          const compact = normalize(packText);
          // Only complete, unit-compatible descriptions justify a conversion.
          // For example, "Hộp 2 chai x 100 viên" must not become two tablets.
          const product = compact.match(/^(?:hop\s*)?([1-9]\d*)\s*vi\s*x\s*([1-9]\d*)\s*vien$/);
          const direct = compact.match(/^(?:hop|thung)\s*([1-9]\d*)\s*(vien|lo|ong|chai|goi)$/);
          const candidate = product && baseUnit === "vien" ? Number(product[1]) * Number(product[2])
            : direct && direct[2] === baseUnit ? Number(direct[1]) : 0;
          if (Number.isSafeInteger(candidate) && candidate > 0 && candidate <= 100000000) factor = candidate;
        }
        const blisterMatch = normalize(packText).match(/^(?:hop )?(\d+) vi x (\d+) vien$/);
        const blister = blisterMatch && Number(blisterMatch[1]) * Number(blisterMatch[2]) === factor
          ? Number(blisterMatch[2]) : 0;
        result.push({
          code, name: String(line[nameColumn] ?? "").trim(),
          ingredient: String(line[ingredientColumn] ?? "").trim(),
          strength: strengthColumn === nameColumn ? "" : String(line[strengthColumn] ?? "").trim(),
          manufacturer: String(line[manufacturerColumn] ?? "").trim(),
          unit: String(line[unitColumn] ?? "").trim(),
          packText, factor, blister, sheet: sheetName, row: i + 1
        });
      }
    }
    self.postMessage({ type: "done", entries: result, scanned, identifiedSheets });
  } catch (error) {
    self.postMessage({ type: "error", message: String(error?.message || error) });
  }
};
