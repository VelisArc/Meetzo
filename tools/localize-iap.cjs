const fs = require("fs");
const path = require("path");
const dir = path.resolve(__dirname, "..", "meetzo-mobile", "messages");
const T = {
  en: ["Secure billing through Google Play / App Store.", "Restore purchases"],
  hi: ["Google Play / App Store के माध्यम से सुरक्षित बिलिंग।", "खरीदारी पुनर्स्थापित करें"],
  es: ["Pago seguro a través de Google Play / App Store.", "Restaurar compras"],
  fr: ["Facturation sécurisée via Google Play / App Store.", "Restaurer les achats"],
  de: ["Sichere Abrechnung über Google Play / App Store.", "Käufe wiederherstellen"],
  pt: ["Cobrança segura via Google Play / App Store.", "Restaurar compras"],
  it: ["Pagamento sicuro tramite Google Play / App Store.", "Ripristina acquisti"],
  ru: ["Безопасная оплата через Google Play / App Store.", "Восстановить покупки"],
  ar: ["فوترة آمنة عبر Google Play / متجر التطبيقات.", "استعادة المشتريات"],
  zh: ["通过 Google Play / App Store 安全结算。", "恢复购买"],
  ja: ["Google Play / App Store による安全な決済。", "購入を復元"],
  ko: ["Google Play / App Store를 통한 안전한 결제.", "구매 복원"],
  tr: ["Google Play / App Store üzerinden güvenli ödeme.", "Satın alımları geri yükle"],
  id: ["Pembayaran aman melalui Google Play / App Store.", "Pulihkan pembelian"],
  vi: ["Thanh toán an toàn qua Google Play / App Store.", "Khôi phục giao dịch"],
  th: ["ชำระเงินอย่างปลอดภัยผ่าน Google Play / App Store", "กู้คืนการซื้อ"],
  bn: ["Google Play / App Store-এর মাধ্যমে নিরাপদ বিলিং।", "কেনাকাটা পুনরুদ্ধার করুন"],
  ta: ["Google Play / App Store வழியாக பாதுகாப்பான பில்லிங்.", "வாங்குதல்களை மீட்டமை"],
  te: ["Google Play / App Store ద్వారా సురక్షిత బిల్లింగ్.", "కొనుగోళ్లను పునరుద్ధరించండి"],
  ur: ["Google Play / App Store کے ذریعے محفوظ بلنگ۔", "خریداریاں بحال کریں"],
};
for (const file of fs.readdirSync(dir)) {
  if (!file.endsWith(".json")) continue;
  const locale = path.basename(file, ".json");
  const full = path.join(dir, file);
  const data = JSON.parse(fs.readFileSync(full, "utf8"));
  const [storeBilling, restorePurchases] = T[locale] || T.en;
  data.premium.storeBilling = storeBilling;
  data.premium.restorePurchases = restorePurchases;
  fs.writeFileSync(full, JSON.stringify(data, null, 2) + "\n");
}
console.log("iap strings added");
