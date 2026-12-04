import React from 'react';

export interface SectionHeadingProps {
  eyebrow: string;
  title: string;
  subtitle?: string;
  align?: 'center' | 'start';
}

export const SectionHeading: React.FC<SectionHeadingProps> = ({
  eyebrow,
  title,
  subtitle,
  align = 'center',
}) => {
  const isCenter = align === 'center';
  return (
    <div className={`mb-4 mb-md-5 ${isCenter ? 'text-center mx-auto' : ''}`} style={{ maxWidth: 740 }}>
      <span className="kt-section-label mb-3">
        <i className="bi bi-stars" aria-hidden="true" />
        <span>{eyebrow}</span>
      </span>
      <h2 className="display-6 fw-bold kt-text-cream mb-3">{title}</h2>
      <div className={`kt-gold-line mb-3 ${isCenter ? 'mx-auto' : ''}`} />
      {subtitle && <p className="kt-text-muted-gold mb-0 fs-6">{subtitle}</p>}
    </div>
  );
};
