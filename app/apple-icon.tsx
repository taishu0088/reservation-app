import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#ffd400",
          color: "#111111",
          fontSize: 120,
          fontWeight: 900,
          fontStyle: "italic",
          fontFamily: "Arial, sans-serif",
        }}
      >
        T
      </div>
    ),
    size
  );
}
