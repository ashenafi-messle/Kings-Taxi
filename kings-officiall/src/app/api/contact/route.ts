import { NextRequest, NextResponse } from 'next/server';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: 'Invalid request body.' }, { status: 400 });
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim() : '';
  const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
  const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
  const message = typeof body.message === 'string' ? body.message.trim() : '';

  if (!name || name.length > 100 || !EMAIL_PATTERN.test(email) || email.length > 160) {
    return NextResponse.json({ message: 'Please provide a valid name and email address.' }, { status: 400 });
  }
  if (!subject || subject.length > 160) {
    return NextResponse.json({ message: 'Please provide a subject.' }, { status: 400 });
  }
  if (!message || message.length > 5000) {
    return NextResponse.json({ message: 'Please provide a message between 1 and 5000 characters.' }, { status: 400 });
  }
  if (phone.length > 40) {
    return NextResponse.json({ message: 'Please provide a valid phone number.' }, { status: 400 });
  }

  const contactApiUrl = (process.env.CONTACT_API_URL || '').trim();
  if (!contactApiUrl) {
    return NextResponse.json(
      {
        message:
          'Online submission is not configured yet. Please use the official email or Telegram channel.',
      },
      { status: 503 }
    );
  }

  try {
    const response = await fetch(contactApiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(process.env.CONTACT_API_KEY
          ? { Authorization: `Bearer ${process.env.CONTACT_API_KEY}` }
          : {}),
      },
      body: JSON.stringify({ name, email, phone, subject, message }),
      cache: 'no-store',
    });

    if (!response.ok) {
      return NextResponse.json(
        { message: 'The message could not be submitted. Please try another contact channel.' },
        { status: 502 }
      );
    }

    return NextResponse.json({ message: 'Your message was submitted successfully.' }, { status: 200 });
  } catch {
    return NextResponse.json(
      { message: 'The submission service is unavailable. Please try another contact channel.' },
      { status: 502 }
    );
  }
}
