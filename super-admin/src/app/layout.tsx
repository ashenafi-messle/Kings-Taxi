import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Kings Taxi | Administrator Sign In',
  description: 'Restricted administrator portal.',
  robots: {
    index: false,
    follow: false,
    noarchive: true,
    googleBot: { index: false, follow: false, noimageindex: true },
  },
  icons: {
    icon: '/branding/kings-taxi-official-auth-logo.jpg',
    apple: '/branding/kt-crown-app-icon.png',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </head>
      <body>{children}</body>
    </html>
  );
}
