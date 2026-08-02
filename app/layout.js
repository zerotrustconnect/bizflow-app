import "./globals.css";

export const metadata = {
  title: "Juice and Chat Junction",
  description: "Juice and Chat Junction — fresh juices, chaat and more. Live menu and prices.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
