export type VoiceActorId = 'nabanita' | 'pradeep';

export interface SubtitleCue {
  id: number;
  start: number;
  end: number;
  text: string;
}

export interface PromoScene {
  id: number;
  start: number;
  end: number;
  timeRangeLabel: string;
  shortTitle: string;
  badge: string;
  headline: string;
}

export const PROMO_TOTAL_DURATION = 102; // 1:42 natural paced runtime matching zero-clip audio cues

export const PROMO_SCENES: PromoScene[] = [
  {
    id: 1,
    start: 0,
    end: 18.2,
    timeRangeLabel: '০:০০ – ০:১৮',
    shortTitle: 'অল-ইন-ওয়ান প্ল্যাটফর্ম',
    badge: 'সিন ০১ • পরিচিতি',
    headline: 'বাংলাদেশের ISP ব্যবসার জন্য সম্পূর্ণ অটোমেটেড ক্লাউড বিলিং ও নেটওয়ার্ক ম্যানেজমেন্ট সলিউশন',
  },
  {
    id: 2,
    start: 18.2,
    end: 35.5,
    timeRangeLabel: '০:১৮ – ০:৩৫',
    shortTitle: 'MikroTik, VPN ও OLT',
    badge: 'সিন ০২ • নেটওয়ার্ক অটোমেশন',
    headline: 'পাবলিক আইপি ছাড়াই রাউটার কানেক্ট, ৭টি OLT ব্র্যান্ডের লাইভ ONU পাওয়ার ও ১ সেকেন্ডে রিয়েল-টাইম স্ট্যাটাস',
  },
  {
    id: 3,
    start: 35.5,
    end: 51.8,
    timeRangeLabel: '০:৩৫ – ০:৫২',
    shortTitle: 'FTTH GIS ও অটো-কাটঅফ',
    badge: 'সিন ০৩ • ফাইবার ও বিলিং ইঞ্জিন',
    headline: 'FTTH GIS ফাইবার ম্যাপ ও নির্ভুল অটো-কাটঅফ ইঞ্জিন—মেয়াদ শেষ হলেই অটো ডিসকানেক্ট, পেমেন্ট করলেই অটো চালু',
  },
  {
    id: 4,
    start: 51.8,
    end: 67.9,
    timeRangeLabel: '০:৫২ – ১:০৮',
    shortTitle: '৪-টিয়ার রিসেলার ক্যাসকেড',
    badge: 'সিন ০৪ • রিসেলার কমিশন',
    headline: '৪-টিয়ার রিসেলার ম্যানেজমেন্ট ও অটো কমিশন ক্যাসকেড—প্রতিটি রিসার্জে যার যার লাভ অটোমেটিক ওয়ালেটে জমা',
  },
  {
    id: 5,
    start: 67.9,
    end: 84.6,
    timeRangeLabel: '১:০৮ – ১:২৫',
    shortTitle: 'MFS অটো-টপআপ ও পোর্টাল',
    badge: 'সিন ০৫ • স্মার্ট পেমেন্ট',
    headline: 'bKash, Nagad, Rocket ও Upay SMS থেকেই অটো টপ-আপ, ১-ক্লিক বিল পে এবং কাস্টমার সেলফ-কেয়ার পোর্টাল',
  },
  {
    id: 6,
    start: 84.6,
    end: 102,
    timeRangeLabel: '১:২৫ – ১:৪২',
    shortTitle: 'NOC অ্যালার্ট ও BTRC রিপোর্ট',
    badge: 'সিন ০৬ • কমপ্লায়েন্স ও CTA',
    headline: 'অটোমেটিক WhatsApp NOC অ্যালার্ট, ১-ক্লিকে BTRC রিপোর্ট—আপনার ISP ব্যবসাকে নিয়ে যান নেক্সট লেভেলে',
  },
];

