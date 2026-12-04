import React from 'react';
import Link from 'next/link';
import { Hero } from '@/components/Hero';
import { SectionHeading } from '@/components/SectionHeading';
import { ServiceCard } from '@/components/ServiceCard';
import { ScrollReveal } from '@/components/ScrollReveal';
import { AppDownloadButton } from '@/components/AppDownloadButton';
import { brandAssets } from '@/config/brandAssets';

const JOURNEY_STEPS = [
  {
    step: '01',
    title: 'Download the Passenger App',
    desc: 'Install the official Kings Taxi Passenger app on your Android phone.',
    icon: 'bi-download',
  },
  {
    step: '02',
    title: 'Register or Sign In',
    desc: 'Create your passenger account with secure verification and sign in.',
    icon: 'bi-person-check',
  },
  {
    step: '03',
    title: 'Choose & Request a Ride',
    desc: 'Select your Gondar subcity and submit an on-demand ride request.',
    icon: 'bi-pin-map',
  },
  {
    step: '04',
    title: 'Connect with a Driver',
    desc: 'An available registered driver reviews and accepts your request.',
    icon: 'bi-car-front',
  },
  {
    step: '05',
    title: 'Follow Live GPS Tracking',
    desc: 'Track your active trip on the map once the driver starts your journey.',
    icon: 'bi-radar',
  },
  {
    step: '06',
    title: 'Complete Safely',
    desc: 'Arrive at your destination with clear fare details and trip history.',
    icon: 'bi-check2-circle',
  },
];

