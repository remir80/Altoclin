import PDFDocument from 'pdfkit';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DocumentPageConfig, DocumentSignatureDTO } from '../../../../packages/shared/src/index.ts';

export interface PdfClinicBranding {
  fantasyName: string;
  corporateName: string;
  cnpj: string;
  address: string;
  phone: string;
  email: string;
  logoUrl?: string | null;
}

export interface GenerateDocumentPdfInput {
  title: string;
  categoryLabel: string;
  specialty: string;
  clinic: PdfClinicBranding;
  headerHtml: string;
  bodyHtml: string;
  footerHtml: string;
  pageConfig: DocumentPageConfig;
  professionalName?: string | null;
  professionalCouncil?: string | null;
  verificationCode: string;
  documentHashSha256: string;
  signatures: DocumentSignatureDTO[];
  issuedAtIso: string;
}

const MM_TO_PT = 72 / 25.4;

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&apos;/gi, "'");
}

export function stripHtmlToPlainText(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<\s*br\s*\/?>/gi, '\n')
      .replace(/<\/(p|h1|h2|h3|h4|li|tr|div)>/gi, '\n')
      .replace(/<li[^>]*>/gi, '• ')
      .replace(/<(td|th)[^>]*>/gi, ' | ')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

type PdfBlock =
  | { type: 'h1' | 'h2' | 'h3'; text: string }
  | { type: 'p'; text: string }
  | { type: 'ul_item' | 'ol_item'; index: number; text: string }
  | { type: 'hr' }
  | { type: 'table'; rows: Array<{ isHeader: boolean; cells: string[] }> };

function parseHtmlBlocks(html: string): PdfBlock[] {
  const blocks: PdfBlock[] = [];
  const normalized = html
    .replace(/\r\n/g, '\n')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');

  const blockRegex =
    /<(h1|h2|h3|p|ul|ol|table|hr)\b[^>]*>([\s\S]*?)<\/\1>|<hr\s*\/?>/gi;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  const pushLooseText = (raw: string) => {
    const plain = stripHtmlToPlainText(raw);
    if (!plain) return;
    for (const line of plain.split(/\n+/)) {
      const clean = line.trim();
      if (clean) blocks.push({ type: 'p', text: clean });
    }
  };

  while ((match = blockRegex.exec(normalized)) !== null) {
    if (match.index > lastIndex) {
      pushLooseText(normalized.slice(lastIndex, match.index));
    }
    lastIndex = blockRegex.lastIndex;

    const tag = (match[1] || 'hr').toLowerCase();
    const inner = match[2] || '';

    if (tag === 'hr') {
      blocks.push({ type: 'hr' });
    } else if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
      const text = stripHtmlToPlainText(inner);
      if (text) blocks.push({ type: tag, text });
    } else if (tag === 'p') {
      const text = stripHtmlToPlainText(inner);
      if (text) blocks.push({ type: 'p', text });
    } else if (tag === 'ul' || tag === 'ol') {
      const liRegex = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
      let idx = 1;
      let liMatch: RegExpExecArray | null;
      while ((liMatch = liRegex.exec(inner)) !== null) {
        const text = stripHtmlToPlainText(liMatch[1]).replace(/^•\s*/, '');
        if (text) {
          blocks.push({ type: tag === 'ul' ? 'ul_item' : 'ol_item', index: idx++, text });
        }
      }
    } else if (tag === 'table') {
      const rows: Array<{ isHeader: boolean; cells: string[] }> = [];
      const trRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
      let trMatch: RegExpExecArray | null;
      while ((trMatch = trRegex.exec(inner)) !== null) {
        const rowHtml = trMatch[1];
        const isHeader = /<th\b/i.test(rowHtml);
        const cells: string[] = [];
        const cellRegex = /<(th|td)\b[^>]*>([\s\S]*?)<\/\1>/gi;
        let cellMatch: RegExpExecArray | null;
        while ((cellMatch = cellRegex.exec(rowHtml)) !== null) {
          cells.push(stripHtmlToPlainText(cellMatch[2]));
        }
        if (cells.length > 0) rows.push({ isHeader, cells });
      }
      if (rows.length > 0) blocks.push({ type: 'table', rows });
    }
  }

  if (lastIndex < normalized.length) {
    pushLooseText(normalized.slice(lastIndex));
  }

  return blocks;
}

