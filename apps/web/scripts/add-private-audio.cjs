// Yalnızca uygulama derlemesine (dist-app) özel sesleri ekler. Web derlemesine (dist) dokunmaz,
// böylece bu dosyalar siteye yüklenmez. Klasör yoksa sessizce geçer.
const fs = require("fs");
const path = require("path");
const web = path.resolve(__dirname, "..");
const from = path.join(web, "private-audio");
if (fs.existsSync(from)) {
  const to = path.join(web, "dist-app", "audio");
  fs.mkdirSync(to, { recursive: true });
  for (const f of fs.readdirSync(from)) fs.copyFileSync(path.join(from, f), path.join(to, f));
  console.log("özel sesler uygulama derlemesine eklendi:", fs.readdirSync(from).join(", "));
}
