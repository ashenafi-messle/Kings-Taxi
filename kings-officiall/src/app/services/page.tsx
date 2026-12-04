import type { Metadata } from 'next';
import React from 'react';
import Link from 'next/link';
import { SectionHeading } from '@/components/SectionHeading';
import { AppDownloadButton } from '@/components/AppDownloadButton';
import { brandAssets } from '@/config/brandAssets';

export const metadata: Metadata = {
  title: 'Kings Taxi Services | Rides, Heritage Tours & Hotels',
  description:
    'Explore Kings Taxi services in Gondar: on-demand taxi rides, Gondar heritage tours, participating hotel booking, and real-time GPS trip tracking.',
};

const SERVICES = [
  {
    id: 'ride-service',
    eyebrow: 'Service 01',
    title: 'Ride Service',
    image: brandAssets.ride,
    alt: 'Kings Taxi passenger ride service in Gondar',
    points: [
      'Convenient on-demand passenger ride requests by Gondar subcity',
      'Driver matching based on platform availability and subcity assignment',
      'Registered, administrator-verified driver participation',
      'Clear request, acceptance, trip-start, and completion lifecycle',
      'Supervised ride management and full ride history',
    ],
  },
  {
    id: 'heritage-tours',
    eyebrow: 'Service 02',
    title: 'Gondar Heritage Tours',
    image: brandAssets.heritageOne,
    alt: 'Gondar historical castles and heritage tourism',
    points: [
      'Discover Gondar’s historical and cultural attractions in-app',
      'Submit heritage-tour booking requests with transparent package details',
      'Convenient private transportation to designated heritage sites',
      'Built to support both local explorers and international visitors',
    ],
  },
  {
    id: 'hotel-booking',
    eyebrow: 'Service 03',
    title: 'Hotel Booking',
    image: brandAssets.hotel,
    alt: 'Participating hotels in Gondar available on Kings Taxi',
    points: [
      'Discover participating hotels through one unified app',
      'Inspect hotel details, amenities, and room availability',
      'Submit hotel reservation requests with clear status tracking',
      'Manage active and past hotel bookings from your booking history',
    ],
  },
  {
    id: 'gps-tracking',
    eyebrow: 'Service 04',
    title: 'Real-Time GPS Tracking',
    image: '/images/gps-tracking.jpg',
    alt: 'Real-time GPS tracking during active Kings Taxi journeys',
    points: [
      'Live driver GPS sharing strictly during active started trips',
      'Passenger journey map visibility from pickup to destination',
      'Backend-validated coordinate updates and route progress',
      'Supervised active-trip monitoring for operational reliability',
    ],
  },
];

export default function ServicesPage() {
  return (
    <div className="py-5">
      <div className="container py-md-4">
        <SectionHeading
          eyebrow="Our Services"
          title="Mobility, Heritage & Hospitality in One Ecosystem"
          subtitle="Explore how Kings Taxi connects everyday urban rides, cultural tourism, participating hotels, and active-trip GPS tracking."
        />

        <div className="d-flex flex-column gap-5">
          {SERVICES.map((srv, idx) => {
            const isReversed = idx % 2 === 1;
            return (
              <section
                id={srv.id}
                key={srv.id}
                className="kt-card p-4 p-md-5"
              >
                <div className="row align-items-center g-4 g-lg-5">
                  <div className={`col-12 col-lg-6 ${isReversed ? 'order-lg-2' : ''}`}>
                    {srv.id === 'heritage-tours' ? (
                      <div className="row g-3">
                        <div className="col-6">
                          <img src={brandAssets.heritageOne} alt="Gondar heritage tour castle and cultural destination" loading="lazy" className="w-100 rounded-4 object-fit-cover" style={{ aspectRatio: '4 / 5', border: '1px solid rgba(201,154,50,.3)' }} />
                        </div>
                        <div className="col-6">
                          <img src={brandAssets.heritageTwo} alt="Gondar heritage tour historic landmark" loading="lazy" className="w-100 rounded-4 object-fit-cover" style={{ aspectRatio: '4 / 5', border: '1px solid rgba(201,154,50,.3)' }} />
                        </div>
                      </div>
                    ) : (
                      <img
                        src={srv.image}
                        alt={srv.alt}
                        loading="lazy"
                        className="w-100 rounded-4 object-fit-cover"
                        style={{
                          aspectRatio: '16 / 10',
                          border: '1px solid rgba(201, 154, 50, 0.3)',
                        }}
                      />
                    )}
                  </div>
                  <div className={`col-12 col-lg-6 ${isReversed ? 'order-lg-1' : ''}`}>
                    <span className="kt-section-label mb-3">{srv.eyebrow}</span>
                    <h2 className="h3 fw-bold kt-text-cream mb-3">{srv.title}</h2>
                    <ul className="list-unstyled d-flex flex-column gap-2 small kt-text-muted-gold mb-4">
                      {srv.points.map((pt) => (
                        <li key={pt} className="d-flex align-items-start gap-2">
                          <i className="bi bi-check-circle-fill kt-text-gold mt-1" />
                          <span className="kt-text-cream">{pt}</span>
                        </li>
                      ))}
                    </ul>
                    <AppDownloadButton label="GET PASSENGER APP" size="sm" />
                  </div>
                </div>
              </section>
            );
          })}

          {/* Service 5: Connected Mobility Platform */}
          <section className="kt-card p-4 p-md-5">
            <div className="row align-items-center g-4">
              <div className="col-12 col-lg-7">
                <span className="kt-section-label mb-3">Service 05 • Ecosystem</span>
                <h2 className="h3 fw-bold kt-text-cream mb-3">Connected Mobility Platform</h2>
                <p className="kt-text-muted-gold mb-4">
                  Instead of juggling separate apps for rides, sightseeing, and accommodations,
                  Kings Taxi unifies passengers, registered drivers, heritage tours, and
                  participating hotels under one coordinated platform.
                </p>
                <div className="d-flex flex-wrap gap-3">
                  <AppDownloadButton label="GET APP" size="md" />
                  <Link href="/contact" className="kt-btn-outline-gold">
                    <span>Partner or Inquire</span>
                  </Link>
                </div>
              </div>
              <div className="col-12 col-lg-5">
                <div className="row g-3 text-center">
                  {[
                    { icon: 'bi-people-fill', label: 'Passengers' },
                    { icon: 'bi-car-front-fill', label: 'Drivers' },
                    { icon: 'bi-bank2', label: 'Heritage' },
                    { icon: 'bi-building-fill', label: 'Hotels' },
                  ].map((node) => (
                    <div className="col-6" key={node.label}>
                      <div className="kt-glass p-3">
                        <span className="kt-icon-circle mb-2">
                          <i className={`bi ${node.icon}`} />
                        </span>
                        <div className="small fw-bold kt-text-cream">{node.label}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
