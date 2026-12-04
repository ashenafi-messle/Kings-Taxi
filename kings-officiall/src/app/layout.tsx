import type { Metadata } from 'next';
import './globals.css';
import { Navbar } from '@/components/Navbar';
import { Footer } from '@/components/Footer';
import { siteConfig } from '@/config/siteConfig';
import { brandAssets } from '@/config/brandAssets';

export const metadata: Metadata = {
  metadataBase: new URL(siteConfig.siteUrl),
  title: 'Kings Taxi | Gondar Ride, Tourism & Hotel Services',
  description:
    'Discover a smarter way to move around Gondar, Ethiopia. Book reliable taxi rides, explore Gondar heritage tours, and reserve participating hotels on one connected platform.',
  keywords: [
    'Kings Taxi',
    'Gondar Taxi',
    'Ethiopia Ride Hailing',
    'Gondar Heritage Tours',
    'Gondar Hotels',
    'Ardab Tech Solutions',
  ],
  icons: {
    icon: brandAssets.platformLogo,
    apple: brandAssets.platformLogo,
  },
  openGraph: {
    title: 'Kings Taxi | Gondar Ride, Tourism & Hotel Services',
    description:
      'Connected taxi, heritage tourism, and hotel booking platform serving Gondar, Ethiopia.',
    url: siteConfig.siteUrl,
    siteName: 'Kings Taxi',
    images: [
      {
        url: brandAssets.hero,
        width: 1200,
        height: 630,
        alt: 'Kings Taxi Gondar Mobility Platform',
      },
    ],
    locale: 'en_US',
    type: 'website',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="d-flex flex-column min-vh-100">
        <Navbar />
        <main className="flex-grow-1">{children}</main>
        <Footer />
      </body>
    </html>
  );
}
