'use client';

import React, { useState } from 'react';
import { siteConfig } from '@/config/siteConfig';

export interface AppDownloadButtonProps {
  label?: string;
  variant?: 'gold' | 'outline';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export const AppDownloadButton: React.FC<AppDownloadButtonProps> = ({
  label = 'GET APP',
  variant = 'gold',
  size = 'md',
  className = '',
}) => {
  const [showUnavailableModal, setShowUnavailableModal] = useState(false);
  const apkUrl = siteConfig.passengerApkUrl;

  const sizeClass =
    size === 'lg' ? 'px-4 py-3 fs-6' : size === 'sm' ? 'px-3 py-2 small' : 'px-3 py-2';
  const btnClass = variant === 'gold' ? 'kt-btn-gold' : 'kt-btn-outline-gold';

  if (apkUrl) {
    const isExternal = /^https?:\/\//i.test(apkUrl);
    return (
      <a
        href={apkUrl}
        download={isExternal ? undefined : siteConfig.passengerApkFilename}
        target={isExternal ? '_blank' : undefined}
        rel={isExternal ? 'noopener noreferrer' : undefined}
        className={`${btnClass} ${sizeClass} ${className}`}
        aria-label="Download Kings Taxi Passenger Android APK"
      >
        <i className="bi bi-download" aria-hidden="true" />
        <span>{label}</span>
      </a>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowUnavailableModal(true)}
        className={`${btnClass} ${sizeClass} ${className}`}
        aria-label="Get Kings Taxi Passenger Android App"
      >
        <i className="bi bi-download" aria-hidden="true" />
        <span>{label}</span>
      </button>

      {showUnavailableModal && (
        <div
          className="modal d-block"
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          style={{ backgroundColor: 'rgba(10, 10, 10, 0.78)', zIndex: 1080 }}
          onClick={() => setShowUnavailableModal(false)}
        >
          <div
            className="modal-dialog modal-dialog-centered"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="modal-content kt-card border-0 p-2"
              style={{ backgroundColor: '#1C1B18', color: '#F7F2E5' }}
            >
              <div className="modal-header border-0 pb-1">
                <div className="d-flex align-items-center gap-2">
                  <span className="kt-icon-circle" style={{ width: 40, height: 40, fontSize: '1.1rem' }}>
                    <i className="bi bi-android2" />
                  </span>
                  <h5 className="modal-title fw-bold mb-0">Kings Taxi Passenger App (Android)</h5>
                </div>
                <button
                  type="button"
                  className="btn-close btn-close-white"
                  aria-label="Close"
                  onClick={() => setShowUnavailableModal(false)}
                />
              </div>
              <div className="modal-body">
                <p className="kt-text-cream mb-3">
                  The verified production Android APK download link is not yet published in this
                  environment. Once released, configure{' '}
                  <code className="kt-text-gold">NEXT_PUBLIC_PASSENGER_APK_URL</code> to enable
                  direct one-click APK downloads.
                </p>
                <div
                  className="p-3 rounded-3 small"
                  style={{
                    backgroundColor: 'rgba(201, 154, 50, 0.1)',
                    border: '1px solid rgba(201, 154, 50, 0.25)',
                    color: '#BDA66B',
                  }}
                >
                  <i className="bi bi-info-circle me-2 kt-text-gold" />
                  Note: The Android APK package is for Android devices only and cannot be installed
                  on iOS.
                </div>
              </div>
              <div className="modal-footer border-0 pt-0">
                <button
                  type="button"
                  className="kt-btn-outline-gold btn-sm"
                  onClick={() => setShowUnavailableModal(false)}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
