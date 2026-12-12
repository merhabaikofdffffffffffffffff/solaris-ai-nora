import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Workbook } from "@fortune-sheet/react";
import {
  FortuneExcelHelper,
  importToolBarItem,
  exportToolBarItem,
} from "@corbe30/fortune-excel";
import "@fortune-sheet/react/dist/index.css";

const STORAGE_KEY = "puterchat.fortune-sheet.v1";

function initialSheets() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (Array.isArray(value) && value.length) return value;
  } catch (_) {}
  return [{ name: "Sayfa1" }];
}

function makeSheetName(title, existing) {
  const base = String(title || "AI Tablosu")
    .replace(/[\\/?*:[\]]/g, "-")
    .trim()
    .slice(0, 31) || "AI Tablosu";
  const names = new Set(existing.map((sheet) => String(sheet.name || "")));
  if (!names.has(base)) return base;
  for (let suffix = 2; suffix < 1000; suffix += 1) {
    const tail = ` (${suffix})`;
    const candidate = `${base.slice(0, 31 - tail.length)}${tail}`;
    if (!names.has(candidate)) return candidate;
  }
  return `AI ${Date.now()}`.slice(0, 31);
}

function makeCell(value) {
  const cellValue = typeof value === "number" && Number.isFinite(value)
    ? value
    : String(value ?? "").slice(0, 4000);
  return {
    v: cellValue,
    m: cellValue,
    ct: { fa: "General", t: typeof cellValue === "number" ? "n" : "s" },
  };
}

function SheetApp() {
  const [sheets, setSheets] = useState(initialSheets);
  const [renderKey, setRenderKey] = useState(0);
  const sheetRef = useRef(null);
  const sheetsRef = useRef(sheets);
  sheetsRef.current = sheets;
  const customToolbarItems = useMemo(
    () => [importToolBarItem(), exportToolBarItem()],
    []
  );

  const persistSheets = useCallback((nextSheets) => {
    if (!Array.isArray(nextSheets) || !nextSheets.length) return;
    setSheets(nextSheets);
    sheetsRef.current = nextSheets;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(nextSheets));
      const label = document.getElementById("fortune-save-state");
      if (label) label.textContent = "Bu tarayıcıya kaydedildi";
    } catch (_) {
      const label = document.getElementById("fortune-save-state");
      if (label) label.textContent = "Tarayıcı alanı dolu; dışa aktarın";
    }
  }, []);

  const addGeneratedTable = useCallback((table) => {
    const headers = Array.isArray(table?.headers)
      ? table.headers.slice(0, 15).map((value) => String(value ?? "").slice(0, 160))
      : [];
    if (!headers.length) return false;
    const rows = Array.isArray(table.rows)
      ? table.rows.slice(0, 100).map((row) =>
          Array.from({ length: headers.length }, (_, index) =>
            Array.isArray(row) ? row[index] : ""
          )
        )
      : [];
    const allRows = [headers, ...rows];
    const celldata = allRows.flatMap((row, r) =>
      row.map((value, c) => ({ r, c, v: makeCell(value) }))
    );
    const current = sheetsRef.current;
    const sheet = {
      name: makeSheetName(table.title, current),
      id: `ai_${Date.now()}`,
      order: 0,
      row: Math.max(60, allRows.length),
      column: Math.max(26, headers.length),
      celldata,
    };
    const next = [sheet, ...current];
    persistSheets(next);
    setRenderKey((value) => value + 1);
    return true;
  }, [persistSheets]);

  useEffect(() => {
    window.fortuneSheetAddTable = addGeneratedTable;
    return () => {
      if (window.fortuneSheetAddTable === addGeneratedTable) {
        delete window.fortuneSheetAddTable;
      }
    };
  }, [addGeneratedTable]);

  return (
    <>
      <FortuneExcelHelper
        setKey={setRenderKey}
        setSheets={persistSheets}
        sheetRef={sheetRef}
        config={{
          import: { xlsx: true, csv: true },
          export: { xlsx: true, csv: true },
        }}
      />
      <Workbook
        key={renderKey}
        ref={sheetRef}
        data={sheets}
        lang="en"
        allowEdit
        showToolbar
        showFormulaBar
        showSheetTabs
        onChange={persistSheets}
        customToolbarItems={customToolbarItems}
        style={{ width: "100%", height: "100%" }}
      />
    </>
  );
}

let mounted = false;
function announceMounted() {
  window.setTimeout(() => window.dispatchEvent(new Event("fortune-sheet-mounted")), 250);
}

function mountSheet() {
  if (mounted) {
    window.dispatchEvent(new Event("resize"));
    announceMounted();
    return;
  }
  const host = document.getElementById("fortune-sheet-root");
  if (!host) return;
  mounted = true;
  document.getElementById("fortune-new-book")?.addEventListener("click", () => {
    if (!window.confirm("Yeni kitap oluşturulsun mu? Bu tarayıcıda kaydedilmiş tablo silinir.")) return;
    localStorage.removeItem(STORAGE_KEY);
    window.location.reload();
  });
  createRoot(host).render(<SheetApp />);
  requestAnimationFrame(() => {
    window.dispatchEvent(new Event("resize"));
    announceMounted();
  });
}

window.addEventListener("fortune-sheet-activate", mountSheet);
if (document.getElementById("view-sheet")?.classList.contains("on")) mountSheet();
