import type { Metadata } from 'next';
import React from 'react';
import { SectionHeading } from '@/components/SectionHeading';
import { AppDownloadButton } from '@/components/AppDownloadButton';
import { brandAssets } from '@/config/brandAssets';

export const metadata: Metadata = {
  title: 'About Kings Taxi | Connected Mobility in Gondar',
  description:
    'Learn about Kings Taxi—our mission, vision, Passenger and Driver mobile apps, and the technology connecting rides, heritage tours, and hotels in Gondar.',
};

export default function AboutPage() {
  return (
    <div className="py-5">
      <div className="container py-md-4">
        <SectionHeading
          eyebrow="About Kings Taxi"
          title="Modernizing Transportation, Tourism & Hospitality in Gondar"
          subtitle="Kings Taxi is a connected transportation, tourism, and hospitality platform designed to improve how passengers and visitors access ride services, heritage tours, and hotel bookings in Gondar."
        />
        <div className="kt-card p-3 mb-4 text-center">
          <img src={brandAssets.platformLogo} alt="Kings Taxi official platform logo" loading="lazy" className="mx-auto d-block object-fit-contain" style={{ width: 'min(260px, 70%)', aspectRatio: '1 / 1' }} />
        </div>

        {/* Mission & Vision */}
        <div className="row g-4 mb-5">
          <div className="col-12 col-md-6">
            <div className="kt-card p-4 p-md-5 h-100">
              <span className="kt-icon-circle mb-3">
                <i className="bi bi-bullseye" />
              </span>
              <h2 className="h4 fw-bold kt-text-cream mb-3">Our Mission</h2>
              <p className="kt-text-muted-gold mb-0">
                To make urban transportation, heritage discovery, and hotel booking in Gondar more
                accessible, organized, convenient, and technology-enabled for residents and
                travelers alike.
              </p>
            </div>
          </div>

          <div className="col-12 col-md-6">
            <div className="kt-card p-4 p-md-5 h-100">
              <span className="kt-icon-circle mb-3">
                <i className="bi bi-eye" />
              </span>
              <h2 className="h4 fw-bold kt-text-cream mb-3">Our Vision</h2>
              <p className="kt-text-muted-gold mb-0">
                To become a trusted digital mobility and tourism platform connecting passengers,
                drivers, visitors, and hospitality services across Gondar and Ethiopia.
              </p>
            </div>
          </div>
        </div>

        {/* Passenger & Driver Apps */}
        <div className="row g-4 mb-5">
          <div className="col-12 col-lg-6">
            <div className="kt-card p-4 p-md-5 h-100">
              <img src={brandAssets.passengerApp} alt="Kings Taxi Passenger app official brand" loading="lazy" className="rounded-4 object-fit-contain mb-3 d-block" style={{ width: 112, height: 112 }} />
              <h2 className="h4 fw-bold kt-gradient-text mb-3">The Passenger App</h2>
              <p className="kt-text-muted-gold mb-3">
                Built for residents, students, business travelers, and tourists exploring Gondar:
              </p>
              <ul className="list-unstyled d-flex flex-column gap-2 small kt-text-cream mb-4">
                <li><i className="bi bi-check2 kt-text-gold me-2" />Subcity-based ride booking &amp; driver matching</li>
                <li><i className="bi bi-check2 kt-text-gold me-2" />Live GPS journey tracking during active trips</li>
                <li><i className="bi bi-check2 kt-text-gold me-2" />Participating hotel discovery &amp; reservation requests</li>
                <li><i className="bi bi-check2 kt-text-gold me-2" />Gondar heritage-tour discovery &amp; booking</li>
                <li><i className="bi bi-check2 kt-text-gold me-2" />Unified booking &amp; ride history with cancellation support</li>
                <li><i className="bi bi-check2 kt-text-gold me-2" />Supported digital &amp; cash payment options</li>
              </ul>
              <AppDownloadButton label="GET PASSENGER APP" size="sm" />
            </div>
          </div>

          <div className="col-12 col-lg-6">
            <div className="kt-card p-4 p-md-5 h-100">
              <img src={brandAssets.driverApp} alt="Kings Taxi Driver app official brand" loading="lazy" className="rounded-4 object-fit-contain mb-3 d-block" style={{ width: 112, height: 112 }} />
              <h2 className="h4 fw-bold kt-gradient-text mb-3">The Driver App</h2>
              <p className="kt-text-muted-gold mb-3">
                Designed exclusively for registered and authorized Kings Taxi drivers:
              </p>
              <ul className="list-unstyled d-flex flex-column gap-2 small kt-text-cream mb-0">
                <li><i className="bi bi-check2 kt-text-gold me-2" />Authorized driver authentication &amp; account status checks</li>
                <li><i className="bi bi-check2 kt-text-gold me-2" />Real-time ride request alerts with accept or decline actions</li>
                <li><i className="bi bi-check2 kt-text-gold me-2" />Authoritative trip start &amp; trip completion lifecycle</li>
                <li><i className="bi bi-check2 kt-text-gold me-2" />Live GPS coordinate sharing during active journeys</li>
                <li><i className="bi bi-check2 kt-text-gold me-2" />Completed trip history and operational earnings records</li>
              </ul>
            </div>
          </div>
        </div>

        {/* Technology */}
        <div className="kt-card p-4 p-md-5">
          <div className="row align-items-center g-4">
            <div className="col-12 col-lg-7">
              <span className="kt-section-label mb-3">
                <i className="bi bi-cpu" />
                <span>Technology &amp; Platform</span>
              </span>
              <h2 className="h3 fw-bold kt-text-cream mb-3">
                Engineered with Modern Mobile, Cloud &amp; Real-Time GPS Systems
              </h2>
              <p className="kt-text-muted-gold mb-0">
                Kings Taxi combines dedicated Android/mobile applications, centralized backend
                services, relational database persistence, GPS telematics, and real-time
                communication channels to keep passengers, drivers, and operations synchronized.
              </p>
            </div>
            <div className="col-12 col-lg-5">
              <img
                src="/images/gps-tracking.jpg"
                alt="Kings Taxi real-time GPS and cloud mobility technology"
                loading="lazy"
                className="w-100 rounded-4 object-fit-cover"
                style={{
                  aspectRatio: '16 / 10',
                  border: '1px solid rgba(201, 154, 50, 0.32)',
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
