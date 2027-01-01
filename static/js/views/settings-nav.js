// Ayar bölümleri: komut paleti de listeler, bu yüzden ağır settings.js dosyasından ayrıdır.
export const NAV = [
  ["Hesap", [["hesap", "Hesabım", "user"], ["profil", "Profil", "pencil"], ["gizlilik", "Gizlilik", "shield"]]],
  ["Uygulama", [["gorunum", "Görünüm", "palette"], ["sohbet", "Sohbet ve çeviri", "message-circle"], ["ses", "Ses ve görüntü", "mic"], ["bildirim", "Bildirimler", "bell"], ["eklenti", "Eklentiler", "zap"], ["kisayol", "Klavye kısayolları", "keyboard"], ["hakkinda", "Hakkında", "info"], ["site", "Site yönetimi", "crown"]]],
];
export const SECTIONS = NAV.flatMap(([, items]) => items);
