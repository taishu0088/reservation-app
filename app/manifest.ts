import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "長谷川Times",
    short_name: "長谷川Times",
    description: "家族で車を共有予約する長谷川Times。割り勘管理もできます。",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffd400",
    icons: [
      {
        src: "/icon",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
    ],
  };
}
