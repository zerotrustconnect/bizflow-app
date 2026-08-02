import "./globals.css";

export const metadata = {
  title: "Juice & Chaat Junction",
  description: "Fresh juices, chaat and more. Live menu and prices.",
  openGraph: {
    title: "Juice & Chaat Junction",
    description: "Fresh juices, chaat and more. Live menu and prices.",
    siteName: "Juice & Chaat Junction",
    type: "website",
  },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
