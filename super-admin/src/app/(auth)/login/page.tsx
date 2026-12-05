'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Lock, Mail, Eye, EyeOff, ArrowRight, AlertCircle, ShieldCheck } from 'lucide-react';
import { AuthService } from '../../../services/authService';

function getSafeDestination(destination: string | null): string {
  if (!destination || !destination.startsWith('/') || destination.startsWith('//') || destination.includes('\\')) {
    return '/';
  }
  if (destination === '/login' || destination.startsWith('/login?')) {
    return '/';
  }
  return destination;
}

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    const searchParams = new URLSearchParams(window.location.search);
    if (searchParams.get('expired') === '1' || searchParams.get('session_expired') === 'true') {
      setErrorMessage('Your administrator session has expired. Please sign in again.');
    }
  }, []);

  const handleLogin = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage('');
    setIsLoading(true);

    try {
      const response = await AuthService.login({ email, password });
      if (response.success) {
        const searchParams = new URLSearchParams(window.location.search);
        router.replace(getSafeDestination(searchParams.get('next')));
      } else {
        setErrorMessage(response.error || 'Unable to sign in. Check your credentials and try again.');
      }
    } catch {
      setErrorMessage('Unable to sign in right now. Please try again later.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      className="min-vh-100 d-flex align-items-center justify-content-center p-3"
      style={{
        backgroundColor: '#151515',
        backgroundImage:
          'radial-gradient(circle at 50% 12%, rgba(201,154,50,.2), transparent 55%), radial-gradient(circle at 8% 95%, rgba(155,107,22,.12), transparent 42%)',
      }}
    >
      <div className="w-100" style={{ maxWidth: 450 }}>
        <div
          className="card rounded-4 overflow-hidden border"
          style={{
            background: 'linear-gradient(180deg, #24221d, #1a1916)',
            borderColor: 'rgba(201,154,50,.36)',
            boxShadow: '0 24px 70px rgba(0,0,0,.5)',
          }}
        >
          <div
            className="p-4 pt-5 pb-4 text-center border-bottom"
            style={{ background: 'rgba(201,154,50,.06)', borderColor: 'rgba(201,154,50,.2)' }}
          >
            <div
              className="position-relative mx-auto rounded-3 overflow-hidden mb-3"
              style={{ width: 82, height: 82, border: '1px solid rgba(245,211,107,.55)' }}
            >
              <Image
                src="/branding/kings-taxi-official-auth-logo.jpg"
                alt="Kings Taxi logo"
                fill
                sizes="82px"
                style={{ objectFit: 'contain' }}
                priority
              />
            </div>
            <h1 className="h4 fw-bold mb-2" style={{ color: '#F7F2E5', letterSpacing: '.04em' }}>
              KINGS TAXI
            </h1>
            <span
              className="badge text-uppercase fw-bold px-3 py-2"
              style={{ background: 'linear-gradient(135deg,#C99A32,#F5D36B)', color: '#151515', letterSpacing: '.06em' }}
            >
              <ShieldCheck size={14} className="me-1" aria-hidden="true" />
              Super Admin Portal
            </span>
            <p className="small mt-3 mb-0" style={{ color: '#BDA66B' }}>
              Sign in to manage platform operations
            </p>
          </div>

          <div className="p-4 p-sm-5">
            {errorMessage && (
              <div
                className="alert d-flex align-items-center gap-2 py-2 px-3 mb-4 rounded-3"
                role="alert"
                style={{ background: 'rgba(185,28,28,.15)', borderColor: 'rgba(248,113,113,.4)', color: '#fecaca' }}
              >
                <AlertCircle size={18} className="flex-shrink-0" />
                <div>{errorMessage}</div>
              </div>
            )}

            <form onSubmit={handleLogin} autoComplete="off">
              <div className="mb-3">
                <label htmlFor="admin-email" className="form-label small fw-semibold" style={{ color: '#F7F2E5' }}>
                  Administrator Email
                </label>
                <div className="position-relative">
                  <Mail size={16} className="position-absolute top-50 start-0 translate-middle-y ms-3" style={{ color: '#BDA66B' }} aria-hidden="true" />
                  <input
                    id="admin-email"
                    name="admin-login-email"
                    type="email"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    maxLength={254}
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    className="form-control ps-5 py-2 shadow-none"
                    placeholder="name@example.com"
                    style={{ background: '#151515', borderColor: 'rgba(201,154,50,.32)', color: '#F7F2E5' }}
                  />
                </div>
              </div>

              <div className="mb-4">
                <div className="d-flex align-items-center justify-content-between mb-1">
                  <label htmlFor="admin-password" className="form-label small fw-semibold mb-0" style={{ color: '#F7F2E5' }}>
                    Password
                  </label>
                  <Link href="/forgot-password" className="small text-decoration-none fw-semibold" style={{ color: '#F5D36B' }}>
                    Forgot Password?
                  </Link>
                </div>
                <div className="position-relative">
                  <Lock size={16} className="position-absolute top-50 start-0 translate-middle-y ms-3" style={{ color: '#BDA66B' }} aria-hidden="true" />
                  <input
                    id="admin-password"
                    name="admin-login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    maxLength={128}
                    required
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    className="form-control ps-5 pe-5 py-2 shadow-none"
                    placeholder="Enter your password"
                    style={{ background: '#151515', borderColor: 'rgba(201,154,50,.32)', color: '#F7F2E5' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                    className="btn position-absolute top-50 end-0 translate-middle-y me-2 p-1 border-0 shadow-none"
                    style={{ color: '#BDA66B' }}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="btn w-100 py-2 fw-bold d-flex align-items-center justify-content-center gap-2 rounded-3"
                style={{ background: 'linear-gradient(135deg,#C99A32,#F5D36B)', color: '#151515', minHeight: 46 }}
              >
                {isLoading ? (
                  <>
                    <span className="spinner-border spinner-border-sm" role="status" />
                    <span>Verifying credentials...</span>
                  </>
                ) : (
                  <>
                    <span>Sign In to Super Admin</span>
                    <ArrowRight size={17} aria-hidden="true" />
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
        <div className="text-center small mt-4" style={{ color: '#BDA66B', fontSize: '.75rem' }}>
          Kings Taxi Mobility &amp; Tourism Platform • Secure Operations Console
        </div>
      </div>
    </div>
  );
}
