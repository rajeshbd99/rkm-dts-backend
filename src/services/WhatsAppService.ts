import { Types } from 'mongoose';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../errors/AppError';
import { DonorModel } from '../models/Donor.model';
import { MonthlyDueModel } from '../models/MonthlyDue.model';
import { OrganizationModel } from '../models/Organization.model';
import { PaymentModel } from '../models/Payment.model';
import { ReceiptModel } from '../models/Receipt.model';
import { paisaToBdtString } from '../utils/money';

export interface PrepareWhatsAppInput {
  donorId: string;
  monthlyDueId?: string;
  paymentId?: string;
  lang: 'bn' | 'en';
}

export class WhatsAppService {
  static async prepareClickToChat(
    orgId: Types.ObjectId,
    input: PrepareWhatsAppInput
  ) {
    if (!Types.ObjectId.isValid(input.donorId)) {
      throw new ValidationError('Invalid donorId');
    }

    const [org, donor] = await Promise.all([
      OrganizationModel.findById(orgId).lean().exec(),
      DonorModel.findOne({
        _id: new Types.ObjectId(input.donorId),
        orgId,
      })
        .lean()
        .exec(),
    ]);

    if (!org) throw new NotFoundError('Organization not found');
    if (!donor) throw new NotFoundError('Donor not found in this organization');

    if (!donor.communicationConsent) {
      throw new ConflictError(
        'Donor has not granted communication consent for WhatsApp messages',
        'CONSENT_REQUIRED'
      );
    }

    const phoneSource = donor.normalizedPhone || donor.phone;
    if (!phoneSource) {
      throw new ValidationError('Donor does not have a valid phone number');
    }

    const digits = phoneSource.replace(/\D/g, '');
    const waDigits = digits.startsWith('880')
      ? digits
      : digits.startsWith('0')
        ? `88${digits}`
        : `880${digits}`;

    const isBn = input.lang === 'bn';
    const orgName = isBn ? org.nameBn : org.nameEn;

    const lines: string[] = [];
    if (isBn) {
      lines.push(`নমস্কার ${donor.name},`);
      lines.push(`${orgName}-এর পক্ষ থেকে শুভেচ্ছা।`);
    } else {
      lines.push(`Namaskar ${donor.name},`);
      lines.push(`Greetings from ${orgName}.`);
    }

    if (input.paymentId) {
      if (!Types.ObjectId.isValid(input.paymentId)) {
        throw new ValidationError('Invalid paymentId');
      }
      const payment = await PaymentModel.findOne({
        _id: new Types.ObjectId(input.paymentId),
        orgId,
      })
        .lean()
        .exec();
      if (payment) {
        const receipt = payment.receiptId
          ? await ReceiptModel.findOne({ _id: payment.receiptId, orgId })
              .lean()
              .exec()
          : null;
        const amt = paisaToBdtString(payment.amountPaisa);
        if (isBn) {
          lines.push(
            `আপনার ৳${amt} অনুদান গৃহীত হয়েছে${receipt ? ` (রসিদ নং: ${receipt.receiptNumber})` : ''}।`
          );
        } else {
          lines.push(
            `Your donation of BDT ${amt} has been received${receipt ? ` (Receipt: ${receipt.receiptNumber})` : ''}.`
          );
        }
      }
    }

    if (input.monthlyDueId) {
      if (!Types.ObjectId.isValid(input.monthlyDueId)) {
        throw new ValidationError('Invalid monthlyDueId');
      }
      const due = await MonthlyDueModel.findOne({
        _id: new Types.ObjectId(input.monthlyDueId),
        orgId,
      })
        .lean()
        .exec();
      if (due && due.remainingBalancePaisa > 0) {
        const dueAmt = paisaToBdtString(due.remainingBalancePaisa);
        if (isBn) {
          lines.push(`${due.monthKey} মাসের বকেয়া পরিমাণ: ৳${dueAmt}।`);
        } else {
          lines.push(`Outstanding due for ${due.monthKey}: BDT ${dueAmt}.`);
        }
      }
    }

    lines.push(isBn ? 'ধন্যবাদ।' : 'Thank you.');
    const messageText = lines.join('\n');
    const whatsappUrl = `https://wa.me/${waDigits}?text=${encodeURIComponent(messageText)}`;

    return {
      whatsappUrl,
      phoneWaDigits: waDigits,
      messageText,
      manualSendOnly: true,
    };
  }
}
