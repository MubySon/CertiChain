const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');

const NSUK_LOGO_PATH = path.join(__dirname, '..', 'public', 'nsuk-logo.png');

/**
 * Generates an official Landscape A4 NSUK Academic Result / Degree Certificate PDF Buffer
 * containing ONLY official academic details, the student's uploaded passport photograph,
 * University Coat of Arms, Senate Seal, Signatures, and the Verification QR Code
 * (no visible cryptographic strings or hashes).
 */
async function generateCertificatePdfBuffer({
  certificateId,
  studentName,
  matricNumber,
  degreeType,
  programme,
  faculty,
  honoursClass,
  cgpa,
  graduationDate,
  institutionName,
  institutionCode,
  institutionMotto,
  verificationUrl,
  studentPhotoPath,
  issuedIsoTimestamp,
}) {
  const qrPayload = verificationUrl || `http://localhost:3000/?verify=${certificateId}`;
  const qrBuffer = await QRCode.toBuffer(qrPayload, {
    type: 'png',
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 240,
    color: {
      dark: '#014D36',
      light: '#FFFFFF',
    },
  });

  const fixedDate = issuedIsoTimestamp ? new Date(issuedIsoTimestamp) : new Date();

  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        layout: 'landscape',
        margin: 0,
        compress: false,
        info: {
          Title: `${institutionCode} Official Result & Certificate - ${certificateId}`,
          Author: institutionName,
          Subject: `CERTICHAIN_ID:${certificateId}`,
          Keywords: `NSUK,${certificateId},${matricNumber}`,
          CreationDate: fixedDate,
          ModDate: fixedDate,
        },
      });

      const chunks = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const W = doc.page.width; // 841.89 pt
      const H = doc.page.height; // 595.28 pt
      const centerX = W / 2;

      // Ceremonial ivory background
      doc.rect(0, 0, W, H).fill('#FCFBF7');

      // Double NSUK Emerald (#016b4b) & Gold border
      doc.lineWidth(3.2).strokeColor('#016B4B').rect(22, 22, W - 44, H - 44).stroke();
      doc.lineWidth(1.2).strokeColor('#B48327').rect(30, 30, W - 60, H - 60).stroke();
      doc.lineWidth(0.6).strokeColor('#CBD5E1').rect(35, 35, W - 70, H - 70).stroke();

      // Corner ornaments
      const corners = [
        [22, 22],
        [W - 38, 22],
        [22, H - 38],
        [W - 38, H - 38],
      ];
      corners.forEach(([cx, cy]) => {
        doc.rect(cx, cy, 16, 16).fill('#016B4B');
        doc.rect(cx + 4, cy + 4, 8, 8).fill('#D4AF37');
      });

      // Top-Left Certificate Reference Box
      doc
        .fillColor('#475569')
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text(`REF NO: ${certificateId}`, 54, 52);

      // Top-Center Official NSUK Coat of Arms
      if (fs.existsSync(NSUK_LOGO_PATH)) {
        doc.image(NSUK_LOGO_PATH, centerX - 30, 40, { width: 60, height: 60 });
      } else {
        doc.circle(centerX, 70, 26).fillAndStroke('#016B4B', '#D4AF37');
      }

      // Top-Right Student Passport Photograph Frame
      const photoX = W - 134;
      const photoY = 48;
      const photoW = 78;
      const photoH = 92;
      doc
        .roundedRect(photoX - 2, photoY - 2, photoW + 4, photoH + 4, 4)
        .lineWidth(2)
        .fillAndStroke('#FFFFFF', '#016B4B');

      if (studentPhotoPath && fs.existsSync(studentPhotoPath)) {
        try {
          doc.save();
          doc.roundedRect(photoX, photoY, photoW, photoH, 3).clip();
          doc.image(studentPhotoPath, photoX, photoY, {
            cover: [photoW, photoH],
            align: 'center',
            valign: 'center',
          });
          doc.restore();
        } catch {
          doc.restore();
        }
      } else {
        doc
          .fillColor('#94A3B8')
          .font('Helvetica-Bold')
          .fontSize(7)
          .text('STUDENT', photoX, photoY + 34, { width: photoW, align: 'center' })
          .text('PASSPORT', photoX, photoY + 45, { width: photoW, align: 'center' });
      }

      // University Header
      doc
        .fillColor('#0F172A')
        .font('Times-Bold')
        .fontSize(22)
        .text(String(institutionName).toUpperCase(), 140, 106, {
          width: W - 280,
          align: 'center',
          characterSpacing: 1.1,
        });

      doc
        .fillColor('#334155')
        .font('Helvetica-Bold')
        .fontSize(9)
        .text('P.M.B. 1022, KEFFI, NASARAWA STATE, NIGERIA', 140, 132, {
          width: W - 280,
          align: 'center',
          characterSpacing: 1.0,
        });

      doc
        .fillColor('#926B16')
        .font('Times-Italic')
        .fontSize(10.5)
        .text(`Motto: "${institutionMotto || 'Knowledge for Development'}"`, 140, 146, {
          width: W - 280,
          align: 'center',
        });

      // Decorative gold divider
      doc
        .moveTo(centerX - 165, 165)
        .lineTo(centerX + 165, 165)
        .lineWidth(1.2)
        .strokeColor('#D4AF37')
        .stroke();

      doc
        .fillColor('#475569')
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .text(
          'OFFICIAL STATEMENT OF ACADEMIC RESULT & DEGREE CONFERMENT',
          80,
          176,
          {
            width: W - 160,
            align: 'center',
            characterSpacing: 1.2,
          }
        );

      doc
        .fillColor('#475569')
        .font('Times-Roman')
        .fontSize(12)
        .text('This is to certify that by authority of the University Senate,', 80, 194, {
          width: W - 160,
          align: 'center',
        });

      // Graduate Full Name
      doc
        .fillColor('#016B4B')
        .font('Times-BoldItalic')
        .fontSize(30)
        .text(studentName, 60, 213, {
          width: W - 120,
          align: 'center',
        });

      doc
        .fillColor('#1E293B')
        .font('Helvetica-Bold')
        .fontSize(11)
        .text(`Matriculation Number: ${matricNumber}`, 60, 250, {
          width: W - 120,
          align: 'center',
        });

      doc
        .fillColor('#475569')
        .font('Times-Roman')
        .fontSize(12.5)
        .text(
          'having fulfilled all prescribed academic requirements and passed the approved examinations, has been awarded',
          80,
          270,
          {
            width: W - 160,
            align: 'center',
          }
        );

      // Degree & Programme Title
      doc
        .fillColor('#0F172A')
        .font('Times-Bold')
        .fontSize(21)
        .text(`${degreeType} (${programme})`, 60, 292, {
          width: W - 120,
          align: 'center',
        });

      const cgpaSuffix =
        cgpa !== null && cgpa !== undefined && cgpa !== ''
          ? `  •  CGPA: ${Number(cgpa).toFixed(2)} / 5.00`
          : '';

      doc
        .fillColor('#016B4B')
        .font('Helvetica-Bold')
        .fontSize(13)
        .text(`Class of Degree: ${honoursClass}${cgpaSuffix}`, 60, 321, {
          width: W - 120,
          align: 'center',
        });

      doc
        .fillColor('#334155')
        .font('Times-Roman')
        .fontSize(12.5)
        .text(
          `${faculty}  •  Date of Senate Approval: ${graduationDate}`,
          60,
          344,
          {
            width: W - 120,
            align: 'center',
          }
        );

      // Left Signature Block (Vice-Chancellor)
      doc
        .moveTo(75, 458)
        .lineTo(245, 458)
        .lineWidth(0.9)
        .strokeColor('#64748B')
        .stroke();
      doc
        .fillColor('#1E293B')
        .font('Times-BoldItalic')
        .fontSize(14)
        .text('Vice-Chancellor', 75, 437, { width: 170, align: 'center' });
      doc
        .fillColor('#0F172A')
        .font('Helvetica-Bold')
        .fontSize(9)
        .text('VICE-CHANCELLOR, NSUK', 75, 465, { width: 170, align: 'center' });

      // Center Gold Official NSUK Senate Seal
      doc.circle(centerX - 35, 450, 36).fillAndStroke('#FEF9E7', '#D4AF37');
      doc.circle(centerX - 35, 450, 31).lineWidth(1).strokeColor('#016B4B').stroke();
      doc
        .fillColor('#016B4B')
        .font('Helvetica-Bold')
        .fontSize(8)
        .text('NSUK SENATE', centerX - 67, 439, { width: 64, align: 'center' })
        .fillColor('#926B16')
        .fontSize(7.5)
        .text('OFFICIAL SEAL', centerX - 67, 450, { width: 64, align: 'center' })
        .fillColor('#0F172A')
        .fontSize(6.8)
        .text('KEFFI, NIGERIA', centerX - 67, 461, { width: 64, align: 'center' });

      // Middle-Right Signature Block (University Registrar)
      doc
        .moveTo(455, 458)
        .lineTo(625, 458)
        .lineWidth(0.9)
        .strokeColor('#64748B')
        .stroke();
      doc
        .fillColor('#1E293B')
        .font('Times-BoldItalic')
        .fontSize(14)
        .text('Registrar', 455, 437, { width: 170, align: 'center' });
      doc
        .fillColor('#0F172A')
        .font('Helvetica-Bold')
        .fontSize(9)
        .text('REGISTRAR & SECRETARY TO SENATE', 455, 465, { width: 170, align: 'center' });

      // Far-Right Clean QR Code Box (ONLY QR Code, zero cryptographic text)
      doc
        .roundedRect(676, 392, 112, 128, 6)
        .fillAndStroke('#FFFFFF', '#CBD5E1');
      doc.image(qrBuffer, 685, 400, { width: 94, height: 94 });
      doc
        .fillColor('#016B4B')
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .text('SCAN QR CODE', 678, 498, { width: 108, align: 'center' })
        .fillColor('#64748B')
        .font('Helvetica')
        .fontSize(6.5)
        .text('OFFICIAL VERIFICATION', 678, 508, { width: 108, align: 'center' });

      // Subtle official University footer (zero cryptographic hashes)
      doc
        .fillColor('#64748B')
        .font('Helvetica')
        .fontSize(8)
        .text(
          'Issued by the Office of the Registrar, Nasarawa State University, P.M.B. 1022, Keffi, Nasarawa State.',
          60,
          534,
          { width: W - 200, align: 'left' }
        );

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

module.exports = {
  generateCertificatePdfBuffer,
};
