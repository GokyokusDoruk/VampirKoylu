// Kendi anons kayıtlarının (apps/web/public/audio/narration/<ANONS>.mp3 | .wav) sürelerini ölçüp
// motora yazar; böylece sayaç ve şarkılar kaydın bitmesini bekler. Kayıt yoksa boş dosya yazılır.
const fs = require("fs");
const path = require("path");
const web = path.resolve(__dirname, "..");
const dir = path.join(web, "public", "audio", "narration");
const out = path.resolve(web, "..", "..", "packages", "engine", "src", "clipDurations.generated.ts");

const BR = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const SR = [44100, 48000, 32000];

function mp3Seconds(b) {
  let i = 0;
  if (b.slice(0, 3).toString() === "ID3") i = 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]);
  let t = 0;
  while (i < b.length - 4) {
    if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) { i++; continue; }
    const br = BR[b[i + 2] >> 4] * 1000, sr = SR[(b[i + 2] >> 2) & 3], pad = (b[i + 2] >> 1) & 1;
    if (!br || !sr) { i++; continue; }
    i += Math.floor((144 * br) / sr) + pad;
    t += 1152 / sr;
  }
  return t;
}

function wavSeconds(b) {
  if (b.slice(0, 4).toString() !== "RIFF") return 0;
  let p = 12, byteRate = 0, dataLen = 0;
  while (p + 8 <= b.length) {
    const id = b.slice(p, p + 4).toString(), len = b.readUInt32LE(p + 4);
    if (id === "fmt ") byteRate = b.readUInt32LE(p + 16);
    if (id === "data") { dataLen = Math.min(len, b.length - p - 8); break; }
    p += 8 + len + (len % 2);
  }
  return byteRate ? dataLen / byteRate : 0;
}

const result = {};
if (fs.existsSync(dir)) {
  for (const f of fs.readdirSync(dir)) {
    const m = /^(.+)\.(mp3|wav)$/i.exec(f);
    if (!m) continue;
    const buf = fs.readFileSync(path.join(dir, f));
    const sec = m[2].toLowerCase() === "mp3" ? mp3Seconds(buf) : wavSeconds(buf);
    if (sec > 0) result[m[1]] = Math.round(sec * 1000) + 300; // 0,3 sn pay
  }
}
const body = Object.entries(result).map(([k, v]) => `  ${k}: ${v},`).join("\n");
fs.writeFileSync(out, `// Bu dosya \`pnpm voice\` ile üretilir (apps/web/public/audio/narration altındaki kayıtların süreleri).\n// Kayıt yoksa boştur ve robot sesin tahmini süreleri kullanılır.\nexport const GENERATED_CLIP_MS: Record<string, number> = {${body ? "\n" + body + "\n" : ""}};\n`);
console.log("anons kayıtları:", Object.keys(result).length ? Object.keys(result).join(", ") : "yok (robot ses kullanılacak)");
