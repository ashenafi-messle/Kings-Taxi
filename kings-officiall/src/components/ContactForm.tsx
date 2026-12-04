'use client';

import React, { useState } from 'react';

type FormStatus = 'idle' | 'loading' | 'success' | 'error';

export function ContactForm() {
  const [status, setStatus] = useState<FormStatus>('idle');
  const [message, setMessage] = useState('');

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus('loading');
    setMessage('');

    const form = event.currentTarget;
    const formData = new FormData(form);
    const payload = Object.fromEntries(formData.entries());

    const name = String(payload.name || '').trim();
    const email = String(payload.email || '').trim();
    const subject = String(payload.subject || '').trim();
    const body = String(payload.message || '').trim();
    const phone = String(payload.phone || '').trim();
    const website = String(payload.website || '').trim();

    if (website) {
      setStatus('error');
      setMessage('Unable to submit this request.');
      return;
    }
    if (!name || !email || !subject || !body) {
      setStatus('error');
      setMessage('Please complete all required fields.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setStatus('error');
      setMessage('Please enter a valid email address.');
      return;
    }

    try {
      const response = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, phone, subject, message: body }),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setStatus('error');
        setMessage(data.message || 'The message could not be submitted. Please try another contact channel.');
        return;
      }

      setStatus('success');
      setMessage('Your message was submitted successfully.');
      form.reset();
    } catch {
      setStatus('error');
      setMessage('The message could not be submitted. Please try again or use email or Telegram.');
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <div className="row g-3">
        <div className="col-12 col-md-6">
          <label className="form-label small fw-bold kt-text-cream" htmlFor="contact-name">Full name *</label>
          <input id="contact-name" name="name" className="form-control kt-input" maxLength={100} required />
        </div>
        <div className="col-12 col-md-6">
          <label className="form-label small fw-bold kt-text-cream" htmlFor="contact-email">Email address *</label>
          <input id="contact-email" name="email" type="email" className="form-control kt-input" maxLength={160} required />
        </div>
        <div className="col-12 col-md-6">
          <label className="form-label small fw-bold kt-text-cream" htmlFor="contact-phone">Phone number</label>
          <input id="contact-phone" name="phone" type="tel" className="form-control kt-input" maxLength={40} />
        </div>
        <div className="col-12 col-md-6">
          <label className="form-label small fw-bold kt-text-cream" htmlFor="contact-subject">Subject *</label>
          <input id="contact-subject" name="subject" className="form-control kt-input" maxLength={160} required />
        </div>
        <div className="col-12">
          <label className="form-label small fw-bold kt-text-cream" htmlFor="contact-message">Message *</label>
          <textarea id="contact-message" name="message" className="form-control kt-input" rows={6} maxLength={5000} required />
        </div>
        <div className="d-none" aria-hidden="true">
          <label htmlFor="contact-website">Website</label>
          <input id="contact-website" name="website" tabIndex={-1} autoComplete="off" />
        </div>
        <div className="col-12">
          {status !== 'idle' && (
            <div
              className={`alert mb-3 ${status === 'success' ? 'alert-success' : status === 'error' ? 'alert-danger' : 'alert-secondary'}`}
              role="status"
            >
              {message || 'Submitting your message...'}
            </div>
          )}
          <button type="submit" className="kt-btn-gold" disabled={status === 'loading'}>
            <i className="bi bi-send-fill" aria-hidden="true" />
            <span>{status === 'loading' ? 'Submitting...' : 'Send Message'}</span>
          </button>
        </div>
      </div>
    </form>
  );
}
