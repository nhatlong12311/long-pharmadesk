/* PharmaCount: isolate large XLSX catalog parsing from the counting UI. */
"use strict";
self.onmessage = (event) => {
  try {
    self.postMessage({ type: "progress", message: "Đang đọc Excel trong luồng riêng..." });
    importScripts("./catalog.js?v=1", "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js");
    const { buffer, codes } = event.data;
    const normalize = (value) => String(value ?? "").normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d")
      .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const catalogCode = value => String(value ?? "").trim().toLowerCase();
    const sourceCodes = new Set(codes.map(catalogCode));
    const index = (row, aliases, partial = true) => {
      const values = row.map(normalize);
      let n = values.findIndex(v => aliases.some(a => v === a));
      if (partial && n < 0) n = values.findIndex(v => v && aliases.some(a => v.includes(a) && v.length < a.length + 15));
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
      // Inspect the full width of the header, then read only the columns we use.
      // Keep blank rows so the preview and the worksheet share row indices.
      const rows = XLSX.utils.sheet_to_json(sheet, {
        header: 1, raw: true, blankrows: true,
        range: { s: { r: 0, c: 0 }, e: { r: Math.min(r.e.r, 99), c: r.e.c } }
      });
      const codeCols = ["ma", "ma duoc", "ma thuoc", "ma hang", "ma san pham", "ma vat tu", "ma duoc vtyt hc", "ma hang hoa", "ma duoc pham"];
      const packCols = ["quy cach dong goi", "quy cach", "dong goi"];
      const nameCols = ["ten thuoc", "ten thuoc nong do ham luong", "ten thuoc ham luong", "ten duoc", "ten duoc vtyt hc", "ten hang", "ten biet duoc", "ten duoc pham", "ten hang hoa"];
      const ingredientCols = ["hoat chat", "ten hoat chat", "hoat chat chinh", "ten hoat chat chinh", "duoc chat", "ten duoc chat", "thanh phan hoat chat",
        "hoat chat inn", "ten hoat chat inn", "hoat chat ham luong", "ten hoat chat ham luong", "hoat chat nong do ham luong", "ten hoat chat nong do ham luong", "active ingredient", "inn"];
      const makerCols = ["hang san xuat", "nha san xuat", "ten nha san xuat", "ten hang san xuat", "co so san xuat", "ten co so san xuat",
        "hang sx", "nha sx", "ten hang sx", "ten nha sx", "co so sx", "ten co so sx", "hang sx thuoc", "hang san xuat nuoc san xuat", "nha san xuat nuoc san xuat", "manufacturer"];
      let header = -1;
      for (let i = 0; i < Math.min(100, rows.length); i++) {
        const line = rows[i];
        if (Array.isArray(line) && index(line, codeCols, false) >= 0 &&
            (index(line, packCols) >= 0 || index(line, nameCols, false) >= 0 ||
             index(line, ingredientCols, false) >= 0 || index(line, makerCols, false) >= 0)) {
          header = i; break;
        }
      }
      if (header < 0) continue;
      identifiedSheets++;
      const title = rows[header], codeColumn = index(title, codeCols, false),
        packColumn = index(title, packCols),
        nameColumn = index(title, nameCols, false),
        strengthColumn = index(title, ["ham luong", "nong do ham luong", "nong do"], false),
        ingredientColumn = index(title, ingredientCols, false),
        manufacturerColumn = index(title, makerCols, false),
        unitColumn = index(title, ["dvt", "don vi tinh", "don vi"]),
        factorColumn = index(title, ["he so quy doi", "vien hop", "so vien hop", "so don vi hop"]);
      const columns = [codeColumn, nameColumn, packColumn, strengthColumn, ingredientColumn,
        manufacturerColumn, unitColumn, factorColumn].filter(c => c >= 0);
      const letters = r.e.r < rows.length ? [] : columns.map(c => XLSX.utils.encode_col(c));
      for (let i = header + 1; i <= r.e.r; i++) {
        const line = i < rows.length ? rows[i] : [];
        if (i >= rows.length) {
          columns.forEach((c, j) => { line[c] = sheet[letters[j] + (i + 1)]?.v; });
        }
        if (!Array.isArray(line)) continue;
        const code = String(line[codeColumn] ?? "").trim();
        if (!code || (code === "2" && String(line[nameColumn]) === "3" && String(line[unitColumn]) === "9" && String(line[packColumn]) === "11")) continue;
        scanned++;
        if (!sourceCodes.has(catalogCode(code))) continue;
        const packText = String(line[packColumn] ?? "").trim();
        const {factor,blister} = inventoryCatalog.parsePack(packText,line[unitColumn],line[factorColumn]);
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
