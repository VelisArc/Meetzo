// Adds the two premium keys the native billing guard needs, in every locale.
//
// `storeNotReady` replaces the Razorpay sheet on a native build whose store key
// is not compiled in, and `billedBy` replaces the hardcoded "Razorpay Verified"
// badge, which promised a payment method the app was not using.
const fs = require("node:fs");
const path = require("node:path");

const STORE_NOT_READY = {
  en: "Purchases open as soon as Google Play billing is live for Meetzo.",
  hi: "Meetzo पर Google Play बिलिंग चालू होते ही खरीदारी शुरू हो जाएगी।",
  bn: "Meetzo-তে Google Play বিলিং চালু হওয়ামাত্র কেনা শুরু হবে।",
  de: "Käufe sind möglich, sobald die Google-Play-Abrechnung für Meetzo aktiv ist.",
  es: "Las compras se activarán cuando la facturación de Google Play esté disponible para Meetzo.",
  fr: "Les achats s'ouvriront dès que la facturation Google Play sera active pour Meetzo.",
  id: "Pembelian terbuka segera setelah penagihan Google Play aktif untuk Meetzo.",
  it: "Gli acquisti saranno disponibili quando la fatturazione di Google Play sarà attiva per Meetzo.",
  ja: "Meetzo で Google Play 請求が有効になるとすぐに購入できます。",
  ko: "Meetzo에 Google Play 결제가 활성화되면 바로 구매할 수 있습니다.",
  pt: "As compras abrem assim que a cobrança do Google Play estiver ativa para o Meetzo.",
  ru: "Покупки станут доступны, как только для Meetzo включена оплата через Google Play.",
  ta: "Meetzo-க்கு Google Play பில்லிங் இயங்கத் தொடங்கியவுடன் வாங்கலாம்.",
  te: "Meetzo కోసం Google Play బిల్లింగ్ ఆన్ అవగానే కొనడం మొదలవుతుంది.",
  th: "การซื้อจะเปิดทันทีที่ระบบเรียกเก็บเงินของ Google Play ใช้งานได้ใน Meetzo",
  tr: "Meetzo için Google Play faturalandırması açılır açılmaz satın alma mümkün olacak.",
  ur: "Meetzo پر Google Play بلنگ شروع ہوتے ہی خریداری شروع ہو جائے گی۔",
  vi: "Việc mua hàng mở ra ngay khi thanh toán Google Play hoạt động cho Meetzo.",
  zh: "Meetzo 启用 Google Play 付款后即可购买。",
  ar: "تفتح عمليات الشراء بمجرد تفعيل الفوترة عبر Google Play لتطبيق Meetzo.",
};

// Web checkout. The app is billed by Google Play, the website by Razorpay.
const BILLED_BY = {
  en: "Razorpay Verified",
  hi: "Razorpay सत्यापित",
  bn: "Razorpay যাচাইকৃত",
  de: "Razorpay verifiziert",
  es: "Razorpay verificado",
  fr: "Razorpay vérifié",
  id: "Diverifikasi Razorpay",
  it: "Razorpay verificato",
  ja: "Razorpay 認証済み",
  ko: "Razorpay 인증 완료",
  pt: "Razorpay verificado",
  ru: "Razorpay подтверждён",
  ta: "Razorpay சரிபார்க்கப்பட்டது",
  te: "Razorpay ధృవీకరించబడింది",
  th: "Razorpay ตรวจสอบแล้ว",
  tr: "Razorpay doğrulandı",
  ur: "Razorpay تصدیق شدہ",
  vi: "Đã xác minh Razorpay",
  zh: "Razorpay 已验证",
  ar: "Razorpay موثّق",
};

const GOOGLE_PLAY_BILLED = {
  en: "Billed by Google Play",
  hi: "Google Play से बिल",
  bn: "Google Play দ্বারে বিল",
  de: "Abrechnung über Google Play",
  es: "Facturado por Google Play",
  fr: "Facturé par Google Play",
  id: "Ditagih oleh Google Play",
  it: "Fatturato da Google Play",
  ja: "Google Play が課金",
  ko: "Google Play 결제",
  pt: "Cobrança pelo Google Play",
  ru: "Счёт выставляет Google Play",
  ta: "Google Play விளக்கம்",
  te: "Google Play బిల్లింగ్",
  th: "เรียกเก็บโดย Google Play",
  tr: "Google Play tarafından faturalandırılır",
  ur: "Google Play سے بل",
  vi: "Được tính tiền bởi Google Play",
  zh: "由 Google Play 计费",
  ar: "الفوترة عبر Google Play",
};

const FILES = {
  mobile: path.join(__dirname, "..", "meetzo-mobile", "messages"),
};

let touched = 0;
for (const [which, dir] of Object.entries(FILES)) {
  for (const locale of Object.keys(STORE_NOT_READY)) {
    const file = path.join(dir, `${locale}.json`);
    if (!fs.existsSync(file)) {
      console.log(`MISSING ${which}/${locale}`);
      continue;
    }
    const json = JSON.parse(fs.readFileSync(file, "utf8"));
    json.premium = json.premium || {};
    json.premium.storeNotReady = STORE_NOT_READY[locale];
    json.premium.billedByRazorpay = BILLED_BY[locale];
    json.premium.billedByGooglePlay = GOOGLE_PLAY_BILLED[locale];
    fs.writeFileSync(file, JSON.stringify(json, null, 2) + "\n");
    touched++;
  }
}
console.log(`premium keys written to ${touched} locale files`);
