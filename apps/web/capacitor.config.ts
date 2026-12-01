import type { CapacitorConfig } from "@capacitor/cli";

// Uygulama, web sürümünün aynısını yerel dosyalardan açar ve canlı sunucuya bağlanır (.env.app).
const config: CapacitorConfig = {
  appId: "com.dorukplays.vampirkoylu",
  appName: "Vampir Köylü",
  webDir: "dist-app",
  backgroundColor: "#0d0910",
  android: { allowMixedContent: false },
  ios: { contentInset: "never", backgroundColor: "#0d0910" },
};

export default config;
