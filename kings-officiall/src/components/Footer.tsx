import React from 'react';
import Link from 'next/link';
import { siteConfig } from '@/config/siteConfig';
import { AppDownloadButton } from './AppDownloadButton';
import { brandAssets } from '@/config/brandAssets';

export const Footer: React.FC = () => {
  return (
    <footer
      className="pt-5 pb-4 mt-auto"
      style={{
        backgroundColor: '#12110F',
        borderTop: '1px solid rgba(201, 154, 50, 0.22)',
      }}
    >
      <div className="container">
        <div className="row g-4 pb-4">
          <div className="col-12 col-lg-4">
            <div className="d-flex align-items-center gap-2 mb-3">
              <img
                src={brandAssets.platformLogo}
                alt="Kings Taxi official platform logo"
                width={52}
                height={52}
                className="rounded-3 object-fit-contain"
                style={{ border: '1px solid rgba(245, 211, 107, 0.45)' }}
              />
              <div>
                <div className="fw-bold fs-5 kt-gradient-text kt-display-font">KINGS TAXI</div>
                <div className="small kt-text-muted-gold">{siteConfig.serviceCity}</div>
              </div>
            </div>
            <p className="small kt-text-muted-gold mb-3" style={{ maxWidth: 340 }}>
              Connected urban ride-hailing, Gondar heritage tours, participating hotel bookings, and
              supervised GPS journey tracking in one unified mobility platform.
            </p>
            <AppDownloadButton label="GET PASSENGER APP" size="sm" />
          </div>

          <div className="col-6 col-md-4 col-lg-2">
            <h6 className="fw-bold text-uppercase small kt-text-gold mb-3">Explore</h6>
            <ul className="list-unstyled d-flex flex-column gap-2 small">
              <li>
                <Link href="/" className="text-decoration-none kt-text-cream">
                  Home
                </Link>
              </li>
              <li>
                <Link href="/about" className="text-decoration-none kt-text-cream">
                  About Us
                </Link>
              </li>
              <li>
                <Link href="/services" className="text-decoration-none kt-text-cream">
                  Services
                </Link>
              </li>
              <li>
                <Link href="/developers" className="text-decoration-none kt-text-cream">
                  Developers
                </Link>
              </li>
              <li>
                <Link href="/contact" className="text-decoration-none kt-text-cream">
                  Contact Us
                </Link>
              </li>
            </ul>
          </div>

          <div className="col-6 col-md-4 col-lg-3">
            <h6 className="fw-bold text-uppercase small kt-text-gold mb-3">Platform Services</h6>
            <ul className="list-unstyled d-flex flex-column gap-2 small kt-text-muted-gold">
              <li>On-Demand Taxi Rides</li>
              <li>Gondar Heritage Tours</li>
              <li>Participating Hotel Bookings</li>
              <li>Real-Time GPS Ride Tracking</li>
              <li>Driver Operations App</li>
            </ul>
          </div>

          <div className="col-12 col-md-4 col-lg-3">
            <h6 className="fw-bold text-uppercase small kt-text-gold mb-3">Official Channels</h6>
            <ul className="list-unstyled d-flex flex-column gap-2 small kt-text-muted-gold">
              {siteConfig.contact.officeAddress && (
                <li className="d-flex align-items-start gap-2">
                  <i className="bi bi-geo-alt kt-text-gold mt-1" />
                  <span>{siteConfig.contact.officeAddress}</span>
                </li>
              )}
              {siteConfig.contact.email && (
                <li className="d-flex align-items-center gap-2">
                  <i className="bi bi-envelope kt-text-gold" />
                  <a
                    href={`mailto:${siteConfig.contact.email}`}
                    className="text-decoration-none kt-text-cream"
                  >
                    {siteConfig.contact.email}
                  </a>
                </li>
              )}
              {siteConfig.contact.telegramUrl && (
                <li className="d-flex align-items-center gap-2">
                  <i className="bi bi-telegram kt-text-gold" />
                  <a
                    href={siteConfig.contact.telegramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-decoration-none kt-text-cream"
                  >
                    {siteConfig.contact.telegramHandle}
                  </a>
                </li>
              )}
            </ul>
          </div>
        </div>

        <div
          className="pt-3 d-flex flex-column flex-md-row align-items-center justify-content-between gap-2 small kt-text-muted-gold"
          style={{ borderTop: '1px solid rgba(201, 154, 50, 0.16)' }}
        >
          <span>
            &copy; {new Date().getFullYear()} Kings Taxi. All rights reserved.
          </span>
          <span>
            Technology &amp; platform development by{' '}
            <strong className="kt-text-gold">{siteConfig.companyCredit}</strong>
          </span>
        </div>
      </div>
    </footer>
  );
};
