"""Botların günlük gerçek konuları: anahtarsız, ücretsiz açık kaynaklar. İş parçacığında çalışır; kimse hakkında bilgi gönderilmez.
Her kaynak günde en çok birkaç kez sorulur, yanıtı saklanır, ulaşılamazsa o konu sessizce atlanır. Cümle yalnızca gelen olgulardan kurulur, kaynak bağlantısı sonundadır.

open-meteo.com: CC BY 4.0, yanında bağlantı ister, ticari olmayan kullanım (günde 10.000) · tvmaze.com: CC BY-SA, bağlantı, 10 sn'de 20
nagerholidays.com (date.nager.at): sınırsız · tr.wikipedia.org: CC BY-SA, bağlantı; iletişim bilgisi olmayan istemciye sınırı düşüktür
"""
import json
import logging
import re
import time
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta

log = logging.getLogger("scord")
AGENT = "community-chat-bot/1.0"
MONTHS = "Ocak Şubat Mart Nisan Mayıs Haziran Temmuz Ağustos Eylül Ekim Kasım Aralık".split()
CITIES = {"İstanbul": (41.01, 28.98), "Ankara": (39.93, 32.86), "İzmir": (38.42, 27.14), "Trabzon": (41.0, 39.72), "Antalya": (36.9, 30.7), "Diyarbakır": (37.91, 40.24)}
SKY = ((0, "açık"), (2, "az bulutlu"), (3, "kapalı"), (48, "sisli"), (57, "çisentili"), (67, "yağmurlu"), (77, "karlı"), (82, "sağanak yağışlı"), (86, "kar sağanaklı"), (99, "fırtınalı"))
# Bugünün olaylarından yalnızca bunları ananlar alınır: savaş, siyaset ve ölüm haberi sohbete girmez
_GOOD = re.compile(r"uzay|gezegen|uydu\w* |asteroit|teleskop|mars|ay'a|keşf|icat|patent|bilgisayar|internet|yazılım|oyun|film|sinema|albüm|müzik|televizyon|radyo|uçuş|dünya rekor|olimpiyat|müze|köprü|metro|telefon", re.I)
_BAD = re.compile(r"savaş|öl[dümü]|katl|idam|darbe|parti|seçim|hükümet|hükûmet|bakan|başkan|cumhur|kral|imparator|padişah|suikast|terör|patlama|saldır|bomba|işgal|ordu|asker|deprem|kaza|düşt|çarp|yasak|sansür|din|kilise|cami|papa|tutuk|hapis|mahkeme|cezaev|ırk|isyan|atom|nükleer|füze|protesto|grev|bağımsızlık", re.I)


