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

export const PROMO_TOTAL_DURATION = 142.80; // 2:23 exact ffprobe-matched runtime

export const PROMO_SCENES: PromoScene[] = [
  {
    id: 1,
    start: 0,
    end: 17.4,
    timeRangeLabel: '০:০০ – ০:১৭',
    shortTitle: 'অল-ইন-ওয়ান প্ল্যাটফর্ম',
    badge: 'সিন ০১ • পরিচিতি',
    headline: 'বাংলাদেশের ISP ব্যবসার জন্য সম্পূর্ণ অটোমেটেড 3D ক্লাউড বিলিং ও নেটওয়ার্ক ইকোসিস্টেম',
  },
  {
    id: 2,
    start: 17.4,
    end: 36.5,
    timeRangeLabel: '০:১৭ – ০:৩৭',
    shortTitle: 'MikroTik, রিমোট রাউটার ও OLT',
    badge: 'সিন ০২ • নেটওয়ার্ক ও রিমোট রাউটার অটোমেশন',
    headline: 'পাবলিক IP ছাড়াই MikroTik VPN, ৬-ডিজিট কোডে রিমোট কাস্টমার রাউটার ও ৭টি OLT-এর ১৫ দিন লেজার হিস্ট্রি',
  },
  {
    id: 3,
    start: 36.5,
    end: 54.52,
    timeRangeLabel: '০:৩৭ – ০:৫৫',
    shortTitle: 'FTTH GIS ও অটো-কাটঅফ',
    badge: 'সিন ০৩ • ফাইবার ও বিলিং ইঞ্জিন',
    headline: 'FTTH GIS ফাইবার ম্যাপ, ১-ক্লিক বাল্ক রিনিউ, বকেয়া লেজার ও নির্ভুল অটো-কাটঅফ ইঞ্জিন',
  },
  {
    id: 4,
    start: 54.52,
    end: 71.44,
    timeRangeLabel: '০:৫৫ – ১:১১',
    shortTitle: '৪-টিয়ার রিসেলার ও রোল',
    badge: 'সিন ০৪ • রিসেলার ও টিম কন্ট্রোল',
    headline: '৪-টিয়ার রিসেলার অটো কমিশন ক্যাসকেড, ১০০% ডাটা প্রাইভেসি ও গ্রানুলার স্টাফ পারমিশন',
  },
  {
    id: 5,
    start: 71.44,
    end: 89.46,
    timeRangeLabel: '১:১১ – ১:২৯',
    shortTitle: 'bKash IPN ও Walled-Garden',
    badge: 'সিন ০৫ • স্মার্ট পেমেন্ট ইঞ্জিন',
    headline: 'অফিসিয়াল bKash Webhook, MFS SMS অটো-টপআপ ও Walled-Garden এক্সপায়ার্ড সেলফ-পে',
  },
  {
    id: 6,
    start: 89.46,
    end: 106.64,
    timeRangeLabel: '১:২৯ – ১:৪৭',
    shortTitle: 'WhatsApp NOC, হাই-ট্রাফিক ও BTRC',
    badge: 'সিন ০৬ • আউটেজ, হাই-ট্রাফিক ও রিপোর্ট',
    headline: 'অটো WhatsApp NOC অ্যালার্ট, হাই-ট্রাফিক ইউজার র‍্যাংকিং, টিকিট ও ১৫-কলাম BTRC Excel',
  },
  {
    id: 7,
    start: 106.64,
    end: 124.95,
    timeRangeLabel: '১:৪৭ – ২:০৫',
    shortTitle: 'কেন মুগ্ধ ব্যবহার করবেন?',
    badge: 'সিন ০৭ • কেন অন্য সফটওয়্যার ছাড়বেন?',
    headline: 'পুরোনো ISP সফটওয়্যার বনাম মুগ্ধ ক্লাউড — কেন হাজারো ISP এখন মুগ্ধতে শিফট করছে?',
  },
  {
    id: 8,
    start: 124.95,
    end: 142.8,
    timeRangeLabel: '২:০৫ – ২:২৩',
    shortTitle: 'শুরু করুন ও মাইগ্রেশন',
    badge: 'সিন ০৮ • ফ্রি ডেমো ও CTA',
    headline: '৫ মিনিটেই Excel থেকে মাইগ্রেশন — আজই আপনার ISP ব্যবসাকে নিয়ে যান নেক্সট লেভেলে',
  },
];

