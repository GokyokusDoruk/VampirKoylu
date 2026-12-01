// Yerel uygulama simgelerini assets/ içindeki PNG'lerden üretir (Android mipmap + iOS AppIcon).
const sharp = require("sharp");
const fs = require("fs");
const path = require("path");
const web = process.argv[2] ?? path.resolve(__dirname, "..");
const A = (f) => path.join(web, "assets", f);
const svg = fs.readFileSync(path.join(web, "public", "icon.svg"));
(async () => {
  await sharp(svg, { density: 1200 }).resize(1024, 1024).flatten({ background: "#0d0910" }).removeAlpha().png().toFile(A("icon-only.png"));
  const res = path.join(web, "android/app/src/main/res");
  const sizes = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
  for (const [d, s] of Object.entries(sizes)) {
    const dir = path.join(res, `mipmap-${d}`);
    if (!fs.existsSync(dir)) continue;
    await sharp(A("icon-only.png")).resize(s, s).png().toFile(path.join(dir, "ic_launcher.png"));
    await sharp(A("icon-only.png")).resize(s, s).composite([{ input: Buffer.from(`<svg width="${s}" height="${s}"><circle cx="${s / 2}" cy="${s / 2}" r="${s / 2}" fill="#fff"/></svg>`), blend: "dest-in" }]).png().toFile(path.join(dir, "ic_launcher_round.png"));
    const fg = Math.round(s * 2.25); // adaptive icon katmanı 108dp
    await sharp(A("icon-foreground.png")).resize(fg, fg).png().toFile(path.join(dir, "ic_launcher_foreground.png"));
  }
  const bgXml = path.join(res, "values", "ic_launcher_background.xml");
  if (fs.existsSync(bgXml)) fs.writeFileSync(bgXml, '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0D0910</color>\n</resources>\n');
  const ios = path.join(web, "ios/App/App/Assets.xcassets/AppIcon.appiconset");
  if (fs.existsSync(ios)) {
    const name = fs.readdirSync(ios).find((f) => f.endsWith(".png")) ?? "AppIcon-512@2x.png";
    await sharp(A("icon-only.png")).resize(1024, 1024).png().toFile(path.join(ios, name));
  }
  console.log("ok");
})();
