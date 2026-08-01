import "./globals.css";

export const metadata = {
  title: "BizFlow — Business Management",
  description: "Menu display, point of sale, expenses and profit tracking for small shops",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