export const PROMO_SUBTITLES: SubtitleCue[] = [
  {
    id: 1,
    start: 0.0,
    end: 7.37,
    text: 'ম্যানুয়াল বিলিং, রাউটার জটিলতা আর হিসাবের গরমিল—এসব কি আপনার ISP ব্যবসার গ্রোথ আটকে দিচ্ছে?',
  },
  {
    id: 2,
    start: 7.37,
    end: 17.4,
    text: 'তাহলে বেছে নিন মুগ্ধ ক্লাউড—ISP অ্যাডমিন, ৪-টিয়ার রিসেলার, স্টাফ রোল, কাস্টমার পোর্টাল ও মোবাইল অ্যাপ সব এক প্ল্যাটফর্মে।',
  },
  {
    id: 3,
    start: 17.4,
    end: 27.09,
    text: 'পাবলিক IP ছাড়াই বিল্ট-ইন ক্লাউড VPN দিয়ে কানেক্ট করুন MikroTik v6 ও v7 রাউটার, সাথে Hotspot ভাউচার ও Remote Winbox।',
  },
  {
    id: 4,
    start: 27.09,
    end: 36.5,
    text: 'VSOL, BDCOM, C-Data ও ATOP-সহ ৭টি OLT যোগ করুন প্রাইভেট IP-তেই—দেখুন ১৫ দিনের লেজার হিস্ট্রি ও পন বদলালেও অটো-সিঙ্ক।',
  },
  {
    id: 5,
    start: 36.5,
    end: 45.64,
    text: 'ইন্টারেক্টিভ FTTH GIS ম্যাপে প্রতিটি TJ বক্স, স্প্লিটার পোর্ট, কাস্টমার লোকেশন আর পুরো ফাইবার রুট দেখুন চোখের সামনে।',
  },
  {
    id: 6,
    start: 45.64,
    end: 54.52,
    text: 'মেয়াদ শেষের আগেই যাবে রিমাইন্ডার; সময় শেষে অটো কাটঅফ, ১-ক্লিক বাল্ক রিনিউ, আর ডিউ-লেজারে প্রতিটি টাকার স্বচ্ছ হিসাব।',
  },
  {
    id: 7,
    start: 54.52,
    end: 63.21,
    text: '৪-টিয়ার রিসেলার সিস্টেমে ডিলার এবং এজেন্টের জন্য আলাদা প্যাকেজ রেট সেট করুন—রিচার্জ করলেই সবার লাভ অটো ওয়ালেটে জমা।',
  },
  {
    id: 8,
    start: 63.21,
    end: 71.44,
    text: 'এছাড়াও গ্রানুলার স্টাফ পারমিশন এবং শতভাগ ডেটা প্রাইভেসি আইসোলেশন থাকায় কেউ কারো গ্রাহক বা হিসাব দেখতে পারবে না।',
  },
  {
    id: 9,
    start: 71.44,
    end: 80.99,
    text: 'অফিসিয়াল bKash Merchant Webhook ও Merchant App-এ bKash, Nagad, Rocket, Upay SMS থেকেই অটো ইনভয়েস পে ও লাইন রিকানেক্ট।',
  },
  {
    id: 10,
    start: 80.99,
    end: 89.46,
    text: 'গ্রাহকের লাইন এক্সপায়ার্ড হলেও Walled-Garden পোর্টাল দিয়ে নেট ছাড়াই নিজে বিল পরিশোধ করে সাথে সাথে ইন্টারনেট চালু করতে পারবেন।',
  },
  {
    id: 11,
    start: 89.46,
    end: 98.07,
    text: 'রাউটার বা OLT ডাউন হলেই নিজের নম্বর থেকে যাবে অটো WhatsApp NOC অ্যালার্ট, আর এরিয়া আউটেজ মেসেজ পাঠান ১ ক্লিকে।',
  },
  {
    id: 12,
    start: 98.07,
    end: 106.64,
    text: 'সাথে মাসিক হাই-ট্রাফিক ইউজার র‍্যাংকিং, সাপোর্ট টিকিটিং, গ্রাহক অ্যাপ আর ১-ক্লিকে ১৫-কলাম BTRC মাসিক Excel রিপোর্ট।',
  },
  {
    id: 13,
    start: 106.64,
    end: 115.3,
    text: 'অন্যান্য পুরোনো সফটওয়্যারে লাগে পাবলিক IP, ম্যানুয়াল বিকাশ ভেরিফিকেশন, আর ৫ থেকে ১০ মিনিট পরপর ধীরগতির পোলিং।',
  },
  {
    id: 14,
    start: 115.3,
    end: 124.95,
    text: 'অথচ মুগ্ধতে পাবলিক IP ঝামেলা নেই, আছে ১-সেকেন্ডে লাইভ স্ট্যাটাস, ১৫ দিনের লেজার হিস্ট্রি, হাই-ট্রাফিক মনিটরিং আর ফুল অটোমেশন।',
  },
  {
    id: 15,
    start: 124.95,
    end: 134.4,
    text: 'ছোট লোকাল ISP থেকে শুরু করে হাজারো গ্রাহকের বড় নেটওয়ার্ক—সবকিছুর জন্যই মুগ্ধ দেবে স্পিড, নিরাপত্তা আর সম্পূর্ণ অটোমেশন।',
  },
  {
    id: 16,
    start: 134.4,
    end: 142.8,
    text: 'তাই আজই পুরোনো সফটওয়্যারের ঝামেলা ছেড়ে মুগ্ধ ক্লাউডের ফ্রি ডেমো নিন, আর আপনার ISP ব্যবসাকে নিয়ে যান নেক্সট লেভেলে।',
  },
];

export function getCueAudioUrl(voice: VoiceActorId, cueId: number): string {
  return `/promo-audio/${voice}-${String(cueId).padStart(2, '0')}.mp3`;
}
