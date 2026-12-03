import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Image Compressor — Shrink JPG, PNG & WebP in Your Browser",
  description:
    "Compress images up to 90% smaller without uploading them anywhere. Drag & drop, pick a quality, resize, convert to WebP or JPEG — free, instant, private. Everything runs in your browser.",
  keywords: [
    "image compressor",
    "compress images online",
    "jpg compressor",
    "png compressor",
    "webp converter",
    "reduce image size",
    "free image optimizer",
  ],
  openGraph: {
    title: "Image Compressor — Shrink Images Without Uploading Them",
    description:
      "Drag in your images, pick a quality, download them up to 90% smaller. Free, instant, 100% private — nothing ever leaves your browser.",
    type: "website",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-slate-50 text-slate-900 antialiased">{children}</body>
    </html>
  );
}
