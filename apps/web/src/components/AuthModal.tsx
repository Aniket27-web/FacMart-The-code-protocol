import { useState } from 'react';
import { ApiClientError, type AuthSession, type FacMartApiClient } from '@facmart/shared';

interface AuthModalProps {
  api: FacMartApiClient;
  portalRole: 'customer' | 'seller';
  demoMode?: boolean;
  onSuccess: (session: AuthSession) => void;
  onClose: () => void;
}

const DEMO_ACCOUNTS = [
  { label: 'Buyer (Demo)', role: 'customer' as const, email: 'customer@facmart.in', pass: 'Demo@1234' },
  { label: 'Seller (Demo)', role: 'seller' as const, email: 'localshop@facmart.in', pass: 'Demo@1234' },
];

export function AuthModal({
  api,
  portalRole,
  demoMode = import.meta.env.DEV,
  onSuccess,
  onClose,
}: AuthModalProps) {
  const role = portalRole;
  const [screen, setScreen] = useState<'login' | 'register' | 'forgot'>('login');
  const [loginMethod, setLoginMethod] = useState<'password' | 'otp'>('password');

  // Shared login / register fields
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);

  // Registration-only fields
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [sellerType, setSellerType] = useState<
    'local_shop' | 'industrial_supplier' | 'repair_shop' | 'factory_store'
  >('repair_shop');
  const [businessName, setBusinessName] = useState('');
  const [address, setAddress] = useState('Hingna MIDC Industrial Area');
  const [city, setCity] = useState('Nagpur');

  // Forgot password fields
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetOtpSent, setResetOtpSent] = useState(false);
  const [newPassword, setNewPassword] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const resetMessages = () => {
    setError(null);
    setInfo(null);
  };

  const completeLogin = (session: AuthSession) => {
    const allowed = role === 'seller'
      ? session.user.role === 'seller'
      : session.user.role === 'customer' || session.user.role === 'factory' || session.user.role === 'admin';
    if (!allowed) {
      setError(`This account belongs to the ${session.user.role === 'seller' ? 'seller' : 'buyer'} portal. Use that sign-in window.`);
      return;
    }
    onSuccess(session);
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    resetMessages();
    try {
      const session = await api.login({ identifier, password });
      completeLogin(session);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleSendLoginOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    resetMessages();
    try {
      const res = await api.requestLoginOtp({ phone, role });
      setOtpSent(true);
      setDevOtpHint(res.devOtp ?? null);
      setInfo(`6-digit OTP sent to ${res.phone}.`);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'ACCOUNT_NOT_REGISTERED') {
        setScreen('register');
        setInfo('Number is not registered yet. Complete registration below.');
      } else {
        setError((err as Error).message);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyLoginOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    resetMessages();
    try {
      const session = await api.verifyLoginOtp({ phone, otp });
      completeLogin(session);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    resetMessages();
    try {
      const session = await api.register({
        name,
        email,
        phone,
        password,
        role,
        ...(role === 'seller'
          ? {
              businessName,
              address,
              city,
              lat: 21.1045,
              lng: 78.9835,
              sellerType,
              supportsEmergency: true,
            }
          : {}),
      });
      completeLogin(session);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleSendResetOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    resetMessages();
    try {
      const res = await api.forgotPassword({ identifier: resetIdentifier });
      setResetOtpSent(true);
      setDevOtpHint(res.devOtp ?? null);
      setInfo('If an account exists, a 6-digit reset OTP has been sent.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    resetMessages();
    try {
      await api.resetPassword({ identifier: resetIdentifier, otp, newPassword });
      setScreen('login');
      setLoginMethod('password');
      setIdentifier(resetIdentifier);
      setPassword('');
      setOtp('');
      setResetOtpSent(false);
      setDevOtpHint(null);
      setInfo('Password updated. Sign in with your new password.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const quickLogin = async (demoEmail: string, demoPass: string) => {
    setBusy(true);
    resetMessages();
    try {
      const session = await api.login({ email: demoEmail, password: demoPass });
      completeLogin(session);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={`${role === 'customer' ? 'Buyer' : 'Seller'} sign-in`}>
      <div className="modal-panel" style={{ maxWidth: 480 }}>
        <div className="row-between" style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <img
              src="/facmart-logo.png"
              alt="FacMart"
              width="44"
              height="44"
              style={{ objectFit: 'contain', borderRadius: 4 }}
            />
            <h2 style={{ margin: 0, fontSize: '1.15rem' }}>
              {screen === 'login'
                ? `${role === 'customer' ? 'Buyer' : 'Seller Portal'} Sign In`
                : screen === 'register'
                ? 'Create FacMart Account'
                : 'Reset Password'}
            </h2>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="alert" style={{ marginBottom: 12 }}>
          {role === 'customer' ? 'Buyer account' : 'Seller portal'} sign-in
        </div>

        {/* Top Navigation Tabs: Sign In vs Create Account */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 14, borderBottom: '1px solid var(--border-soft)', paddingBottom: 10 }}>
          <button
            type="button"
            className={`btn btn-sm ${screen === 'login' ? 'btn-primary' : ''}`}
            onClick={() => {
              setScreen('login');
              resetMessages();
            }}
          >
            Already registered? Sign In
          </button>
          <button
            type="button"
            className={`btn btn-sm ${screen === 'register' ? 'btn-primary' : ''}`}
            onClick={() => {
              setScreen('register');
              resetMessages();
            }}
          >
            New {role === 'customer' ? 'Buyer' : 'Seller'}? Register
          </button>
        </div>

        {error && <div className="alert alert-error">{error}</div>}
        {info && <div className="alert alert-success">{info}</div>}

        {screen === 'login' && (
          <div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
              <button
                type="button"
                className={`btn btn-sm ${loginMethod === 'password' ? 'btn-primary' : ''}`}
                onClick={() => {
                  setLoginMethod('password');
                  resetMessages();
                }}
              >
                Password Login
              </button>
              <button
                type="button"
                className={`btn btn-sm ${loginMethod === 'otp' ? 'btn-primary' : ''}`}
                onClick={() => {
                  setLoginMethod('otp');
                  resetMessages();
                }}
              >
                Mobile OTP Login
              </button>
            </div>

            {loginMethod === 'password' ? (
              <form onSubmit={handlePasswordLogin}>
                <div className="field">
                  <label>Email or Mobile Number</label>
                  <input
                    required
                    placeholder="e.g. customer@facmart.in or 9800000002"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                  />
                </div>
                <div className="field">
                  <div className="row-between">
                    <label>Password</label>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ border: 'none', padding: 0, color: 'var(--primary)' }}
                      onClick={() => {
                        setScreen('forgot');
                        setResetIdentifier(identifier);
                        resetMessages();
                      }}
                    >
                      Forgot password?
                    </button>
                  </div>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
                <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={busy}>
                  {busy ? 'Signing in...' : `Sign In as ${role === 'customer' ? 'Buyer' : 'Seller'}`}
                </button>
              </form>
            ) : !otpSent ? (
              <form onSubmit={handleSendLoginOtp}>
                <div className="field">
                  <label>Registered Mobile Number</label>
                  <input
                    required
                    placeholder="10-digit number e.g. 9800000002"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </div>
                <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={busy}>
                  {busy ? 'Sending OTP...' : 'Send 6-Digit OTP'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyLoginOtp}>
                <div className="field">
                  <label>Mobile Number</label>
                  <input value={phone} disabled />
                </div>
                {devOtpHint && (
                  <div className="alert alert-success">
                    Dev OTP: <strong>{devOtpHint}</strong>
                  </div>
                )}
                <div className="field">
                  <label>Enter 6-Digit OTP</label>
                  <input
                    required
                    maxLength={6}
                    placeholder="6-digit OTP"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value)}
                  />
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={busy}>
                    {busy ? 'Verifying...' : 'Verify & Sign In'}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setOtpSent(false);
                      setOtp('');
                      setDevOtpHint(null);
                    }}
                  >
                    Change Number
                  </button>
                </div>
              </form>
            )}

            {demoMode && (
              <div style={{ marginTop: 14, borderTop: '1px solid var(--border-soft)', paddingTop: 12 }}>
                <div className="muted" style={{ marginBottom: 6 }}>
                  Quick Sign In:
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {DEMO_ACCOUNTS.filter((d) => d.role === role).map((d) => (
                    <button
                      key={d.email}
                      type="button"
                      className="btn btn-sm"
                      disabled={busy}
                      onClick={() => quickLogin(d.email, d.pass)}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {screen === 'register' && (
          <form onSubmit={handleRegister}>
            <div className="field">
              <label>Full Name</label>
              <input required value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="grid-2">
              <div className="field">
                <label>Mobile Number (for OTP login)</label>
                <input
                  required
                  placeholder="10-digit e.g. 9876543210"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Email</label>
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
            </div>

            {role === 'seller' && (
              <>
                <div className="grid-2">
                  <div className="field">
                    <label>Shop / Business Name</label>
                    <input
                      required
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Seller Type</label>
                    <select
                      value={sellerType}
                      onChange={(e) => setSellerType(e.target.value as typeof sellerType)}
                    >
                      <option value="repair_shop">Motor / Machine Repair Shop</option>
                      <option value="local_shop">Local Hardware Dealer</option>
                      <option value="industrial_supplier">Industrial Supplier</option>
                      <option value="factory_store">Factory Surplus Store</option>
                    </select>
                  </div>
                </div>
                <div className="grid-2">
                  <div className="field">
                    <label>Address</label>
                    <input required value={address} onChange={(e) => setAddress(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>City</label>
                    <input required value={city} onChange={(e) => setCity(e.target.value)} />
                  </div>
                </div>
              </>
            )}

            <div className="field">
              <label>Password (min 8 chars, letter + number)</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={busy}>
              {busy
                ? 'Creating account...'
                : `Create ${role === 'customer' ? 'Buyer' : 'Seller'} Account`}
            </button>
          </form>
        )}

        {screen === 'forgot' && (
          <div>
            {!resetOtpSent ? (
              <form onSubmit={handleSendResetOtp}>
                <div className="field">
                  <label>Registered Email or Mobile Number</label>
                  <input
                    required
                    placeholder="Email or 10-digit mobile number"
                    value={resetIdentifier}
                    onChange={(e) => setResetIdentifier(e.target.value)}
                  />
                </div>
                <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={busy}>
                  {busy ? 'Sending OTP...' : 'Send Password Reset OTP'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleResetPassword}>
                {devOtpHint && (
                  <div className="alert alert-success">
                    Dev Reset OTP: <strong>{devOtpHint}</strong>
                  </div>
                )}
                <div className="field">
                  <label>6-Digit OTP</label>
                  <input
                    required
                    maxLength={6}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>New Password (min 8 chars, letter + number)</label>
                  <input
                    type="password"
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                </div>
                <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={busy}>
                  {busy ? 'Updating...' : 'Reset Password'}
                </button>
              </form>
            )}
            <button
              type="button"
              className="btn btn-sm"
              style={{ marginTop: 10 }}
              onClick={() => {
                setScreen('login');
                setResetOtpSent(false);
                setDevOtpHint(null);
                resetMessages();
              }}
            >
              Back to Sign In
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
