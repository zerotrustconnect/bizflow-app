import "./globals.css";
import ConfirmProvider from "@/components/ConfirmProvider";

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

export const viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0f766e",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <ConfirmProvider>{children}</ConfirmProvider>
      </body>
    </html>
  );
}
