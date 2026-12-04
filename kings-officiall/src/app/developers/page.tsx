import type { Metadata } from 'next';
import { SectionHeading } from '@/components/SectionHeading';
import { brandAssets } from '@/config/brandAssets';

export const metadata: Metadata = {
  title: 'Kings Taxi Developers | Ardab Tech Solutions S.C.',
  description: 'Meet the Kings Taxi development leadership and technology team.',
};

const DEVELOPERS = [
  {
    initials: 'AE',
    image: brandAssets.ashAmbeluPortrait,
    alt: 'Portrait of Eng. Ambelu Endalew',
    name: 'Eng. Ambelu Endalew',
    title: 'PhD Researcher',
    description:
      'Platform leadership, research, and technology development supporting Kings Taxi as a connected mobility and tourism platform.',
  },
  {
    initials: 'AM',
    image: brandAssets.ashenafiPortrait,
    alt: 'Portrait of Ashenafi Messle',
    name: 'Ashenafi Messle',
    title: 'Senior Software Developer',
    description:
      'Software development across the Kings Taxi platform, including mobile applications, backend services, and digital platform capabilities.',
  },
];

export default function DevelopersPage() {
  return (
    <div className="py-5">
      <div className="container py-md-4">
        <SectionHeading
          eyebrow="The Team"
          title="People Behind Kings Taxi"
          subtitle="Professional technology leadership and software development for Gondar's connected mobility and tourism platform."
        />

        <div className="row g-4 justify-content-center mb-5">
          {DEVELOPERS.map((developer) => (
            <div className="col-12 col-md-6 col-lg-5" key={developer.name}>
              <article className="kt-card p-4 p-md-5 h-100 text-center">
                <img
                  src={developer.image}
                  alt={developer.alt}
                  loading="lazy"
                  className="mx-auto mb-4 d-block rounded-circle object-fit-cover"
                  style={{
                    width: 112,
                    height: 112,
                    border: '2px solid rgba(245, 211, 107, 0.55)',
                    background: 'radial-gradient(circle, rgba(201,154,50,.18), rgba(21,21,21,.96) 70%)',
                    boxShadow: '0 10px 28px rgba(201,154,50,.16)',
                  }}
                />
                <h2 className="h4 fw-bold kt-text-cream mb-1">{developer.name}</h2>
                <p className="small text-uppercase fw-bold kt-text-gold mb-3">{developer.title}</p>
                <p className="kt-text-muted-gold mb-0">{developer.description}</p>
              </article>
            </div>
          ))}
        </div>

        <div className="kt-card p-4 p-md-5 text-center">
          <span className="kt-section-label mb-3"><i className="bi bi-buildings" /><span>Company Credit</span></span>
          <h2 className="h3 fw-bold kt-gradient-text mb-3">Ardab Tech Solutions S.C.</h2>
          <p className="kt-text-muted-gold mb-0 mx-auto" style={{ maxWidth: 620 }}>
            Technology and platform development by Ardab Tech Solutions S.C.
          </p>
        </div>
      </div>
    </div>
  );
}
