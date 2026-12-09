import React, { useState } from 'react';

const panelStyle = {
  width: 'min(420px, 100%)',
  padding: '28px',
  borderRadius: '12px',
  border: '1px solid rgba(0, 255, 204, 0.25)',
  background: 'rgba(8, 12, 24, 0.96)',
  boxShadow: '0 24px 80px rgba(0,0,0,0.45)',
  boxSizing: 'border-box',
};

export default function AuthScreen({ onAuthenticated }) {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const isRegister = mode === 'register';

  async function submit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const response = await fetch(`/api/auth/${isRegister ? 'register' : 'login'}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = response.status === 204 ? {} : await response.json();
      if (!response.ok) throw new Error(data.error || 'Authentication failed.');
      onAuthenticated(data.user);
    } catch (requestError) {
      setError(requestError.message || 'Could not reach the authentication server.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: '24px', boxSizing: 'border-box', background: 'radial-gradient(circle at 50% 0%, #0c152b 0%, #02040a 85%)', color: '#f3f4f6', fontFamily: '"Inter", system-ui, sans-serif' }}>
      <section style={panelStyle} aria-labelledby="auth-title">
        <div style={{ color: '#00ffcc', fontSize: '11px', letterSpacing: '0.14em', textTransform: 'uppercase' }}>Hack the Boxx</div>
        <h1 id="auth-title" style={{ margin: '10px 0 6px', fontSize: '26px' }}>{isRegister ? 'Create your account' : 'Sign in'}</h1>
        <p style={{ margin: '0 0 22px', color: '#94a3b8', fontSize: '14px' }}>
          {isRegister ? 'Register to enter the cyber range.' : 'Sign in to continue to the cyber range.'}
        </p>

        <form onSubmit={submit}>
          <label htmlFor="auth-email" style={{ display: 'block', marginBottom: '6px', fontSize: '13px' }}>Email</label>
          <input id="auth-email" name="email" type="email" autoComplete="email" required maxLength="254" value={email} onChange={event => setEmail(event.target.value)} style={fieldStyle} />
          <label htmlFor="auth-password" style={{ display: 'block', margin: '16px 0 6px', fontSize: '13px' }}>Password</label>
          <input id="auth-password" name="password" type="password" autoComplete={isRegister ? 'new-password' : 'current-password'} required minLength={isRegister ? 12 : 1} maxLength="128" value={password} onChange={event => setPassword(event.target.value)} style={fieldStyle} />
          {isRegister && <p style={{ margin: '7px 0 0', color: '#64748b', fontSize: '12px' }}>Use at least 12 characters.</p>}
          {error && <p role="alert" style={{ color: '#fca5a5', fontSize: '13px', margin: '14px 0 0' }}>{error}</p>}
          <button type="submit" disabled={busy} style={{ ...buttonStyle, opacity: busy ? 0.7 : 1 }}>
            {busy ? 'Please wait…' : isRegister ? 'Create account' : 'Sign in'}
          </button>
        </form>

        <p style={{ margin: '18px 0 0', color: '#94a3b8', fontSize: '13px', textAlign: 'center' }}>
          {isRegister ? 'Already have an account?' : 'New here?'}{' '}
          <button type="button" onClick={() => { setMode(isRegister ? 'login' : 'register'); setError(''); }} style={linkStyle}>
            {isRegister ? 'Sign in' : 'Create an account'}
          </button>
        </p>
      </section>
    </main>
  );
}

const fieldStyle = {
  width: '100%', boxSizing: 'border-box', padding: '11px 12px', borderRadius: '6px',
  border: '1px solid #334155', background: '#020408', color: '#fff', fontSize: '14px',
  outlineColor: '#00ffcc',
};
const buttonStyle = {
  width: '100%', marginTop: '20px', padding: '11px 14px', border: 0, borderRadius: '6px',
  background: '#00b894', color: '#00120e', fontWeight: 700, fontSize: '14px', cursor: 'pointer',
};
const linkStyle = {
  padding: 0, border: 0, background: 'none', color: '#00ffcc', font: 'inherit', cursor: 'pointer',
};
