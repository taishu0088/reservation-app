import { ImageResponse } from "next/og";

export const size = { width: 512, height: 512 };
export const contentType = "image/png";

export default function Icon() {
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
          fontSize: 340,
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
