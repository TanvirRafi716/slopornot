import type { Metadata, Viewport } from 'next';
import { Analytics } from '@vercel/analytics/next';
import { Bricolage_Grotesque, IBM_Plex_Mono } from 'next/font/google';
import './globals.css';

const bricolage = Bricolage_Grotesque({
  subsets: ['latin'],
  axes: ['opsz', 'wdth'],
  variable: '--font-sans',
  display: 'swap',
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-mono',
  display: 'swap',
});

export const viewport: Viewport = {
  themeColor: '#ebeef0',
};

export const metadata: Metadata = {
  metadataBase: new URL('https://slopeornot.vercel.app'),
  title: 'SlopOrNot - Design and Code Pattern Auditor',
  description:
    'Paste a URL, drop a screenshot, or inspect a git diff to audit rendered DOM patterns, copy habits, and viewport pixels.',
  verification: {
    google: 'S4TfburDT3gdvSVTKmbHMgAiYSxlKbX3bQUFtGNXbck',
  },
  alternates: {
    canonical: '/',
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${bricolage.variable} ${ibmPlexMono.variable}`}>
      <body>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
