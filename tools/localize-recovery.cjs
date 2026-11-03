const fs = require("fs");
const path = require("path");
const root = path.resolve(__dirname, "..");
const dirs = [path.join(root, "meetzo-web", "messages"), path.join(root, "meetzo-mobile", "messages")];
const T = {
  en: ["Couldn't complete that action. Please try again.", "Purchase received. It may take a moment to activate."],
  hi: ["यह कार्रवाई पूरी नहीं हो सकी। कृपया दोबारा प्रयास करें।", "खरीद प्राप्त हुई। सक्रिय होने में थोड़ा समय लग सकता है।"],
  es: ["No se pudo completar esa acción. Inténtalo de nuevo.", "Compra recibida. Puede tardar un momento en activarse."],
  fr: ["Impossible de terminer cette action. Réessayez.", "Achat reçu. L'activation peut prendre un instant."],
  de: ["Aktion konnte nicht abgeschlossen werden. Bitte erneut versuchen.", "Kauf erhalten. Die Aktivierung kann einen Moment dauern."],
  pt: ["Não foi possível concluir essa ação. Tente novamente.", "Compra recebida. Pode levar um momento para ativar."],
  it: ["Impossibile completare l'azione. Riprova.", "Acquisto ricevuto. L'attivazione può richiedere un momento."],
  ru: ["Не удалось выполнить действие. Попробуйте ещё раз.", "Покупка получена. Активация может занять некоторое время."],
  ar: ["تعذّر إكمال هذا الإجراء. حاول مرة أخرى.", "تم استلام الشراء. قد يستغرق التفعيل لحظة."],
  zh: ["无法完成该操作，请重试。", "已收到购买，激活可能需要片刻。"],
  ja: ["操作を完了できませんでした。もう一度お試しください。", "購入を受け付けました。有効化に少し時間がかかる場合があります。"],
  ko: ["작업을 완료하지 못했습니다. 다시 시도해 주세요.", "구매가 접수되었습니다. 활성화에 잠시 걸릴 수 있습니다."],
  tr: ["İşlem tamamlanamadı. Lütfen tekrar deneyin.", "Satın alma alındı. Etkinleşmesi biraz sürebilir."],
  id: ["Tindakan tidak dapat diselesaikan. Coba lagi.", "Pembelian diterima. Aktivasi mungkin butuh beberapa saat."],
  vi: ["Không thể hoàn tất thao tác. Vui lòng thử lại.", "Đã nhận giao dịch. Có thể mất một lúc để kích hoạt."],
  th: ["ดำเนินการไม่สำเร็จ โปรดลองอีกครั้ง", "ได้รับการซื้อแล้ว อาจใช้เวลาสักครู่ในการเปิดใช้งาน"],
  bn: ["কাজটি সম্পন্ন করা যায়নি। আবার চেষ্টা করুন।", "ক্রয় পাওয়া গেছে। সক্রিয় হতে কিছু সময় লাগতে পারে।"],
  ta: ["செயலை முடிக்க முடியவில்லை. மீண்டும் முயற்சிக்கவும்.", "வாங்குதல் பெறப்பட்டது. செயல்படுத்த சிறிது நேரம் ஆகலாம்."],
  te: ["ఆ చర్యను పూర్తి చేయలేకపోయాం. దయచేసి మళ్లీ ప్రయత్నించండి.", "కొనుగోలు అందింది. సక్రియం కావడానికి కొంత సమయం పట్టవచ్చు."],
  ur: ["یہ عمل مکمل نہیں ہو سکا۔ دوبارہ کوشش کریں۔", "خریداری موصول ہو گئی۔ فعال ہونے میں کچھ وقت لگ سکتا ہے۔"],
};
let n = 0;
for (const dir of dirs) {
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith(".json")) continue;
    const locale = path.basename(file, ".json");
    const full = path.join(dir, file);
    const data = JSON.parse(fs.readFileSync(full, "utf8"));
    const [actionFailed, storePending] = T[locale] || T.en;
    data.chat.actionFailed = actionFailed;
    data.premium.storePending = storePending;
    fs.writeFileSync(full, JSON.stringify(data, null, 2) + "\n");
    n++;
  }
}
console.log("updated", n);
