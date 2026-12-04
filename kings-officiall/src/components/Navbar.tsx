'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AppDownloadButton } from './AppDownloadButton';
import { brandAssets } from '@/config/brandAssets';

const NAV_ITEMS = [
  { href: '/', label: 'Home' },
  { href: '/about', label: 'About Us' },
  { href: '/services', label: 'Services' },
  { href: '/developers', label: 'Developers' },
  { href: '/contact', label: 'Contact Us' },
];

export const Navbar: React.FC = () => {
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setIsOpen(false);
  }, [pathname]);

  return (
    <header className={`sticky-top kt-navbar ${scrolled ? 'scrolled' : ''}`}>
      <nav className="navbar navbar-expand-lg navbar-dark py-2.5" aria-label="Main navigation">
        <div className="container">
          <Link
            href="/"
            className="navbar-brand d-flex align-items-center gap-2 text-decoration-none"
          >
            <img
              src={brandAssets.platformLogo}
              alt="Kings Taxi official platform logo"
              width={48}
              height={48}
              className="rounded-3 object-fit-contain"
              style={{ border: '1px solid rgba(245, 211, 107, 0.45)' }}
            />
            <div className="d-flex flex-column lh-1">
              <span className="fw-bold fs-5 kt-gradient-text kt-display-font">KINGS TAXI</span>
              <span
                className="text-uppercase"
                style={{ fontSize: '0.62rem', letterSpacing: '0.18em', color: '#BDA66B' }}
              >
                Gondar • Ethiopia
              </span>
            </div>
          </Link>

          <div className="d-flex align-items-center gap-2 d-lg-none">
            <AppDownloadButton label="GET APP" size="sm" />
            <button
              className="navbar-toggler border-0 p-2"
              type="button"
              aria-controls="ktNavbarNav"
              aria-expanded={isOpen}
              aria-label="Toggle navigation menu"
              onClick={() => setIsOpen((prev) => !prev)}
              style={{
                color: '#F5D36B',
                backgroundColor: 'rgba(201, 154, 50, 0.12)',
                borderRadius: '10px',
              }}
            >
              <i className={`bi ${isOpen ? 'bi-x-lg' : 'bi-list'} fs-4`} />
            </button>
          </div>

          <div className={`collapse navbar-collapse ${isOpen ? 'show' : ''}`} id="ktNavbarNav">
            <ul className="navbar-nav mx-auto mb-2 mb-lg-0 gap-lg-1 mt-3 mt-lg-0">
              {NAV_ITEMS.map((item) => {
                const isActive =
                  item.href === '/' ? pathname === '/' : pathname?.startsWith(item.href);
                return (
                  <li className="nav-item" key={item.href}>
                    <Link
                      href={item.href}
                      className={`nav-link kt-nav-link ${isActive ? 'active' : ''}`}
                      onClick={() => setIsOpen(false)}
                    >
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>

            <div className="d-none d-lg-flex align-items-center">
              <AppDownloadButton label="GET APP" size="sm" />
            </div>
          </div>
        </div>
      </nav>
    </header>
  );
};
