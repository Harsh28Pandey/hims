import PDFDocument from 'pdfkit';
import { Response } from 'express';

export function createPdfResponse(res: Response, filename: string): PDFKit.PDFDocument {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
  const doc = new PDFDocument({ margin: 42, size: 'A4' });
  doc.pipe(res);
  return doc;
}

export function finalizePdfResponse(doc: PDFKit.PDFDocument, res: Response): Promise<void> {
  return new Promise((resolve, reject) => {
    const onDone = () => {
      cleanup();
      resolve();
    };
    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };
    const cleanup = () => {
      res.off('finish', onDone);
      res.off('close', onDone);
      doc.off('error', onError);
    };
    res.on('finish', onDone);
    res.on('close', onDone);
    doc.on('error', onError);
    doc.end();
  });
}

export function drawHospitalHeader(
  doc: PDFKit.PDFDocument,
  hospital: { name: string; address: string; city: string; state: string; phone: string; email: string; gstin?: string | null },
  title: string
): void {
  doc.fontSize(17).fillColor('#0369a1').text(hospital.name, { align: 'left' });
  doc
    .fontSize(9)
    .fillColor('#475569')
    .text(`${hospital.address}, ${hospital.city}, ${hospital.state}`)
    .text(`Phone: ${hospital.phone}  |  Email: ${hospital.email}${hospital.gstin ? `  |  GSTIN: ${hospital.gstin}` : ''}`);
  doc.moveDown(0.5);
  doc.moveTo(42, doc.y).lineTo(553, doc.y).strokeColor('#cbd5e1').stroke();
  doc.moveDown(0.6);
  doc.fontSize(13).fillColor('#0f172a').text(title, { align: 'center' });
  doc.moveDown(0.6);
}