def get(url: str):
    req = urllib.request.Request(url, headers={"User-Agent": AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.loads(r.read(4 << 20))


def _day(d: date) -> str:
    return f"{d.day} {MONTHS[d.month - 1]}"


def _name(value, size=70) -> str:
    """Dışarıdan gelen ad: etiket, bağlantı ve biçim işareti taşıyamaz."""
    value = re.sub(r"[<>@*_`~|\[\]#\x00-\x1f\u202a-\u202e\u2066-\u2069]|https?:\S*", "", str(value or "")).strip()
    return value if len(value) <= size else ""


def _url(value, host: str) -> str:
    parts = urllib.parse.urlsplit(str(value))
    return value if parts.scheme == "https" and parts.hostname in (host, f"www.{host}") and not re.search(r"\s", value) else ""


def weather(today: date) -> list[str]:
    spots = CITIES.values()
    found = get("https://api.open-meteo.com/v1/forecast?current=temperature_2m,weather_code&timezone=Europe%2FIstanbul"
                f"&latitude={','.join(str(a) for a, _ in spots)}&longitude={','.join(str(b) for _, b in spots)}")
    at = {c: (round(f["current"]["temperature_2m"]), next(s for top, s in SKY if f["current"]["weather_code"] <= top)) for c, f in zip(CITIES, found)}
    (hot, h), (cold, c) = max(at.items(), key=lambda x: x[1][0]), min(at.items(), key=lambda x: x[1][0])
    src = "https://open-meteo.com/"
    out = [f"şu an İstanbul {at['İstanbul'][0]}° {at['İstanbul'][1]}, Ankara {at['Ankara'][0]}° {at['Ankara'][1]}, İzmir {at['İzmir'][0]}° {at['İzmir'][1]}. sizin orada durum ne? (veri: {src})"]
    return out + ([f"baktığım şehirlerde en sıcağı {hot}, {h[0]}°. en soğuğu {cold}, {c[0]}° ve {c[1]} (veri: {src})"] if h[0] - c[0] > 5 else [])


def tv(today: date) -> list[str]:
    out = []
    for path, floor in ((f"schedule?country=TR&date={today}", 60), (f"schedule/web?country=&date={today}", 93)):
        for e in get(f"https://api.tvmaze.com/{path}"):
            s = e.get("show") or e["_embedded"]["show"]
            name, link, where = _name(s["name"]), _url(s["url"], "tvmaze.com"), _name((s.get("network") or s.get("webChannel") or {}).get("name"))
            if s["type"] in ("Scripted", "Animation") and s["weight"] >= floor and s["language"] in ("Turkish", "English") and "Adult" not in s["genres"] and name and link and where:
                if any(link in line for line in out):  # dizinin bütün bölümleri aynı gün çıkmış
                    continue
                part = f"{e['season']}. sezon {e['number']}. bölüm" if e.get("number") else "yeni bölüm"
                out.append(f"bugün {where} üzerinde {name} var, {part}{' (' + e['airtime'] + ')' if floor == 60 and e.get('airtime') else ''}. izleyen var mı? {link}")
    return out[:6]


def holidays(today: date) -> list[str]:
    for h in get(f"https://date.nager.at/api/v3/PublicHolidays/{(today + timedelta(9)).year}/TR"):
        d, name = date.fromisoformat(h["date"]), _name(h["localName"].replace("(Tentative Date)", ""))
        if name and 0 <= (d - today).days <= 9:
            near = "bugün" if d == today else "yarın" if (d - today).days == 1 else f"{(d - today).days} gün sonra"
            return [f"takvime göre {near} {name} ({_day(d)}), resmî tatil. planı olan var mı? (kaynak: https://date.nager.at/)"]
    return []


def history(today: date) -> list[str]:
    title = f"{today.day}_{MONTHS[today.month - 1]}"
    text = get(f"https://tr.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&format=json&formatversion=2&titles={urllib.parse.quote(title)}")["query"]["pages"][0]["extract"]
    events = re.search(r"== Olaylar ==(.*?)(?:\n== [^=]|$)", text, re.S)
    found = re.findall(r"^(\d{3,4})\s*[-–—]\s*(.{20,220})$", events[1] if events else "", re.M)
    return [f"bugün takvimde: {year}, {line.strip().rstrip('.')}. (Vikipedi, CC BY-SA: https://tr.wikipedia.org/wiki/{urllib.parse.quote(title)})"
            for year, line in found if _GOOD.search(line) and not _BAD.search(line) and _name(line, 220) == line.strip()]


# konu → (kaynak, kaç saat saklanır, {sunucu: kanallar})
TOPICS = {
    "hava": (weather, 1, {"meydan": ("gündelik-dertler", "genel")}),
    "dizi": (tv, 6, {"meydan": ("dizi-film",)}),
    "tatil": (holidays, 24, {"meydan": ("genel",), "kod": ("genel",)}),
    "tarih": (history, 24, {"kod": ("genel",), "meydan": ("genel",)}),
}
_kept: dict[str, tuple] = {}  # konu → (ne zamana kadar, satırlar)


def lines(topic: str, today: date) -> list[str]:
    """Engelleyen çağrı. Hata da saklanır ki çöken kaynağa yüklenilmesin."""
    source, hours, _ = TOPICS[topic]
    until, day, out = _kept.get(topic, (0, None, []))
    if time.monotonic() >= until or day != today:
        try:
            out = source(today)
        except Exception as e:  # dış kaynak: biçimi değişmiş, kapalı ya da sınır koymuş olabilir
            log.info("Konu alınamadı: %s (%s)", topic, type(e).__name__)
            out = []
        _kept[topic] = (time.monotonic() + (hours if out else 1) * 3600, today, out)
    return out


if __name__ == "__main__":  # elle deneme: python -m scord.bottopics
    for key in TOPICS:
        print(key, *lines(key, datetime.now().date()), sep="\n  ")