export const PROMO_SUBTITLES: SubtitleCue[] = [
  {
    id: 1,
    start: 0,
    end: 8.5,
    text: 'ম্যানুয়াল বিলিং, রাউটার সেটআপ, আর রিসেলার হিসাবের ঝামেলায় আপনার ISP ব্যবসা কি দিন দিন জটিল হয়ে যাচ্ছে?',
  },
  {
    id: 2,
    start: 8.5,
    end: 18.2,
    text: 'তাহলে আপনার জন্যই মুগ্ধ ক্লাউড—ISP অ্যাডমিন, রিসেলার প্যানেল, কাস্টমার পোর্টাল আর মোবাইল অ্যাপ, সবই এখন এক প্ল্যাটফর্মে।',
  },
  {
    id: 3,
    start: 18.2,
    end: 26.0,
    text: 'কোনো পাবলিক IP ছাড়াই বিল্ট-ইন SSTP VPN দিয়ে কানেক্ট করুন যেকোনো MikroTik v6 বা v7 রাউটার।',
  },
  {
    id: 4,
    start: 26.0,
    end: 35.5,
    text: 'সাথে VSOL, BDCOM, C-Data, BTPON ও ATOP সহ ৭টি OLT-এর লাইভ ONU পাওয়ার ও ১ সেকেন্ডেই রিয়েল-টাইম অনলাইন স্ট্যাটাস।',
  },
  {
    id: 5,
    start: 35.5,
    end: 43.3,
    text: 'ইন্টারেক্টিভ GIS ফাইবার ম্যাপে প্রতিটি TJ বক্স, স্প্লিটার আর খালি পোর্ট দেখুন সরাসরি চোখের সামনে।',
  },
  {
    id: 6,
    start: 43.3,
    end: 51.8,
    text: 'মেয়াদ শেষের আগেই যাবে অটো রিমাইন্ডার। সময় শেষ হলেই অটো কাটঅফ, আর বিল দিলেই ১ সেকেন্ডে সংযোগ চালু।',
  },
  {
    id: 7,
    start: 51.8,
    end: 59.5,
    text: '৪-টিয়ার রিসেলার সিস্টেমে প্রতিটি ধাপের জন্য আলাদা প্যাকেজ রেট ও এরিয়া পারমিশন সেট করুন নিজের মতো করে।',
  },
  {
    id: 8,
    start: 59.5,
    end: 67.9,
    text: 'গ্রাহক রিচার্জ করলেই রিসেলার, ডিলার ও এজেন্টের প্রফিট মার্জিন অটোমেটিক ওয়ালেটে জমা হবে সম্পূর্ণ নির্ভুলভাবে।',
  },
  {
    id: 9,
    start: 67.9,
    end: 76.6,
    text: 'bKash, Nagad, Rocket বা Upay থেকে SMS আসা মাত্রই Merchant App নিজেই পেমেন্ট ম্যাচ করে গ্রাহকের লাইন চালু করে দেবে।',
  },
  {
    id: 10,
    start: 76.6,
    end: 84.6,
    text: 'আর গ্রাহকরাও ১-ক্লিক পে পোর্টাল ও সেলফ-কেয়ার অ্যাপে দেখতে পারবেন লাইভ স্পিড, লেজার পাওয়ার আর বিল হিস্ট্রি।',
  },
  {
    id: 11,
    start: 84.6,
    end: 93.5,
    text: 'রাউটার বা OLT ডাউন হলেই অটো WhatsApp অ্যালার্ট, এরিয়া আউটেজ মেসেজ আর ১-ক্লিকে ১৫-কলাম BTRC Excel রিপোর্ট।',
  },
  {
    id: 12,
    start: 93.5,
    end: 102,
    text: 'তাই আর দেরি কেন? আজই ফ্রি ডেমো দেখুন, আর মুগ্ধ ক্লাউডের সাথে আপনার ISP ব্যবসাকে নিয়ে যান নেক্সট লেভেলে।',
  },
];

export function getCueAudioUrl(voice: VoiceActorId, cueId: number): string {
  return `/promo-audio/${voice}-${String(cueId).padStart(2, '0')}.mp3`;
}
