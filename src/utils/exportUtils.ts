import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatRupiah, formatTanggalId } from '../shared/accounting';
import type { AppSettings, ExpenseRecord, ReceiptRecord } from '../shared/types';
import { getThemePalette } from './themeUtils';

export interface ExportTableConfig {
  filenameBase: string;
  judulLaporan: string;
  periodeLabel: string;
  petugasPenyusun: string;
  petugasJabatan?: string;
  settings: AppSettings;
  columns: string[];
  rows: Array<Array<string | number>>;
  ringkasan?: Array<{ label: string; value: string }>;
  includeSignatureBlock?: boolean;
}

export async function exportToExcel(config: ExportTableConfig): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Sistem Keuangan Bendahara Pondok Pesantren Nurul Hidayah Alkhodijiyyah';
  workbook.created = new Date();

  const palette = getThemePalette(config.settings.warnaUtama);
  const sheet = workbook.addWorksheet('Laporan Keuangan');

  // Kop Surat
  sheet.addRow([config.settings.namaPondok.toUpperCase()]);
  sheet.addRow([config.settings.alamatPondok]);
  sheet.addRow([config.judulLaporan]);
  sheet.addRow([
    `Periode: ${config.periodeLabel}  |  Dicetak: ${formatTanggalId(new Date().toISOString().slice(0, 10))}  |  Penyusun: ${config.petugasPenyusun}`,
  ]);
  sheet.addRow([]);

  sheet.getRow(1).font = { bold: true, size: 13 };
  sheet.getRow(3).font = { bold: true, size: 11 };

  if (config.ringkasan && config.ringkasan.length > 0) {
    for (const item of config.ringkasan) {
      const r = sheet.addRow([item.label, item.value]);
      r.getCell(1).font = { bold: true };
    }
    sheet.addRow([]);
  }

  const headerRow = sheet.addRow(config.columns);
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: palette.excelArgb },
    };
    cell.alignment = { vertical: 'middle', wrapText: true };
    cell.border = {
      top: { style: 'thin' },
      left: { style: 'thin' },
      bottom: { style: 'thin' },
      right: { style: 'thin' },
    };
  });

  for (const rowData of config.rows) {
    const r = sheet.addRow(rowData);
    r.eachCell((cell) => {
      cell.alignment = { vertical: 'top', wrapText: true };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
    });
  }

  if (config.includeSignatureBlock !== false) {
    const colRightIdx = Math.max(4, config.columns.length);
    const sigRow1 = new Array(colRightIdx).fill('');
    sigRow1[0] = 'Mengetahui,';
    sigRow1[colRightIdx - 1] = 'Disusun Oleh,';
    const sigRow2 = new Array(colRightIdx).fill('');
    sigRow2[0] = config.settings.namaPengasuh;
    sigRow2[colRightIdx - 1] = config.petugasPenyusun;
    const sigRow3 = new Array(colRightIdx).fill('');
    sigRow3[0] = 'Pengasuh Pondok Pesantren';
    sigRow3[colRightIdx - 1] = config.petugasJabatan || config.settings.infoBendahara || 'Bendahara Pondok Pesantren';

    sheet.addRow([]);
    sheet.addRow([]);
    sheet.addRow(sigRow1);
    sheet.addRow(sigRow2).font = { bold: true };
    sheet.addRow(sigRow3);
  }

  sheet.columns.forEach((col) => {
    let maxLen = 14;
    col.eachCell?.({ includeEmpty: false }, (cell) => {
      const val = String(cell.value ?? '');
      if (val.length + 3 > maxLen) {
        maxLen = Math.min(44, val.length + 3);
      }
    });
    col.width = maxLen;
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${config.filenameBase}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function tryDrawPdfLogo(doc: jsPDF, logoDataUrl: string | null | undefined, x: number, y: number, size: number): void {
  if (!logoDataUrl) return;
  try {
    if (logoDataUrl.startsWith('data:image/png')) {
      doc.addImage(logoDataUrl, 'PNG', x, y, size, size);
    } else if (logoDataUrl.startsWith('data:image/jpeg') || logoDataUrl.startsWith('data:image/jpg')) {
      doc.addImage(logoDataUrl, 'JPEG', x, y, size, size);
    } else if (logoDataUrl.startsWith('data:image/webp')) {
      doc.addImage(logoDataUrl, 'WEBP', x, y, size, size);
    }
  } catch {
    // Abaikan format logo yang tidak didukung secara aman
  }
}

function sanitizePdfText(value: string | number | null | undefined): string {
  const raw = String(value ?? '');
  // Ganti panah atau simbol non-WinAnsi agar Helvetica jsPDF tidak menampilkan karakter rusak
  return raw
    .replace(/→/g, '->')
    .replace(/←/g, '<-')
    .replace(/—/g, '-')
    .replace(/–/g, '-')
    .replace(/·/g, '|')
    .replace(/×/g, 'x')
    .replace(/[^\u0020-\u00FF\n]/g, '')
    .trim();
}

function isNumericColumnHeader(header: string): boolean {
  const lower = header.toLowerCase();
  return (
    lower.includes('nominal') ||
    lower.includes('jumlah') ||
    lower.includes('saldo') ||
    lower.includes('debit') ||
    lower.includes('kredit') ||
    lower.includes('penerimaan') ||
    lower.includes('pengeluaran') ||
    lower.includes('setoran') ||
    lower.includes('selisih') ||
    lower.includes('terbayar') ||
    lower.includes('sisa') ||
    lower.includes('anggaran') ||
    lower.includes('dana masuk') ||
    lower.includes('dana keluar') ||
    lower.includes('porsi') ||
    lower.includes('%') ||
    lower === 'no'
  );
}

export function exportToPdf(config: ExportTableConfig): void {
  const isWide = config.columns.length > 6;
  const doc = new jsPDF({
    orientation: isWide ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const palette = getThemePalette(config.settings.warnaUtama);
  const [accentR, accentG, accentB] = palette.pdfRgb;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;
  const printDateLabel = formatTanggalId(new Date().toISOString().slice(0, 10));
  const docRefCode = `DOC-${config.filenameBase.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 22)}`;

  // 1. KOP SURAT LEMBAGA RESMI (DENGAN GARIS GANDA FORMAL)
  tryDrawPdfLogo(doc, config.settings.logoDataUrl, marginX, 9, 15);
  const textCenterX = config.settings.logoDataUrl ? pageWidth / 2 + 4 : pageWidth / 2;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(accentR, accentG, accentB);
  doc.text('LEMBAGA KEUANGAN & BENDAHARA RESMI', textCenterX, 11.5, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text(sanitizePdfText(config.settings.namaPondok.toUpperCase()), textCenterX, 16.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(71, 85, 105);
  const addrLines = doc.splitTextToSize(sanitizePdfText(config.settings.alamatPondok), contentWidth - 36);
  doc.text(addrLines, textCenterX, 21, { align: 'center' });

  const headerBottomY = Math.max(26.5, 21 + addrLines.length * 3.8 + 1.5);
  doc.setDrawColor(accentR, accentG, accentB);
  doc.setLineWidth(0.85);
  doc.line(marginX, headerBottomY, pageWidth - marginX, headerBottomY);
  doc.setLineWidth(0.25);
  doc.line(marginX, headerBottomY + 1.1, pageWidth - marginX, headerBottomY + 1.1);

  // 2. KOTAK METADATA DOKUMEN FORMAL
  let cursorY = headerBottomY + 5.5;
  const metaBoxHeight = 19;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.rect(marginX, cursorY, contentWidth, metaBoxHeight, 'FD');

  // Strip aksen kiri pada kotak judul
  doc.setFillColor(accentR, accentG, accentB);
  doc.rect(marginX, cursorY, 1.8, metaBoxHeight, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  const titleText = sanitizePdfText(config.judulLaporan.toUpperCase());
  const titleLines = doc.splitTextToSize(titleText, contentWidth * 0.62);
  doc.text(titleLines.slice(0, 2), marginX + 5, cursorY + 6.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Periode Pelaporan : ${sanitizePdfText(config.periodeLabel)}`,
    marginX + 5,
    cursorY + 14.5
  );

  const rightMetaX = marginX + contentWidth - 4;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(51, 65, 85);
  doc.text(`No. Ref : ${docRefCode}`, rightMetaX, cursorY + 6, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.text(`Tanggal Cetak : ${printDateLabel}`, rightMetaX, cursorY + 10.5, { align: 'right' });
  doc.text(`Penyusun : ${sanitizePdfText(config.petugasPenyusun)}`, rightMetaX, cursorY + 15, { align: 'right' });

  cursorY += metaBoxHeight + 4.5;

  // 3. RINGKASAN EKSEKUTIF BERBINGKAI (2 KOLOM RAPI)
  if (config.ringkasan && config.ringkasan.length > 0) {
    const items = config.ringkasan;
    const cols = items.length > 1 ? 2 : 1;
    const colW = (contentWidth - (cols === 2 ? 4 : 0)) / cols;
    const rowCount = Math.ceil(items.length / cols);
    const cellH = 11;

    for (let r = 0; r < rowCount; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const idx = r * cols + c;
        if (idx >= items.length) continue;
        const item = items[idx];
        const bx = marginX + c * (colW + 4);
        const by = cursorY + r * (cellH + 2);

        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.25);
        doc.rect(bx, by, colW, cellH, 'FD');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.2);
        doc.setTextColor(100, 116, 139);
        doc.text(sanitizePdfText(item.label).toUpperCase(), bx + 3, by + 4.2);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.2);
        doc.setTextColor(15, 23, 42);
        const valText = sanitizePdfText(item.value);
        doc.text(doc.splitTextToSize(valText, colW - 6)[0] || '-', bx + 3, by + 8.8);
      }
    }
    cursorY += rowCount * (cellH + 2) + 3.5;
  }

  // 4. TABEL DATA FORMAL DENGAN PERATAAN ANGKA OTOMATIS
  const columnStyles: Record<number, { halign?: 'left' | 'center' | 'right' }> = {};
  config.columns.forEach((colName, idx) => {
    const firstNonEmpty = config.rows.find((row) => String(row[idx] ?? '').trim() !== '');
    const sample = String(firstNonEmpty?.[idx] ?? '');
    if (colName.trim().toLowerCase() === 'no') {
      columnStyles[idx] = { halign: 'center' };
    } else if (
      isNumericColumnHeader(colName) ||
      /^-?Rp[\d.,]+$/.test(sample.trim()) ||
      /^\d+([.,]\d+)?%$/.test(sample.trim())
    ) {
      columnStyles[idx] = { halign: 'right' };
    } else {
      columnStyles[idx] = { halign: 'left' };
    }
  });

  autoTable(doc, {
    startY: cursorY,
    head: [config.columns.map((c) => sanitizePdfText(c))],
    body: config.rows.map((r) => r.map((c) => sanitizePdfText(c))),
    showHead: 'everyPage',
    styles: {
      font: 'helvetica',
      fontSize: 7.8,
      cellPadding: { top: 2.4, right: 2.6, bottom: 2.4, left: 2.6 },
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.15,
      overflow: 'linebreak',
      valign: 'middle',
    },
    headStyles: {
      fillColor: [accentR, accentG, accentB],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8,
      halign: 'left',
    },
    columnStyles,
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    margin: { left: marginX, right: marginX, bottom: 19 },
    didParseCell: (data) => {
      if (data.section === 'head') {
        const colStyle = columnStyles[data.column.index];
        if (colStyle?.halign) {
          data.cell.styles.halign = colStyle.halign;
        }
      }
    },
  });

  // 5. BLOK PENGESAHAN RESMI (DUA KOLOM DENGAN GARIS TANDA TANGAN)
  if (config.includeSignatureBlock !== false) {
    const finalY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || cursorY) + 10;
    const needsNewPage = finalY + 38 > pageHeight - 16;
    const sigY = needsNewPage ? 22 : finalY;
    if (needsNewPage) {
      doc.addPage();
    }

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(marginX, sigY - 3, pageWidth - marginX, sigY - 3);

    const leftCenter = marginX + 34;
    const rightCenter = pageWidth - marginX - 38;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text('Mengetahui / Mengesahkan,', leftCenter, sigY + 2, { align: 'center' });
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text('Pengasuh Pondok Pesantren', leftCenter, sigY + 6.5, { align: 'center' });

    doc.setDrawColor(148, 163, 184);
    doc.line(leftCenter - 28, sigY + 24, leftCenter + 28, sigY + 24);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.text(sanitizePdfText(config.settings.namaPengasuh), leftCenter, sigY + 28.5, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(`Dikeluarkan pada ${printDateLabel}`, rightCenter, sigY + 2, { align: 'center' });
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(
      sanitizePdfText(config.petugasJabatan || config.settings.infoBendahara || 'Bendahara Pondok Pesantren'),
      rightCenter,
      sigY + 6.5,
      { align: 'center' }
    );

    doc.setDrawColor(148, 163, 184);
    doc.line(rightCenter - 28, sigY + 24, rightCenter + 28, sigY + 24);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.text(sanitizePdfText(config.petugasPenyusun), rightCenter, sigY + 28.5, { align: 'center' });
  }

  // 6. FOOTER FORMAL SETIAP HALAMAN
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.line(marginX, pageHeight - 13, pageWidth - marginX, pageHeight - 13);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Dokumen Resmi Pembukuan | ${sanitizePdfText(config.settings.namaPondok)}`,
      marginX,
      pageHeight - 8.5
    );
    doc.text(`Halaman ${i} dari ${pageCount}`, pageWidth - marginX, pageHeight - 8.5, { align: 'right' });
  }

  doc.save(`${config.filenameBase}.pdf`);
}

export function exportReceiptPdf(receipt: ReceiptRecord, settings: AppSettings): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a5' });
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  const palette = getThemePalette(settings.warnaUtama);
  const [accentR, accentG, accentB] = palette.pdfRgb;

  // Bingkai ganda formal
  doc.setDrawColor(accentR, accentG, accentB);
  doc.setLineWidth(0.75);
  doc.rect(7, 7, w - 14, h - 14);
  doc.setLineWidth(0.2);
  doc.rect(8.5, 8.5, w - 17, h - 17);

  tryDrawPdfLogo(doc, settings.logoDataUrl, 13, 11, 13);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.setTextColor(15, 23, 42);
  doc.text(sanitizePdfText(settings.namaPondok.toUpperCase()), w / 2, 16.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(71, 85, 105);
  doc.text(sanitizePdfText(settings.alamatPondok), w / 2, 21.5, { align: 'center' });

  doc.setDrawColor(accentR, accentG, accentB);
  doc.setLineWidth(0.6);
  doc.line(13, 25, w - 13, 25);
  doc.setLineWidth(0.2);
  doc.line(13, 26, w - 13, 26);

  // Header Voucher
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.rect(13, 29, w - 26, 9, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(accentR, accentG, accentB);
  doc.text('KUITANSI RESMI PENERIMAAN DANA', 17, 35);
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(`No: ${sanitizePdfText(receipt.nomorTransaksi)}`, w - 17, 35, { align: 'right' });

  const fields: Array<[string, string]> = [
    ['Tanggal Penerimaan', formatTanggalId(receipt.tanggal)],
    ['Telah Terima Dari', receipt.namaPembayar],
    ['Jenis Penerimaan', receipt.jenisPenerimaan],
    ['Periode Pembayaran', receipt.periodePembayaran],
    ['Keterangan', receipt.keterangan],
    [
      'Metode & Akun',
      `${receipt.metodePembayaran === 'TRANSFER' ? 'Transfer Bank' : 'Tunai'} -> ${receipt.tujuanAkun === 'KAS' ? 'Kas Tunai' : 'Rekening Bank'}`,
    ],
    [
      'Status Pembukuan',
      receipt.isLocked ? 'Tercatat & Terkunci Permanen (Uang Masuk Resmi)' : 'Tercatat Resmi dalam Pembukuan',
    ],
  ];

  let y = 45;
  doc.setFontSize(8.8);
  const maxValWidth = w - 82;
  for (const [label, val] of fields) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(71, 85, 105);
    doc.text(label, 15, y);
    doc.text(':', 58, y);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    const wrapped = doc.splitTextToSize(sanitizePdfText(val) || '-', maxValWidth).slice(0, 2);
    doc.text(wrapped, 62, y);
    y += Math.max(6, wrapped.length * 4.2 + 1.4);
  }

  const boxY = Math.max(102, Math.min(110, y + 2));
  doc.setFillColor(240, 253, 250);
  doc.setDrawColor(accentR, accentG, accentB);
  doc.setLineWidth(0.5);
  doc.rect(15, boxY, 92, 17, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('JUMLAH DITERIMA', 19, boxY + 5.2);
  doc.setFontSize(12.5);
  doc.setTextColor(accentR, accentG, accentB);
  doc.text(formatRupiah(receipt.nominal), 19, boxY + 12.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  doc.setTextColor(15, 23, 42);
  doc.text('Petugas Pencatat,', 136, boxY + 3, { align: 'center' });
  doc.line(115, boxY + 18, 157, boxY + 18);
  doc.setFont('helvetica', 'bold');
  doc.text(sanitizePdfText(receipt.petugasNama), 136, boxY + 22, { align: 'center' });

  const approverName = receipt.lockedBy || receipt.verifiedBy;
  if (approverName) {
    doc.setFont('helvetica', 'normal');
    doc.text(receipt.isLocked ? 'Pengunci / Pemeriksa,' : 'Pemeriksa / Bendahara,', 180, boxY + 3, { align: 'center' });
    doc.line(161, boxY + 18, 199, boxY + 18);
    doc.setFont('helvetica', 'bold');
    doc.text(sanitizePdfText(approverName), 180, boxY + 22, { align: 'center' });
  }

  doc.save(`Kuitansi-${receipt.nomorTransaksi}.pdf`);
}

export function exportExpensePdf(expense: ExpenseRecord, settings: AppSettings): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a5' });
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  const palette = getThemePalette(settings.warnaUtama);
  const [accentR, accentG, accentB] = palette.pdfRgb;

  doc.setDrawColor(accentR, accentG, accentB);
  doc.setLineWidth(0.75);
  doc.rect(7, 7, w - 14, h - 14);
  doc.setLineWidth(0.2);
  doc.rect(8.5, 8.5, w - 17, h - 17);

  tryDrawPdfLogo(doc, settings.logoDataUrl, 13, 11, 13);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.setTextColor(15, 23, 42);
  doc.text(sanitizePdfText(settings.namaPondok.toUpperCase()), w / 2, 16.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(71, 85, 105);
  doc.text(sanitizePdfText(settings.alamatPondok), w / 2, 21.5, { align: 'center' });

  doc.setDrawColor(accentR, accentG, accentB);
  doc.setLineWidth(0.6);
  doc.line(13, 25, w - 13, 25);
  doc.setLineWidth(0.2);
  doc.line(13, 26, w - 13, 26);

  doc.setFillColor(255, 241, 242);
  doc.setDrawColor(225, 29, 72);
  doc.rect(13, 29, w - 26, 9, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(190, 18, 60);
  doc.text('VOUCHER BUKTI PENGELUARAN DANA', 17, 35);
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(`No: ${sanitizePdfText(expense.nomorTransaksi)}`, w - 17, 35, { align: 'right' });

  const fields: Array<[string, string]> = [
    ['Tanggal Pengeluaran', formatTanggalId(expense.tanggal)],
    ['Kategori Pengeluaran', expense.kategori],
    ['Diserahkan Kepada', expense.penerimaDana],
    ['Uraian Pengeluaran', expense.uraian],
    ['Sumber Dana', expense.sumberDana === 'KAS' ? 'Kas Tunai Pondok' : 'Rekening Bank Pondok'],
    [
      'Status Pembukuan',
      expense.isLocked ? 'Tercatat & Terkunci Permanen dalam Buku Kas' : 'Tercatat Resmi dalam Buku Kas',
    ],
  ];

  let y = 45.5;
  doc.setFontSize(8.8);
  const maxValWidth = w - 82;
  for (const [label, val] of fields) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(71, 85, 105);
    doc.text(label, 15, y);
    doc.text(':', 58, y);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    const wrapped = doc.splitTextToSize(sanitizePdfText(val) || '-', maxValWidth).slice(0, 2);
    doc.text(wrapped, 62, y);
    y += Math.max(6.4, wrapped.length * 4.3 + 1.5);
  }

  const boxY = Math.max(102, Math.min(110, y + 2));
  doc.setFillColor(255, 241, 242);
  doc.setDrawColor(190, 18, 60);
  doc.setLineWidth(0.5);
  doc.rect(15, boxY, 92, 17, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('JUMLAH DIKELUARKAN', 19, boxY + 5.2);
  doc.setFontSize(12.5);
  doc.setTextColor(190, 18, 60);
  doc.text(formatRupiah(expense.nominal), 19, boxY + 12.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  doc.setTextColor(15, 23, 42);
  doc.text('Petugas Pencatat,', 136, boxY + 3, { align: 'center' });
  doc.line(115, boxY + 18, 157, boxY + 18);
  doc.setFont('helvetica', 'bold');
  doc.text(sanitizePdfText(expense.petugasNama), 136, boxY + 22, { align: 'center' });

  const approverName = expense.lockedBy || expense.verifiedBy;
  if (approverName) {
    doc.setFont('helvetica', 'normal');
    doc.text(expense.isLocked ? 'Pengunci / Pemeriksa,' : 'Penerima / Pemeriksa,', 180, boxY + 3, { align: 'center' });
    doc.line(161, boxY + 18, 199, boxY + 18);
    doc.setFont('helvetica', 'bold');
    doc.text(sanitizePdfText(approverName), 180, boxY + 22, { align: 'center' });
  }

  doc.save(`Bukti-Pengeluaran-${expense.nomorTransaksi}.pdf`);
}

