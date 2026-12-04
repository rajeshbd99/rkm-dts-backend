const BN_ONES = [
  'শূন্য', 'এক', 'দুই', 'তিন', 'চার', 'পাঁচ', 'ছয়', 'সাত', 'আট', 'নয়',
  'দশ', 'এগারো', 'বারো', 'তেরো', 'চৌদ্দ', 'পনেরো', 'ষোল', 'সতেরো', 'আঠারো', 'উনিশ',
  'বিশ', 'একুশ', 'বাইশ', 'তেইশ', 'চব্বিশ', 'পঁচিশ', 'ছাব্বিশ', 'সাতাশ', 'আটাশ', 'ঊনত্রিশ',
  'ত্রিশ', 'একত্রিশ', 'বত্রিশ', 'তেত্রিশ', 'চৌত্রিশ', 'পঁয়ত্রিশ', 'ছত্রিশ', 'সাঁইত্রিশ', 'আটত্রিশ', 'ঊনচল্লিশ',
  'চল্লিশ', 'একচল্লিশ', 'বিয়াল্লিশ', 'তেতাল্লিশ', 'চুয়াল্লিশ', 'পঁয়তাল্লিশ', 'ছেচল্লিশ', 'সাতচল্লিশ', 'আটচল্লিশ', 'ঊনপঞ্চাশ',
  'পঞ্চাশ', 'একান্ন', 'বায়ান্ন', 'তিপ্পান্ন', 'চুয়ান্ন', 'পঞ্চান্ন', 'ছাপ্পান্ন', 'সাতান্ন', 'আটান্ন', 'ঊনষাট',
  'ষাট', 'একষট্টি', 'বাষট্টি', 'তেষট্টি', 'চৌষট্টি', 'পঁয়ষট্টি', 'ছেষট্টি', 'সাতষট্টি', 'আটষট্টি', 'ঊনসত্তর',
  'সত্তর', 'একাত্তর', 'বাহাত্তর', 'তিয়াত্তর', 'চুয়াত্তর', 'পঁচাত্তর', 'ছিয়াত্তর', 'সাতাত্তর', 'আটাত্তর', 'ঊনআশি',
  'আশি', 'একাশি', 'বিরাশি', 'তিরাশি', 'চুরাশি', 'পঁচাশি', 'ছিয়াশি', 'সাতাশি', 'আটাশি', 'ঊননব্বই',
  'নব্বই', 'একানব্বই', 'বিরানব্বই', 'তিরানব্বই', 'চুরানব্বই', 'পঁচানব্বই', 'ছিয়ানব্বই', 'সাতানব্বই', 'আটানব্বই', 'নিরানব্বই',
];

function intToBengaliWords(n: number): string {
  if (n === 0) return BN_ONES[0];
  if (n < 100) return BN_ONES[n];

  const parts: string[] = [];
  const crore = Math.floor(n / 10000000);
  const remAfterCrore = n % 10000000;
  const lakh = Math.floor(remAfterCrore / 100000);
  const remAfterLakh = remAfterCrore % 100000;
  const thousand = Math.floor(remAfterLakh / 1000);
  const remAfterThousand = remAfterLakh % 1000;
  const hundred = Math.floor(remAfterThousand / 100);
  const tens = remAfterThousand % 100;

  if (crore > 0) parts.push(`${intToBengaliWords(crore)} কোটি`);
  if (lakh > 0) parts.push(`${BN_ONES[lakh]} লক্ষ`);
  if (thousand > 0) parts.push(`${BN_ONES[thousand]} হাজার`);
  if (hundred > 0) parts.push(`${BN_ONES[hundred]} শত`);
  if (tens > 0) parts.push(BN_ONES[tens]);

  return parts.join(' ');
}

export function paisaToBengaliWords(paisa: number): string {
  const wholeTaka = Math.floor(paisa / 100);
  const remPaisa = paisa % 100;
  const takaWords = `${intToBengaliWords(wholeTaka)} টাকা`;
  if (remPaisa > 0) {
    return `${takaWords} ${intToBengaliWords(remPaisa)} পয়সা মাত্র`;
  }
  return `${takaWords} মাত্র`;
}

const EN_ONES = [
  'Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
];
const EN_TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitsEn(n: number): string {
  if (n < 20) return EN_ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o > 0 ? `${EN_TENS[t]} ${EN_ONES[o]}` : EN_TENS[t];
}

function intToEnglishWords(n: number): string {
  if (n === 0) return 'Zero';
  const parts: string[] = [];
  const crore = Math.floor(n / 10000000);
  const rem1 = n % 10000000;
  const lakh = Math.floor(rem1 / 100000);
  const rem2 = rem1 % 100000;
  const thousand = Math.floor(rem2 / 1000);
  const rem3 = rem2 % 1000;
  const hundred = Math.floor(rem3 / 100);
  const tens = rem3 % 100;

  if (crore > 0) parts.push(`${intToEnglishWords(crore)} Crore`);
  if (lakh > 0) parts.push(`${twoDigitsEn(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${twoDigitsEn(thousand)} Thousand`);
  if (hundred > 0) parts.push(`${EN_ONES[hundred]} Hundred`);
  if (tens > 0) parts.push(twoDigitsEn(tens));

  return parts.join(' ');
}

export function paisaToEnglishWords(paisa: number): string {
  const wholeTaka = Math.floor(paisa / 100);
  const remPaisa = paisa % 100;
  if (remPaisa > 0) {
    return `${intToEnglishWords(wholeTaka)} Taka and ${twoDigitsEn(remPaisa)} Paisa Only`;
  }
  return `${intToEnglishWords(wholeTaka)} Taka Only`;
}
