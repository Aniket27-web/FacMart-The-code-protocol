import { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { ApiClientError, type AuthSession, type FacMartApiClient } from '@facmart/shared';

interface AccountScreenProps {
  api: FacMartApiClient;
  demoMode?: boolean;
  session: AuthSession | null;
  onLogin: (session: AuthSession) => void;
  onLogout: () => void;
}

const DEMO_USERS = [
  { label: 'Buyer (Demo)', role: 'customer' as const, email: 'customer@facmart.in', pass: 'Demo@1234' },
  { label: 'Seller (Demo)', role: 'seller' as const, email: 'localshop@facmart.in', pass: 'Demo@1234' },
];

export function AccountScreen({
  api,
  demoMode = false,
  session,
  onLogin,
  onLogout,
}: AccountScreenProps) {
  const [role, setRole] = useState<'customer' | 'seller' | null>(null);
  const selectedRole = role ?? 'customer';
  const [screen, setScreen] = useState<'login' | 'register' | 'forgot'>('login');
  const [loginMethod, setLoginMethod] = useState<'password' | 'otp'>('password');

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [sellerType, setSellerType] = useState<
    'repair_shop' | 'local_shop' | 'industrial_supplier' | 'factory_store'
  >('repair_shop');
  const [address, setAddress] = useState('Hingna MIDC Industrial Area');
  const [city, setCity] = useState('Nagpur');

  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetOtpSent, setResetOtpSent] = useState(false);
  const [newPassword, setNewPassword] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const clearMessages = () => {
    setError(null);
    setInfo(null);
  };

  const completeLogin = (next: AuthSession) => {
    const allowed = role === 'seller'
      ? next.user.role === 'seller'
      : next.user.role === 'customer' || next.user.role === 'factory' || next.user.role === 'admin';
    if (!allowed) {
      setError(`This account belongs to the ${next.user.role === 'seller' ? 'seller' : 'buyer'} portal. Go back and choose that sign-in window.`);
      return;
    }
    onLogin(next);
  };

  const handlePasswordLogin = async (e = identifier, p = password) => {
    setBusy(true);
    clearMessages();
    try {
      const s = await api.login({ identifier: e, password: p });
      completeLogin(s);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleRequestOtp = async () => {
    setBusy(true);
    clearMessages();
    try {
      const res = await api.requestLoginOtp({ phone, role: selectedRole });
      setOtpSent(true);
      setDevOtpHint(res.devOtp ?? null);
      setInfo(`6-digit OTP sent to ${res.phone}`);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'ACCOUNT_NOT_REGISTERED') {
        setScreen('register');
        setInfo('Number is not registered. Complete registration below.');
      } else {
        setError((err as Error).message);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async () => {
    setBusy(true);
    clearMessages();
    try {
      const s = await api.verifyLoginOtp({ phone, otp });
      completeLogin(s);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async () => {
    setBusy(true);
    clearMessages();
    try {
      const s = await api.register({
        name,
        email,
        phone,
        password,
        role: selectedRole,
        ...(selectedRole === 'seller'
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
      completeLogin(s);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleSendResetOtp = async () => {
    setBusy(true);
    clearMessages();
    try {
      const res = await api.forgotPassword({ identifier: resetIdentifier });
      setResetOtpSent(true);
      setDevOtpHint(res.devOtp ?? null);
      setInfo('If registered, a 6-digit reset OTP has been sent.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async () => {
    setBusy(true);
    clearMessages();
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

  if (session) {
    return (
      <View style={styles.container}>
        <View style={styles.card}>
          <Text style={styles.heading}>{session.user.name}</Text>
          <Text style={styles.muted}>
            {session.user.email} • {session.user.phone}
          </Text>
          <Text style={styles.muted}>
            Role: {session.user.role === 'customer' ? 'buyer' : session.user.role}
          </Text>
          {session.sellerProfile && (
            <Text style={styles.muted}>
              Seller: {session.sellerProfile.businessName} ({session.sellerProfile.verificationStatus})
            </Text>
          )}
          <Pressable style={[styles.btn, { backgroundColor: '#991b1b', marginTop: 12 }]} onPress={onLogout}>
            <Text style={styles.btnText}>Sign Out</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (!role) {
    return (
      <View style={styles.container}>
        <View style={{ alignItems: 'center', marginBottom: 12 }}>
          <Image source={require('../../assets/facmart-logo.png')} style={{ width: 92, height: 92 }} resizeMode="contain" />
          <Text style={styles.heading}>Choose your FAC MART workspace</Text>
        </View>
        <Pressable style={styles.card} onPress={() => setRole('customer')}>
          <Text style={styles.heading}>Buyer Login</Text>
          <Text style={styles.muted}>Search parts, create emergency requests, compare supplier offers, and track orders.</Text>
        </Pressable>
        <Pressable style={styles.card} onPress={() => setRole('seller')}>
          <Text style={styles.heading}>Seller Portal Login</Text>
          <Text style={styles.muted}>Manage inventory, respond to emergency requests, and handle orders.</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: 24 }}>
      <View style={{ alignItems: 'center', marginBottom: 10 }}>
        <Image
          source={require('../../assets/facmart-logo.png')}
          style={{ width: 88, height: 88, borderRadius: 6 }}
          resizeMode="contain"
        />
      </View>
      <Text style={[styles.heading, { textAlign: 'center' }]}>
        {screen === 'login'
          ? 'Sign in to FacMart'
          : screen === 'register'
          ? 'Create FacMart Account'
          : 'Reset Password'}
      </Text>

      <View style={[styles.rowBetween, { marginBottom: 10 }]}>
        <Text style={styles.subHead}>{role === 'seller' ? 'Seller Portal' : 'Buyer Account'}</Text>
        <Pressable onPress={() => { setRole(null); setScreen('login'); clearMessages(); }}>
          <Text style={styles.link}>Switch workspace</Text>
        </Pressable>
      </View>

      {/* Already Registered? Sign In vs Register Tab */}
      <View style={[styles.rowGap, { marginBottom: 12 }]}>
        <Pressable
          style={[styles.tabPill, screen === 'login' && styles.tabPillActive]}
          onPress={() => {
            setScreen('login');
            clearMessages();
          }}
        >
          <Text style={screen === 'login' ? styles.toggleTextActive : styles.toggleText}>
            Already registered? Sign In
          </Text>
        </Pressable>
        <Pressable
          style={[styles.tabPill, screen === 'register' && styles.tabPillActive]}
          onPress={() => {
            setScreen('register');
            clearMessages();
          }}
        >
          <Text style={screen === 'register' ? styles.toggleTextActive : styles.toggleText}>
            New {role === 'customer' ? 'Buyer' : 'Seller'}? Register
          </Text>
        </Pressable>
      </View>

      {error && <Text style={styles.err}>{error}</Text>}
      {info && <Text style={styles.ok}>{info}</Text>}

      {screen === 'login' && (
        <View style={styles.card}>
          <View style={[styles.rowGap, { marginBottom: 10 }]}>
            <Pressable
              style={[styles.tabPill, loginMethod === 'password' && styles.tabPillActive]}
              onPress={() => {
                setLoginMethod('password');
                clearMessages();
              }}
            >
              <Text style={loginMethod === 'password' ? styles.toggleTextActive : styles.toggleText}>
                Password
              </Text>
            </Pressable>
            <Pressable
              style={[styles.tabPill, loginMethod === 'otp' && styles.tabPillActive]}
              onPress={() => {
                setLoginMethod('otp');
                clearMessages();
              }}
            >
              <Text style={loginMethod === 'otp' ? styles.toggleTextActive : styles.toggleText}>
                Mobile OTP
              </Text>
            </Pressable>
          </View>

          {loginMethod === 'password' ? (
            <>
              <TextInput
                style={styles.input}
                placeholder="Email or Mobile Number"
                autoCapitalize="none"
                value={identifier}
                onChangeText={setIdentifier}
              />
              <TextInput
                style={styles.input}
                placeholder="Password"
                secureTextEntry
                value={password}
                onChangeText={setPassword}
              />
              <Pressable
                onPress={() => {
                  setScreen('forgot');
                  setResetIdentifier(identifier);
                  clearMessages();
                }}
                style={{ alignSelf: 'flex-end', marginBottom: 10 }}
              >
                <Text style={{ color: '#ea580c', fontWeight: '600', fontSize: 12 }}>
                  Forgot password?
                </Text>
              </Pressable>
              <Pressable
                style={styles.btn}
                disabled={busy}
                onPress={() => handlePasswordLogin()}
              >
                <Text style={styles.btnText}>
                  {busy ? 'Signing in...' : `Sign In as ${role === 'customer' ? 'Buyer' : 'Seller'}`}
                </Text>
              </Pressable>
            </>
          ) : !otpSent ? (
            <>
              <TextInput
                style={styles.input}
                placeholder="Registered Mobile Number (e.g. 9800000002)"
                keyboardType="phone-pad"
                value={phone}
                onChangeText={setPhone}
              />
              <Pressable style={styles.btn} disabled={busy} onPress={handleRequestOtp}>
                <Text style={styles.btnText}>{busy ? 'Sending...' : 'Send 6-Digit OTP'}</Text>
              </Pressable>
            </>
          ) : (
            <>
              {devOtpHint && <Text style={styles.ok}>Dev OTP: {devOtpHint}</Text>}
              <TextInput
                style={styles.input}
                placeholder="Enter 6-Digit OTP"
                keyboardType="number-pad"
                maxLength={6}
                value={otp}
                onChangeText={setOtp}
              />
              <Pressable style={styles.btn} disabled={busy} onPress={handleVerifyOtp}>
                <Text style={styles.btnText}>{busy ? 'Verifying...' : 'Verify & Sign In'}</Text>
              </Pressable>
              <Pressable
                style={{ marginTop: 8, alignItems: 'center' }}
                onPress={() => {
                  setOtpSent(false);
                  setOtp('');
                  setDevOtpHint(null);
                }}
              >
                <Text style={styles.muted}>Change Mobile Number</Text>
              </Pressable>
            </>
          )}

          {demoMode && (
            <>
              <Text style={[styles.muted, { marginTop: 14, marginBottom: 6 }]}>Quick Sign In:</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
        {DEMO_USERS.filter((d) => d.role === role).map((d) => (
                  <Pressable
                    key={d.email}
                    style={styles.demoBtn}
                    disabled={busy}
                    onPress={() => handlePasswordLogin(d.email, d.pass)}
                  >
                    <Text style={styles.demoText}>{d.label}</Text>
                  </Pressable>
                ))}
              </View>
            </>
          )}
        </View>
      )}

      {screen === 'register' && (
        <View style={styles.card}>
          <TextInput style={styles.input} placeholder="Full Name" value={name} onChangeText={setName} />
          <TextInput
            style={styles.input}
            placeholder="Mobile Number (for OTP login)"
            keyboardType="phone-pad"
            value={phone}
            onChangeText={setPhone}
          />
          <TextInput
            style={styles.input}
            placeholder="Email"
            autoCapitalize="none"
            value={email}
            onChangeText={setEmail}
          />
          {role === 'seller' && (
            <>
              <TextInput
                style={styles.input}
                placeholder="Shop / Business Name"
                value={businessName}
                onChangeText={setBusinessName}
              />
              <View style={[styles.rowGap, { flexWrap: 'wrap', marginBottom: 8 }]}>
                {(
                  [
                    ['repair_shop', 'Repair Shop'],
                    ['local_shop', 'Local Dealer'],
                    ['industrial_supplier', 'Supplier'],
                    ['factory_store', 'Factory Store'],
                  ] as const
                ).map(([val, label]) => (
                  <Pressable
                    key={val}
                    style={[styles.tabPill, sellerType === val && styles.tabPillActive]}
                    onPress={() => setSellerType(val)}
                  >
                    <Text style={sellerType === val ? styles.toggleTextActive : styles.toggleText}>
                      {label}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <TextInput style={styles.input} placeholder="Address" value={address} onChangeText={setAddress} />
              <TextInput style={styles.input} placeholder="City" value={city} onChangeText={setCity} />
            </>
          )}
          <TextInput
            style={styles.input}
            placeholder="Password (min 8 chars, letter + number)"
            secureTextEntry
            value={password}
            onChangeText={setPassword}
          />
          <Pressable style={styles.btn} disabled={busy} onPress={handleRegister}>
            <Text style={styles.btnText}>
              {busy ? 'Creating...' : `Create ${role === 'customer' ? 'Buyer' : 'Seller'} Account`}
            </Text>
          </Pressable>
        </View>
      )}

      {screen === 'forgot' && (
        <View style={styles.card}>
          {!resetOtpSent ? (
            <>
              <TextInput
                style={styles.input}
                placeholder="Registered Email or Mobile Number"
                autoCapitalize="none"
                value={resetIdentifier}
                onChangeText={setResetIdentifier}
              />
              <Pressable style={styles.btn} disabled={busy} onPress={handleSendResetOtp}>
                <Text style={styles.btnText}>{busy ? 'Sending...' : 'Send Reset OTP'}</Text>
              </Pressable>
            </>
          ) : (
            <>
              {devOtpHint && <Text style={styles.ok}>Dev Reset OTP: {devOtpHint}</Text>}
              <TextInput
                style={styles.input}
                placeholder="6-Digit OTP"
                keyboardType="number-pad"
                maxLength={6}
                value={otp}
                onChangeText={setOtp}
              />
              <TextInput
                style={styles.input}
                placeholder="New Password"
                secureTextEntry
                value={newPassword}
                onChangeText={setNewPassword}
              />
              <Pressable style={styles.btn} disabled={busy} onPress={handleResetPassword}>
                <Text style={styles.btnText}>{busy ? 'Updating...' : 'Reset Password'}</Text>
              </Pressable>
            </>
          )}
          <Pressable
            style={{ marginTop: 10, alignItems: 'center' }}
            onPress={() => {
              setScreen('login');
              setResetOtpSent(false);
              setDevOtpHint(null);
              clearMessages();
            }}
          >
            <Text style={styles.muted}>Back to Sign In</Text>
          </Pressable>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 14 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 4,
    padding: 14,
    borderWidth: 1,
    borderColor: '#d1d5db',
  },
  heading: { fontSize: 17, fontWeight: '700', marginBottom: 10 },
  subHead: { fontSize: 14, fontWeight: '700', color: '#111827' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  link: { color: '#c2410c', fontWeight: '700', fontSize: 12 },
  rowGap: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  toggleBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#d1d5db',
    backgroundColor: '#fff',
    paddingVertical: 8,
    borderRadius: 4,
    alignItems: 'center',
  },
  toggleActive: { backgroundColor: '#ea580c', borderColor: '#ea580c' },
  tabPill: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    backgroundColor: '#fff',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
  },
  tabPillActive: { backgroundColor: '#ea580c', borderColor: '#ea580c' },
  toggleText: { fontSize: 12, fontWeight: '600', color: '#111827' },
  toggleTextActive: { fontSize: 12, fontWeight: '700', color: '#ffffff' },
  input: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 4,
    padding: 10,
    marginBottom: 10,
  },
  btn: { backgroundColor: '#ea580c', padding: 11, borderRadius: 4, alignItems: 'center' },
  btnText: { color: '#fff', fontWeight: '600' },
  demoBtn: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    backgroundColor: '#fff',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 4,
  },
  demoText: { fontSize: 12, fontWeight: '600', color: '#111827' },
  muted: { fontSize: 13, color: '#475569', marginTop: 4 },
  err: { color: '#991b1b', marginBottom: 8, fontWeight: '600' },
  ok: { color: '#166534', marginBottom: 8, fontWeight: '600' },
});
