import React from 'react';
import Link from 'next/link';

export interface ServiceCardProps {
  title: string;
  description: string;
  imageSrc: string;
  imageAlt: string;
  iconClass: string;
  href?: string;
}

export const ServiceCard: React.FC<ServiceCardProps> = ({
  title,
  description,
  imageSrc,
  imageAlt,
  iconClass,
  href = '/services',
}) => {
  return (
    <div className="kt-card h-100 d-flex flex-column">
      <div className="position-relative" style={{ aspectRatio: '16 / 10', overflow: 'hidden' }}>
        <img
          src={imageSrc}
          alt={imageAlt}
          loading="lazy"
          className="w-100 h-100 object-fit-cover"
        />
        <div
          className="position-absolute inset-0"
          style={{
            background: 'linear-gradient(180deg, rgba(21,21,21,0.05) 35%, rgba(21,21,21,0.88) 100%)',
          }}
        />
        <div className="position-absolute bottom-0 start-0 p-3">
          <span className="kt-icon-circle" style={{ width: 44, height: 44, fontSize: '1.15rem' }}>
            <i className={`bi ${iconClass}`} aria-hidden="true" />
          </span>
        </div>
      </div>

      <div className="p-4 d-flex flex-column flex-grow-1">
        <h3 className="h5 fw-bold kt-text-cream mb-2">{title}</h3>
        <p className="small kt-text-muted-gold flex-grow-1 mb-3">{description}</p>
        <Link
          href={href}
          className="small fw-bold text-decoration-none kt-text-gold d-inline-flex align-items-center gap-1"
        >
          <span>Learn More</span>
          <i className="bi bi-arrow-right" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
};
