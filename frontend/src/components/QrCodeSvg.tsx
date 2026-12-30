import React, { useEffect, useState } from "react";
import QRCode from "qrcode";

interface Props {
  value: string;
  size?: number;
  className?: string;
}

export const QrCodeSvg: React.FC<Props> = ({ value, size = 180, className }) => {
  const [svg, setSvg] = useState<string>("");

  useEffect(() => {
    let active = true;
    QRCode.toString(value, {
      type: "svg",
      margin: 2,
      width: size,
      color: {
        dark: "#141834",
        light: "#fdf7ea",
      },
    })
      .then((res) => {
        if (active) setSvg(res);
      })
      .catch(() => {
        if (active) setSvg("");
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!svg) return <div className={`qr-box ${className ?? ""}`} style={{ width: size, height: size }} />;
  return (
    <div
      className={`qr-box ${className ?? ""}`}
      style={{ width: size, height: size }}
      dangerouslySetInnerHTML={{ __html: svg }}
      aria-label="QR-код комнаты"
    />
  );
};