export default function HomePage() {
  return (
    <>
      <Hero />

      {/* Platform Introduction */}
      <section className="py-5 kt-section-alt">
        <div className="container py-md-4">
          <ScrollReveal>
            <div className="row align-items-center g-4 g-lg-5">
              <div className="col-12 col-lg-5">
                <div
                  className="rounded-4 overflow-hidden position-relative"
                  style={{ border: '1px solid rgba(201, 154, 50, 0.35)' }}
                >
                  <img
                    src={brandAssets.platformLogo}
                    alt="Kings Taxi connected mobility and tourism ecosystem"
                    loading="lazy"
                    className="w-100 object-fit-cover"
                    style={{ aspectRatio: '4 / 3', display: 'block', objectFit: 'contain', background: '#151515', padding: '1.25rem' }}
                  />
                </div>
              </div>
              <div className="col-12 col-lg-7">
                <SectionHeading
                  align="start"
                  eyebrow="Connected Platform"
                  title="One Unified Platform for Gondar Mobility & Tourism"
                  subtitle="Kings Taxi brings passengers, registered drivers, cultural heritage experiences, and participating hotels together in a single, supervised digital ecosystem."
                />
                <div className="row g-3">
                  {[
                    { icon: 'bi-taxi-front', text: 'Passenger ride services across Gondar subcities' },
                    { icon: 'bi-person-badge', text: 'Authorized driver dispatch & trip management' },
                    { icon: 'bi-bank', text: 'Gondar heritage tours & landmark discovery' },
                    { icon: 'bi-building', text: 'Participating hotel discovery & room booking' },
                    { icon: 'bi-broadcast-pin', text: 'GPS-enabled active ride tracking' },
                    { icon: 'bi-shield-check', text: 'Supervised transportation & live monitoring' },
                  ].map((item) => (
                    <div className="col-12 col-sm-6" key={item.text}>
                      <div className="kt-glass p-3 d-flex align-items-center gap-3 h-100">
                        <i className={`bi ${item.icon} kt-text-gold fs-5`} />
                        <span className="small kt-text-cream fw-medium">{item.text}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </ScrollReveal>
        </div>
      </section>

      {/* Services Overview */}
      <section className="py-5 kt-section-dark">
        <div className="container py-md-4">
          <ScrollReveal>
            <SectionHeading
              eyebrow="Core Services"
              title="Designed for Everyday Rides & Unforgettable Visits"
              subtitle="Whether you are commuting across Gondar, arriving at the airport, or exploring historic landmarks, Kings Taxi connects every step."
            />
            <div className="row g-4">
              <div className="col-12 col-md-6 col-xl-3">
                <ServiceCard
                  title="Ride Service"
                  description="Request on-demand rides across Gondar subcities and connect directly with available registered drivers."
                  imageSrc={brandAssets.ride}
                  imageAlt="Kings Taxi Ride Service"
                  iconClass="bi-taxi-front-fill"
                  href="/services#ride-service"
                />
              </div>
              <div className="col-12 col-md-6 col-xl-3">
                <ServiceCard
                  title="Gondar Heritage Tours"
                  description="Discover Gondar's historic palaces and cultural destinations with convenient tour booking and transport."
                  imageSrc={brandAssets.heritageOne}
                  imageAlt="Gondar Heritage Tours"
                  iconClass="bi-bank2"
                  href="/services#heritage-tours"
                />
              </div>
              <div className="col-12 col-md-6 col-xl-3">
                <ServiceCard
                  title="Hotel Booking"
                  description="Browse participating hotels, inspect accommodation options, and submit reservation requests in-app."
                  imageSrc={brandAssets.hotel}
                  imageAlt="Kings Taxi Hotel Booking"
                  iconClass="bi-building-check"
                  href="/services#hotel-booking"
                />
              </div>
              <div className="col-12 col-md-6 col-xl-3">
                <ServiceCard
                  title="Real-Time GPS Tracking"
                  description="Follow active ride progress on a live map with backend-validated driver GPS updates."
                  imageSrc="/images/gps-tracking.jpg"
                  imageAlt="Real-Time GPS Ride Tracking"
                  iconClass="bi-geo-alt-fill"
                  href="/services#gps-tracking"
                />
              </div>
            </div>
          </ScrollReveal>
        </div>
      </section>

      {/* How Kings Taxi Works */}
      <section className="py-5 kt-section-alt">
        <div className="container py-md-4">
          <ScrollReveal>
            <SectionHeading
              eyebrow="Passenger Journey"
              title="How Kings Taxi Works"
              subtitle="Six clear steps from downloading the Passenger app to arriving at your destination."
            />
            <div className="row g-3 g-md-4">
              {JOURNEY_STEPS.map((item) => (
                <div className="col-12 col-md-6 col-lg-4" key={item.step}>
                  <div className="kt-card p-4 h-100">
                    <div className="d-flex align-items-center justify-content-between mb-3">
                      <span className="kt-icon-circle">
                        <i className={`bi ${item.icon}`} />
                      </span>
                      <span className="fw-bold fs-4 kt-gradient-text kt-display-font">
                        {item.step}
                      </span>
                    </div>
                    <h3 className="h5 fw-bold kt-text-cream mb-2">{item.title}</h3>
                    <p className="small kt-text-muted-gold mb-0">{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </ScrollReveal>
        </div>
      </section>

      {/* Passenger and Driver Applications */}
      <section className="py-5 kt-section-dark">
        <div className="container py-md-4">
          <ScrollReveal>
            <SectionHeading
              eyebrow="Mobile Applications"
              title="Two Dedicated Apps. One Synchronized System."
              subtitle="Built for seamless coordination between passengers and authorized Kings Taxi drivers."
            />
            <div className="row g-4">
              <div className="col-12 col-lg-6">
                <div className="kt-card p-4 p-md-5 h-100 d-flex flex-column">
                  <div className="d-flex align-items-center gap-3 mb-3">
                    <img src={brandAssets.passengerApp} alt="Kings Taxi Passenger app official brand" width={72} height={72} loading="lazy" className="rounded-3 object-fit-contain" />
                    <div>
                      <span className="small text-uppercase fw-bold kt-text-gold">
                        Public Mobile App
                      </span>
                      <h3 className="h4 fw-bold kt-text-cream mb-0">Kings Taxi Passenger App</h3>
                    </div>
                  </div>
                  <p className="kt-text-muted-gold mb-4">
                    Everything passengers and visitors need to travel across Gondar, book stays, and
                    explore heritage destinations.
                  </p>
                  <ul className="list-unstyled d-flex flex-column gap-2 small kt-text-cream mb-4 flex-grow-1">
                    <li><i className="bi bi-check-circle-fill kt-text-gold me-2" />Request rides &amp; connect with available drivers</li>
                    <li><i className="bi bi-check-circle-fill kt-text-gold me-2" />Follow active journeys through live GPS tracking</li>
                    <li><i className="bi bi-check-circle-fill kt-text-gold me-2" />Explore &amp; book Gondar heritage tours</li>
                    <li><i className="bi bi-check-circle-fill kt-text-gold me-2" />Discover &amp; reserve participating hotels</li>
                    <li><i className="bi bi-check-circle-fill kt-text-gold me-2" />Manage bookings &amp; view ride history</li>
                  </ul>
                  <div>
                    <AppDownloadButton label="GET PASSENGER APP" size="md" />
                  </div>
                </div>
              </div>

              <div className="col-12 col-lg-6">
                <div className="kt-card p-4 p-md-5 h-100 d-flex flex-column">
                  <div className="d-flex align-items-center gap-3 mb-3">
                    <img src={brandAssets.driverApp} alt="Kings Taxi Driver app official brand" width={72} height={72} loading="lazy" className="rounded-3 object-fit-contain" />
                    <div>
                      <span className="small text-uppercase fw-bold kt-text-gold">
                        Authorized Operations
                      </span>
                      <h3 className="h4 fw-bold kt-text-cream mb-0">Kings Taxi Driver App</h3>
                    </div>
                  </div>
                  <p className="kt-text-muted-gold mb-4">
                    Dedicated to registered and authorized Kings Taxi drivers for structured trip
                    dispatch and active journey telematics.
                  </p>
                  <ul className="list-unstyled d-flex flex-column gap-2 small kt-text-cream mb-4 flex-grow-1">
                    <li><i className="bi bi-check-circle-fill kt-text-gold me-2" />Sign in with an authorized driver account</li>
                    <li><i className="bi bi-check-circle-fill kt-text-gold me-2" />Receive, accept, or decline ride requests</li>
                    <li><i className="bi bi-check-circle-fill kt-text-gold me-2" />Start and complete passenger trips</li>
                    <li><i className="bi bi-check-circle-fill kt-text-gold me-2" />Share GPS location during active journeys</li>
                    <li><i className="bi bi-check-circle-fill kt-text-gold me-2" />View ride history and operational profile</li>
                  </ul>
                  <div
                    className="p-3 rounded-3 small kt-text-muted-gold"
                    style={{
                      backgroundColor: 'rgba(201, 154, 50, 0.08)',
                      border: '1px solid rgba(201, 154, 50, 0.22)',
                    }}
                  >
                    <i className="bi bi-shield-lock kt-text-gold me-2" />
                    The Driver app is provisioned exclusively for registered, verified Kings Taxi
                    drivers.
                  </div>
                </div>
              </div>
            </div>
          </ScrollReveal>
        </div>
      </section>

      {/* Gondar Heritage Section */}
      <section className="py-5 kt-section-alt">
        <div className="container py-md-4">
          <ScrollReveal>
            <div className="row align-items-center g-4 g-lg-5">
              <div className="col-12 col-lg-6 order-lg-2">
                <div
                  className="rounded-4 overflow-hidden"
                  style={{ border: '1px solid rgba(245, 211, 107, 0.35)' }}
                >
                  <div className="row g-2 p-2">
                    <div className="col-6">
                      <img src={brandAssets.heritageOne} alt="Gondar heritage destination one" loading="lazy" className="w-100 h-100 rounded-3 object-fit-cover" style={{ aspectRatio: '4 / 3' }} />
                    </div>
                    <div className="col-6">
                      <img src={brandAssets.heritageTwo} alt="Gondar heritage destination two" loading="lazy" className="w-100 h-100 rounded-3 object-fit-cover" style={{ aspectRatio: '4 / 3' }} />
                    </div>
                  </div>
                </div>
              </div>
              <div className="col-12 col-lg-6 order-lg-1">
                <SectionHeading
                  align="start"
                  eyebrow="Gondar Heritage"
                  title="Explore Gondar's Royal History with Convenient Mobility"
                  subtitle="Known for its iconic castles, historic sites, and vibrant culture, Gondar welcomes travelers year-round. Kings Taxi helps visitors plan heritage tours and move comfortably between attractions."
                />
                <Link href="/services#heritage-tours" className="kt-btn-outline-gold">
                  <span>Explore Heritage Services</span>
                  <i className="bi bi-arrow-right" />
                </Link>
              </div>
            </div>
          </ScrollReveal>
        </div>
      </section>

      {/* Trust, Supervision & Platform Pillars */}
      <section className="py-5 kt-section-dark">
        <div className="container py-md-4">
          <ScrollReveal>
            <SectionHeading
              eyebrow="Operational Oversight"
              title="Structured Ride Management & Live Supervision"
              subtitle="Kings Taxi is engineered with clear operational safeguards to support reliable, accountable urban mobility."
            />
            <div className="row g-4">
              {[
                {
                  icon: 'bi-person-vcard',
                  title: 'Verified Driver Provisioning',
                  desc: 'Drivers operate through administrator-reviewed accounts and assigned vehicles.',
                },
                {
                  icon: 'bi-radar',
                  title: 'Active Trip Monitoring',
                  desc: 'Active journeys transmit GPS updates through our backend to the Super Admin live monitor.',
                },
                {
                  icon: 'bi-journal-check',
                  title: 'Recorded Trip Lifecycle',
                  desc: 'Requests, acceptances, active trips, and completions follow authoritative server-side state.',
                },
              ].map((pillar) => (
                <div className="col-12 col-md-4" key={pillar.title}>
                  <div className="kt-card p-4 h-100">
                    <span className="kt-icon-circle mb-3">
                      <i className={`bi ${pillar.icon}`} />
                    </span>
                    <h3 className="h5 fw-bold kt-text-cream mb-2">{pillar.title}</h3>
                    <p className="small kt-text-muted-gold mb-0">{pillar.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </ScrollReveal>
        </div>
      </section>

      {/* Final CTA */}
      <section className="py-5 kt-section-alt">
        <div className="container py-md-4">
          <ScrollReveal>
            <div
              className="kt-card p-4 p-md-5 text-center"
              style={{
                background:
                  'radial-gradient(circle at top, rgba(245, 211, 107, 0.16), rgba(21, 21, 21, 0.96) 70%)',
              }}
            >
              <span className="kt-section-label mb-3">
                <i className="bi bi-crown" />
                <span>Start Today</span>
              </span>
              <h2 className="display-5 fw-bold kt-text-cream mb-3">
                Experience Gondar with <span className="kt-gradient-text">Kings Taxi.</span>
              </h2>
              <p className="kt-text-muted-gold mx-auto mb-4" style={{ maxWidth: 580 }}>
                Your next journey, heritage discovery, or hotel booking starts with Kings Taxi.
              </p>
              <div className="d-flex flex-wrap justify-content-center gap-3">
                <AppDownloadButton label="GET APP" size="lg" />
                <Link href="/contact" className="kt-btn-outline-gold px-4 py-3">
                  <span>Contact Our Team</span>
                </Link>
              </div>
            </div>
          </ScrollReveal>
        </div>
      </section>
    </>
  );
}
