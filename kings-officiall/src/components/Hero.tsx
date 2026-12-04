import React from 'react';
import Link from 'next/link';
import { AppDownloadButton } from './AppDownloadButton';
import { brandAssets } from '@/config/brandAssets';

export const Hero: React.FC = () => {
  return (
    <section className="kt-hero">
      <div className="container">
        <div className="row align-items-center g-4 g-lg-5">
          <div className="col-12 col-lg-6">
            <span className="kt-section-label mb-3">
              <i className="bi bi-compass" aria-hidden="true" />
              <span>Gondar&apos;s Connected Mobility &amp; Tourism Platform</span>
            </span>

            <h1 className="display-4 fw-bold kt-text-cream mb-3 lh-sm">
              Your City. Your Journey.{' '}
              <span className="kt-gradient-text">Your Kings Taxi.</span>
            </h1>

            <p className="lead kt-text-muted-gold mb-4" style={{ maxWidth: 560 }}>
              Discover a smarter way to move around Gondar. Book reliable rides, explore the
              city&apos;s heritage, and discover comfortable hotels—all through one connected
              platform.
            </p>

            <div className="d-flex flex-wrap align-items-center gap-3 mb-4">
              <AppDownloadButton label="GET THE PASSENGER APP" size="lg" />
              <Link href="/services" className="kt-btn-outline-gold px-4 py-3">
                <span>EXPLORE OUR SERVICES</span>
                <i className="bi bi-arrow-right" aria-hidden="true" />
              </Link>
            </div>

            <div className="d-flex flex-wrap gap-4 pt-2 small kt-text-muted-gold">
              <div className="d-flex align-items-center gap-2">
                <i className="bi bi-geo-alt-fill kt-text-gold" />
                <span>Subcity-based Gondar Dispatch</span>
              </div>
              <div className="d-flex align-items-center gap-2">
                <i className="bi bi-broadcast kt-text-gold" />
                <span>Live Trip GPS Visibility</span>
              </div>
              <div className="d-flex align-items-center gap-2">
                <i className="bi bi-building-check kt-text-gold" />
                <span>Heritage &amp; Hotel Discovery</span>
              </div>
            </div>
          </div>

          <div className="col-12 col-lg-6">
            <div className="kt-hero-image-frame kt-float-subtle">
              <img
                src={brandAssets.hero}
                alt="Kings Taxi Gondar sunset ride with the city's premium transportation experience"
                className="w-100 object-fit-cover"
                style={{ aspectRatio: '16 / 11', display: 'block' }}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
