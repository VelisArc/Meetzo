const fs = require("fs");
const path = require("path");
const root = path.resolve(__dirname, "..");
const dirs = [path.join(root, "meetzo-web", "messages"), path.join(root, "meetzo-mobile", "messages")];
const T = {
  en: ["Premium badge", "24-hour profile boost included"],
  hi: ["प्रीमियम बैज", "24-घंटे प्रोफ़ाइल बूस्ट शामिल"],
  es: ["Insignia premium", "Impulso de perfil de 24 h incluido"],
  fr: ["Badge Premium", "Boost de profil de 24 h inclus"],
  de: ["Premium-Abzeichen", "24-Stunden-Profil-Boost inklusive"],
  pt: ["Selo premium", "Impulso de perfil de 24 h incluído"],
  it: ["Badge Premium", "Boost profilo di 24 h incluso"],
  ru: ["Премиум-значок", "Буст профиля на 24 часа включён"],
  ar: ["شارة مميزة", "دفعة ملف شخصي لمدة 24 ساعة مضمنة"],
  zh: ["高级徽章", "包含 24 小时资料曝光"],
  ja: ["プレミアムバッジ", "24時間プロフィールブースト付き"],
  ko: ["프리미엄 배지", "24시간 프로필 부스트 포함"],
  tr: ["Premium rozet", "24 saatlik profil öne çıkarma dahil"],
  id: ["Lencana premium", "Boost profil 24 jam termasuk"],
  vi: ["Huy hiệu Premium", "Bao gồm đẩy hồ sơ 24 giờ"],
  th: ["ป้ายพรีเมียม", "รวมบูสต์โปรไฟล์ 24 ชั่วโมง"],
  bn: ["প্রিমিয়াম ব্যাজ", "২৪ ঘণ্টার প্রোফাইল বুস্ট অন্তর্ভুক্ত"],
  ta: ["பிரீமியம் பேட்ஜ்", "24 மணி நேர சுயவிவர பூஸ்ட் உட்பட"],
  te: ["ప్రీమియం బ్యాడ్జ్", "24 గంటల ప్రొఫైల్ బూస్ట్ చేర్చబడింది"],
  ur: ["پریمیم بیج", "24 گھنٹے کا پروفائل بوسٹ شامل"],
};
let n = 0;
for (const dir of dirs) {
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith(".json")) continue;
    const locale = path.basename(file, ".json");
    const full = path.join(dir, file);
    const data = JSON.parse(fs.readFileSync(full, "utf8"));
    const [badge, boost] = T[locale] || T.en;
    data.premium.planFeatures.premiumBadge = badge;
    data.premium.planFeatures.boostIncluded = boost;
    fs.writeFileSync(full, JSON.stringify(data, null, 2) + "\n");
    n++;
  }
}
console.log("updated", n);