function tryLoadLogoBuffer(logoUrl?: string | null): Buffer | null {
  if (!logoUrl) return null;
  try {
    const dataMatch = /^data:image\/(png|jpeg|jpg);base64,(.+)$/i.exec(logoUrl.trim());
    if (dataMatch) {
      return Buffer.from(dataMatch[2], 'base64');
    }
    if (logoUrl.startsWith('/assets/') || logoUrl.startsWith('/src/assets/')) {
      const rel = logoUrl.replace(/^\/+/, '');
      const candidates = [
        path.resolve(process.cwd(), 'public', rel),
        path.resolve(process.cwd(), rel),
      ];
      for (const candidate of candidates) {
        if (fs.existsSync(candidate) && /\.(png|jpe?g)$/i.test(candidate)) {
          return fs.readFileSync(candidate);
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

export async function generateDocumentPdf(
  input: GenerateDocumentPdfInput
): Promise<{ buffer: Buffer; pdfSha256: string }> {
  const { pageConfig } = input;
  const marginTop = Math.round(pageConfig.marginTopMm * MM_TO_PT);
  const marginRight = Math.round(pageConfig.marginRightMm * MM_TO_PT);
  const marginBottom = Math.round(pageConfig.marginBottomMm * MM_TO_PT);
  const marginLeft = Math.round(pageConfig.marginLeftMm * MM_TO_PT);

  const regularFont = pageConfig.fontFamily === 'SERIF' ? 'Times-Roman' : 'Helvetica';
  const boldFont = pageConfig.fontFamily === 'SERIF' ? 'Times-Bold' : 'Helvetica-Bold';
  const baseFontSize = pageConfig.fontSizePt || 11;

  const doc = new PDFDocument({
    size: pageConfig.pageSize,
    layout: pageConfig.orientation === 'LANDSCAPE' ? 'landscape' : 'portrait',
    margins: {
      top: marginTop,
      right: marginRight,
      bottom: marginBottom,
      left: marginLeft,
    },
    info: {
      Title: input.title,
      Author: input.professionalName || input.clinic.fantasyName,
      Subject: `${input.categoryLabel} - ${input.specialty}`,
      Creator: 'GestorClin Biblioteca Documental',
    },
  });

  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));

  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (err) => reject(err));
  });

  const contentWidth = doc.page.width - marginLeft - marginRight;

  // Header & Clinic Logo
  if (pageConfig.showClinicHeader) {
    const startY = doc.y;
    let textX = marginLeft;
    const logoBuf = pageConfig.showClinicLogo ? tryLoadLogoBuffer(input.clinic.logoUrl) : null;
    if (logoBuf) {
      try {
        doc.image(logoBuf, marginLeft, startY, { fit: [44, 44] });
        textX = marginLeft + 54;
      } catch {
        textX = marginLeft;
      }
    }

    doc.font(boldFont).fontSize(12).fillColor('#134E52').text(input.clinic.fantasyName, textX, startY, {
      width: contentWidth - (textX - marginLeft),
    });
    doc
      .font(regularFont)
      .fontSize(8.5)
      .fillColor('#5B6962')
      .text(
        `${input.clinic.corporateName} · CNPJ ${input.clinic.cnpj}\n${input.clinic.address} · Tel.: ${input.clinic.phone}`,
        textX,
        doc.y + 2,
        { width: contentWidth - (textX - marginLeft) }
      );

    if (input.headerHtml.trim()) {
      const headerPlain = stripHtmlToPlainText(input.headerHtml);
      if (headerPlain && !headerPlain.includes(input.clinic.fantasyName)) {
        doc.moveDown(0.3);
        doc.font(regularFont).fontSize(8.5).fillColor('#5B6962').text(headerPlain, marginLeft, doc.y, {
          width: contentWidth,
        });
      }
    }

    const headerBottom = Math.max(doc.y, logoBuf ? startY + 48 : doc.y) + 6;
    doc
      .strokeColor('#D4E0DA')
      .lineWidth(0.8)
      .moveTo(marginLeft, headerBottom)
      .lineTo(marginLeft + contentWidth, headerBottom)
      .stroke();
    doc.y = headerBottom + 12;
  }

  // Meta Line
  doc
    .font(boldFont)
    .fontSize(8.5)
    .fillColor('#388D72')
    .text(`${input.categoryLabel.toUpperCase()} · ${input.specialty.toUpperCase()}`, marginLeft, doc.y, {
      width: contentWidth,
    });
  doc.moveDown(0.35);

  // Body Blocks
  const blocks = parseHtmlBlocks(input.bodyHtml);
  for (const block of blocks) {
    if (doc.y > doc.page.height - marginBottom - 60) {
      doc.addPage();
    }
    if (block.type === 'hr') {
      const y = doc.y + 4;
      doc.strokeColor('#E3EAE6').lineWidth(0.6).moveTo(marginLeft, y).lineTo(marginLeft + contentWidth, y).stroke();
      doc.y = y + 10;
    } else if (block.type === 'h1') {
      doc.font(boldFont).fontSize(baseFontSize + 5).fillColor('#134E52').text(block.text, marginLeft, doc.y, {
        width: contentWidth,
      });
      doc.moveDown(0.5);
    } else if (block.type === 'h2') {
      doc.moveDown(0.25);
      doc.font(boldFont).fontSize(baseFontSize + 2).fillColor('#1F2B26').text(block.text, marginLeft, doc.y, {
        width: contentWidth,
      });
      doc.moveDown(0.3);
    } else if (block.type === 'h3') {
      doc.font(boldFont).fontSize(baseFontSize + 1).fillColor('#26332E').text(block.text, marginLeft, doc.y, {
        width: contentWidth,
      });
      doc.moveDown(0.2);
    } else if (block.type === 'p') {
      doc.font(regularFont).fontSize(baseFontSize).fillColor('#26332E').text(block.text, marginLeft, doc.y, {
        width: contentWidth,
        lineGap: 3,
      });
      doc.moveDown(0.45);
    } else if (block.type === 'ul_item' || block.type === 'ol_item') {
      const prefix = block.type === 'ul_item' ? '• ' : `${block.index}. `;
      doc
        .font(regularFont)
        .fontSize(baseFontSize)
        .fillColor('#26332E')
        .text(`${prefix}${block.text}`, marginLeft + 12, doc.y, {
          width: contentWidth - 12,
          lineGap: 2.5,
        });
      doc.moveDown(0.25);
    } else if (block.type === 'table') {
      doc.moveDown(0.3);
      for (const row of block.rows) {
        if (doc.y > doc.page.height - marginBottom - 40) doc.addPage();
        const colWidth = contentWidth / Math.max(1, row.cells.length);
        const rowStartY = doc.y;
        let maxRowBottom = rowStartY + 18;
        row.cells.forEach((cell, cIdx) => {
          doc
            .font(row.isHeader ? boldFont : regularFont)
            .fontSize(Math.max(9, baseFontSize - 1))
            .fillColor(row.isHeader ? '#134E52' : '#26332E')
            .text(cell, marginLeft + cIdx * colWidth + 4, rowStartY + 4, {
              width: colWidth - 8,
            });
          if (doc.y + 4 > maxRowBottom) maxRowBottom = doc.y + 4;
        });
        doc
          .strokeColor('#D7E2DC')
          .lineWidth(0.5)
          .rect(marginLeft, rowStartY, contentWidth, maxRowBottom - rowStartY)
          .stroke();
        doc.y = maxRowBottom;
      }
      doc.moveDown(0.5);
    }
  }

  // Signature Block
  if (pageConfig.showSignatureBlock) {
    if (doc.y > doc.page.height - marginBottom - 110) {
      doc.addPage();
    }
    doc.moveDown(1.2);
    const sigBoxY = doc.y;
    doc
      .strokeColor('#C5D6CE')
      .lineWidth(0.7)
      .rect(marginLeft, sigBoxY, contentWidth, input.signatures.length > 0 ? 78 : 54)
      .stroke();

    if (input.signatures.length > 0) {
      const latest = input.signatures[input.signatures.length - 1];
      doc
        .font(boldFont)
        .fontSize(9.5)
        .fillColor('#134E52')
        .text(
          `Documento assinado (${latest.signatureLevel}) por ${latest.signerName}${latest.signerCouncil ? ` · ${latest.signerCouncil}` : ''}`,
          marginLeft + 10,
          sigBoxY + 8,
          { width: contentWidth - 20 }
        );
      doc
        .font(regularFont)
        .fontSize(8)
        .fillColor('#4F5E57')
        .text(
          `Data/Hora: ${latest.signedAt} · Provedor: ${latest.providerName} (${latest.providerStatus})`,
          marginLeft + 10,
          doc.y + 3,
          { width: contentWidth - 20 }
        );
      doc
        .font('Courier')
        .fontSize(7.5)
        .fillColor('#26332E')
        .text(
          `Código: ${input.verificationCode} | SHA-256: ${input.documentHashSha256}`,
          marginLeft + 10,
          doc.y + 4,
          { width: contentWidth - 20 }
        );
    } else {
      doc
        .font(regularFont)
        .fontSize(9.5)
        .fillColor('#4F5E57')
        .text(
          `${input.professionalName || 'Responsável pela emissão'}${input.professionalCouncil ? ` · ${input.professionalCouncil}` : ''}`,
          marginLeft + 10,
          sigBoxY + 12,
          { width: contentWidth - 20 }
        );
      doc
        .font('Courier')
        .fontSize(7.5)
        .fillColor('#5B6962')
        .text(
          `Documento arquivado sem assinatura eletrônica vinculada · Código: ${input.verificationCode}`,
          marginLeft + 10,
          doc.y + 4,
          { width: contentWidth - 20 }
        );
    }
    doc.y = sigBoxY + (input.signatures.length > 0 ? 86 : 62);
  }

  // Footer
  if (pageConfig.showFooter) {
    const footerY = doc.page.height - marginBottom - 16;
    const footerText =
      stripHtmlToPlainText(input.footerHtml) ||
      `GestorClin · Verificação: ${input.verificationCode} · Emitido em ${input.issuedAtIso}`;
    doc
      .strokeColor('#E3EAE6')
      .lineWidth(0.5)
      .moveTo(marginLeft, footerY - 6)
      .lineTo(marginLeft + contentWidth, footerY - 6)
      .stroke();
    doc
      .font(regularFont)
      .fontSize(7.5)
      .fillColor('#68756F')
      .text(footerText, marginLeft, footerY, { width: contentWidth, align: 'center' });
  }

  doc.end();
  const buffer = await finished;
  const pdfSha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  return { buffer, pdfSha256 };
}
