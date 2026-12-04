import type { Metadata } from 'next';
import { ContactForm } from '@/components/ContactForm';
import { SectionHeading } from '@/components/SectionHeading';
import { siteConfig } from '@/config/siteConfig';
import { brandAssets } from '@/config/brandAssets';

export const metadata: Metadata = {
  title: 'Contact Kings Taxi',
  description: 'Contact Kings Taxi for ride, tourism, hotel, and Passenger app support in Gondar.',
};

export default function ContactPage() {
  return (
    <div className="py-5">
      <div className="container py-md-4">
        <SectionHeading
          eyebrow="Contact Us"
          title="Let's Talk About Your Next Journey"
          subtitle="Reach Kings Taxi through an official channel or submit a website inquiry."
        />
        <div className="text-center mb-4">
          <img src={brandAssets.platformLogo} alt="Kings Taxi official platform logo" loading="lazy" className="object-fit-contain rounded-4" style={{ width: 150, height: 150, background: '#151515', border: '1px solid rgba(201,154,50,.35)' }} />
        </div>

        <div className="row g-4">
          <div className="col-12 col-lg-5">
            <div className="kt-card p-4 p-md-5 h-100">
              <h2 className="h4 fw-bold kt-text-cream mb-4">Official Contact Channels</h2>
              <div className="d-flex flex-column gap-3">
                {siteConfig.contact.email && (
                  <a href={`mailto:${siteConfig.contact.email}`} className="kt-glass p-3 d-flex align-items-center gap-3 text-decoration-none">
                    <span className="kt-icon-circle" style={{ width: 44, height: 44 }}><i className="bi bi-envelope-fill" /></span>
                    <div><small className="d-block kt-text-muted-gold">Email</small><strong className="kt-text-cream">{siteConfig.contact.email}</strong></div>
                  </a>
                )}
                {siteConfig.contact.phone && (
                  <a href={`tel:${siteConfig.contact.phone}`} className="kt-glass p-3 d-flex align-items-center gap-3 text-decoration-none">
                    <span className="kt-icon-circle" style={{ width: 44, height: 44 }}><i className="bi bi-telephone-fill" /></span>
                    <div><small className="d-block kt-text-muted-gold">Phone</small><strong className="kt-text-cream">{siteConfig.contact.phone}</strong></div>
                  </a>
                )}
                {siteConfig.contact.telegramUrl && (
                  <a href={siteConfig.contact.telegramUrl} target="_blank" rel="noopener noreferrer" className="kt-glass p-3 d-flex align-items-center gap-3 text-decoration-none">
                    <span className="kt-icon-circle" style={{ width: 44, height: 44 }}><i className="bi bi-telegram" /></span>
                    <div><small className="d-block kt-text-muted-gold">Telegram</small><strong className="kt-text-cream">{siteConfig.contact.telegramHandle}</strong></div>
                  </a>
                )}
                {siteConfig.contact.whatsappUrl && (
                  <a href={siteConfig.contact.whatsappUrl} target="_blank" rel="noopener noreferrer" className="kt-glass p-3 d-flex align-items-center gap-3 text-decoration-none">
                    <span className="kt-icon-circle" style={{ width: 44, height: 44 }}><i className="bi bi-whatsapp" /></span>
                    <div><small className="d-block kt-text-muted-gold">WhatsApp</small><strong className="kt-text-cream">Send a direct message</strong></div>
                  </a>
                )}
                {siteConfig.contact.officeAddress && (
                  <div className="kt-glass p-3 d-flex align-items-center gap-3">
                    <span className="kt-icon-circle" style={{ width: 44, height: 44 }}><i className="bi bi-geo-alt-fill" /></span>
                    <div><small className="d-block kt-text-muted-gold">Office</small><strong className="kt-text-cream">{siteConfig.contact.officeAddress}</strong></div>
                  </div>
                )}
              </div>
            </div>
          </div>
          <div className="col-12 col-lg-7">
            <div className="kt-card p-4 p-md-5">
              <h2 className="h4 fw-bold kt-text-cream mb-4">Send a Message</h2>
              <ContactForm />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
