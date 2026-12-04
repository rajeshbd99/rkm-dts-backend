import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import { IReceipt, ReceiptStatus } from '../models/Receipt.model';

export type ReceiptFormat = 'a5' | 'thermal';
export type ReceiptLanguage = 'bn' | 'en';

export interface ReceiptPdfOptions {
  format: ReceiptFormat;
  lang: ReceiptLanguage;
  isDuplicateCopy?: boolean;
}

const LOGO_PATH = path.resolve(__dirname, '../../assets/RKM_DTS_logo.jpeg');
const BENGALI_FONT_PATH = path.resolve(
  __dirname,
  '../../assets/fonts/NotoSansBengali.ttf'
);

function formatDateDdMmYyyy(date: Date): string {
  const d = new Date(date);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export class ReceiptPdfService {
  static async generatePdfBuffer(
    receipt: IReceipt,
    options: ReceiptPdfOptions
  ): Promise<Buffer> {
    const isThermal = options.format === 'thermal';
    const isBn = options.lang === 'bn';
    const isDuplicate =
      options.isDuplicateCopy ?? receipt.reprintCount > 0;

    // A5 portrait: 419.53 x 595.28 pt; Thermal 80mm: 226.77 x 560 pt
    const pageSize: [number, number] = isThermal
      ? [226.77, 560]
      : [419.53, 595.28];
    const margin = isThermal ? 14 : 28;

    return new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({
        size: pageSize,
        margin,
        info: {
          Title: `Receipt ${receipt.receiptNumber}`,
          Author: receipt.organizationSnapshot.nameEn,
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const hasBengaliFont = fs.existsSync(BENGALI_FONT_PATH);
      if (hasBengaliFont) {
        doc.registerFont('NotoBengali', BENGALI_FONT_PATH);
        doc.font('NotoBengali');
      }

      const contentWidth = pageSize[0] - margin * 2;

      // Official Logo (aspect ratio preserved)
      if (fs.existsSync(LOGO_PATH)) {
        const logoSize = isThermal ? 36 : 48;
        doc.image(LOGO_PATH, (pageSize[0] - logoSize) / 2, margin, {
          fit: [logoSize, logoSize],
          align: 'center',
        });
        doc.moveDown(isThermal ? 2.8 : 3.6);
      }

      // Organization Header
      doc
        .fillColor('#0F3D6B')
        .fontSize(isThermal ? 10 : 13)
        .text(
          isBn
            ? receipt.organizationSnapshot.nameBn
            : receipt.organizationSnapshot.nameEn,
          { align: 'center', width: contentWidth }
        );

      if (receipt.organizationSnapshot.address) {
        doc
          .fillColor('#52606D')
          .fontSize(isThermal ? 7.5 : 9)
          .text(receipt.organizationSnapshot.address, {
            align: 'center',
            width: contentWidth,
          });
      }

      doc.moveDown(0.5);

      // Title + Duplicate / Reversed Badges
      const titleText = isBn ? 'অনুদান রসিদ' : 'DONATION RECEIPT';
      doc
        .fillColor('#0F3D6B')
        .fontSize(isThermal ? 9.5 : 11)
        .text(titleText, { align: 'center', width: contentWidth });

      if (isDuplicate) {
        doc
          .fillColor('#FF8A00')
          .fontSize(isThermal ? 8 : 9)
          .text(isBn ? '[অনুলিপি / DUPLICATE COPY]' : '[DUPLICATE COPY]', {
            align: 'center',
            width: contentWidth,
          });
      }

      if (receipt.status === ReceiptStatus.REVERSED) {
        doc
          .fillColor('#E53935')
          .fontSize(isThermal ? 8 : 10)
          .text(isBn ? '[বাতিলকৃত / REVERSED]' : '[REVERSED]', {
            align: 'center',
            width: contentWidth,
          });
      }

      doc.moveDown(0.6);
      doc
        .strokeColor('#E2DEC9')
        .lineWidth(1)
        .moveTo(margin, doc.y)
        .lineTo(pageSize[0] - margin, doc.y)
        .stroke();
      doc.moveDown(0.6);

      const lineSize = isThermal ? 8 : 9.5;
      doc.fillColor('#1A2530').fontSize(lineSize);

      const writeLine = (label: string, value: string) => {
        doc.text(`${label}: ${value}`, { width: contentWidth });
        doc.moveDown(0.25);
      };

      writeLine(
        isBn ? 'রসিদ নং' : 'Receipt No',
        receipt.receiptNumber
      );
      writeLine(
        isBn ? 'তারিখ' : 'Date',
        formatDateDdMmYyyy(receipt.donationSnapshot.transactionDate)
      );

      const donorDisplay = receipt.donorSnapshot.isAnonymous
        ? isBn
          ? 'বেনামী দাতা (Walk-in / Anonymous)'
          : 'Anonymous / Walk-in Donor'
        : `${receipt.donorSnapshot.name}${receipt.donorSnapshot.donorCode ? ` (${receipt.donorSnapshot.donorCode})` : ''}`;

      writeLine(isBn ? 'দাতার নাম' : 'Donor', donorDisplay);

      if (receipt.donorSnapshot.phone) {
        writeLine(isBn ? 'মোবাইল' : 'Phone', receipt.donorSnapshot.phone);
      }

      const headLabel = isBn
        ? receipt.donationSnapshot.headNameBn ?? ''
        : receipt.donationSnapshot.headNameEn ?? '';
      writeLine(isBn ? 'অনুদানের খাত' : 'Donation Head', headLabel);

      if (receipt.donationSnapshot.campaignNameBn || receipt.donationSnapshot.campaignNameEn) {
        const camp = isBn
          ? receipt.donationSnapshot.campaignNameBn ?? ''
          : receipt.donationSnapshot.campaignNameEn ?? '';
        writeLine(isBn ? 'প্রচারণা' : 'Campaign', camp);
      }

      if (
        receipt.donationSnapshot.monthsCovered &&
        receipt.donationSnapshot.monthsCovered.length > 0
      ) {
        writeLine(
          isBn ? 'মাসসমূহ' : 'Months Covered',
          receipt.donationSnapshot.monthsCovered.join(', ')
        );
      }

      writeLine(
        isBn ? 'পরিশোধের মাধ্যম' : 'Payment Method',
        receipt.donationSnapshot.paymentMethod
      );

      if (receipt.donationSnapshot.transactionReference) {
        writeLine(
          isBn ? 'রেফারেন্স' : 'Reference',
          receipt.donationSnapshot.transactionReference
        );
      }

      doc.moveDown(0.4);

      // Amount Box
      doc
        .fillColor('#0F3D6B')
        .fontSize(isThermal ? 10 : 12)
        .text(
          `${isBn ? 'পরিমাণ' : 'Amount'}: BDT ${receipt.amountSnapshot.amountBdtString}`,
          { width: contentWidth }
        );
      doc
        .fillColor('#1A2530')
        .fontSize(isThermal ? 8 : 9)
        .text(
          `${isBn ? 'কথায়' : 'In Words'}: ${isBn ? receipt.amountSnapshot.amountWordsBn : receipt.amountSnapshot.amountWordsEn}`,
          { width: contentWidth }
        );

      doc.moveDown(0.8);
      writeLine(
        isBn ? 'আদায়কারী' : 'Collector',
        receipt.donationSnapshot.collectorName
      );

      doc.moveDown(1.4);
      doc
        .fillColor('#52606D')
        .fontSize(isThermal ? 7.5 : 8.5)
        .text(
          isBn
            ? 'স্বীকৃতি: রামকৃষ্ণ মিশনের পক্ষ থেকে আন্তরিক ধন্যবাদ।'
            : 'Acknowledgment: Received with gratitude on behalf of Ramakrishna Mission.',
          { align: 'center', width: contentWidth }
        );

      doc.moveDown(1.6);
      doc
        .fillColor('#1A2530')
        .fontSize(isThermal ? 7.5 : 8.5)
        .text(
          isBn ? '_______________________\nঅনুমোদিত স্বাক্ষর' : '_______________________\nAuthorized Signature',
          { align: 'right', width: contentWidth }
        );

      doc.end();
    });
  }
}
