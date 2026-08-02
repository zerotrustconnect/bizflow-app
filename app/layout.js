import "./globals.css";

export const metadata = {
  title: "Juice and Chat Junction",
  description: "Fresh juices, chaat and more. Live menu and prices.",
  openGraph: {
    title: "Juice and Chat Junction",
    description: "Fresh juices, chaat and more. Live menu and prices.",
    siteName: "Juice and Chat Junction",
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
