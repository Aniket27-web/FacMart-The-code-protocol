import { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  formatInr,
  type EmergencyAlert,
  type EmergencyResponse,
  type FacMartApiClient,
  type RfqRequest,
  type UserRole,
} from '@facmart/shared';
import { resolveAssetUrl } from '../lib/api.ts';

interface AlertsRfqScreenProps {
  api: FacMartApiClient;
  role: UserRole | null;
  city: { name: string; lat: number; lng: number };
  onRequireAuth: () => void;
}

export function AlertsRfqScreen({ api, role, city, onRequireAuth }: AlertsRfqScreenProps) {
  const [alerts, setAlerts] = useState<EmergencyAlert[]>([]);
  const [rfqs, setRfqs] = useState<RfqRequest[]>([]);
  const [responsesByAlert, setResponsesByAlert] = useState<Record<string, EmergencyResponse[]>>({});

  // Buyer Requirement Alert form
  const [title, setTitle] = useState('');
  const [machine, setMachine] = useState('');
  const [partCode, setPartCode] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [urgency, setUrgency] = useState<'critical' | 'high'>('critical');
  const [priority, setPriority] = useState<'critical' | 'high' | 'medium'>('critical');
  const [quantity, setQuantity] = useState('1');
  const [manufacturer, setManufacturer] = useState('');
  const [technicalSpecs, setTechnicalSpecs] = useState('');
  const [factoryName, setFactoryName] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [requiredBy, setRequiredBy] = useState('');

  // Seller Reaction form
  const [reactingAlertId, setReactingAlertId] = useState<string | null>(null);
  const [reactPriceRs, setReactPriceRs] = useState('1500');
  const [reactEtaMins, setReactEtaMins] = useState('30');
  const [reactNote, setReactNote] = useState('In stock — ready for immediate dispatch');
  const [reactVerifiedQuantity, setReactVerifiedQuantity] = useState('');
  const [reactCondition, setReactCondition] = useState<'new' | 'surplus' | 'refurbished' | 'used'>('new');
  const [reactAfterHours, setReactAfterHours] = useState(false);
  const [reactPickup, setReactPickup] = useState(false);

  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!role) return;
    api
      .listEmergencyAlerts({ lat: city.lat, lng: city.lng })
      .then((r) => setAlerts(r.items))
      .catch((e) => setErrMsg((e as Error).message));
    api
      .listRfqs()
      .then((r) => setRfqs(r.items))
      .catch(() => {});
  }, [api, role, city]);

  useEffect(() => {
    load();
    if (!role) return;
    const timer = setInterval(load, 10000);
    return () => clearInterval(timer);
  }, [load, role]);

  if (!role) {
    return (
      <View style={styles.center}>
        <Text style={styles.muted}>
          Sign in as a Buyer to start a requirement alert, or as a Seller to react.
        </Text>
        <Pressable style={styles.btn} onPress={onRequireAuth}>
          <Text style={styles.btnText}>Sign In</Text>
        </Pressable>
      </View>
    );
  }

  const canRequest = role === 'customer' || role === 'factory' || role === 'admin';

  const sendRequirementAlert = async () => {
    setErrMsg(null);
    setMsg(null);
    if (!title.trim() || !machine.trim()) {
      setErrMsg('Please enter part requirement title and machine name.');
      return;
    }
    try {
      await api.createEmergencyAlert({
        title: title.trim(),
        machineModel: machine.trim(),
        partCode: partCode.trim(),
        description:
          description.trim() || `Urgent spare requirement from ${city.name}, Nagpur MIDC`,
        imageUrl: imageUrl.trim() || null,
        urgency,
        priority,
        requiredQuantity: Number(quantity),
        manufacturer: manufacturer.trim(),
        technicalSpecs: technicalSpecs.trim(),
        factoryName: factoryName.trim(),
        deliveryAddress: deliveryAddress.trim(),
        requiredBy: requiredBy.trim() || null,
        lat: city.lat,
        lng: city.lng,
        radiusKm: 60,
        city: 'Nagpur',
      });
      setTitle('');
      setMachine('');
      setPartCode('');
      setDescription('');
      setImageUrl('');
      setQuantity('1');
      setManufacturer('');
      setTechnicalSpecs('');
      setFactoryName('');
      setDeliveryAddress('');
      setRequiredBy('');
      setMsg('Requirement alert sent to nearby Nagpur MIDC sellers.');
      load();
    } catch (err) {
      setErrMsg((err as Error).message);
    }
  };

  const loadResponses = async (alertId: string) => {
    setErrMsg(null);
    try {
      const res = await api.listEmergencyResponses(alertId);
      setResponsesByAlert((prev) => ({ ...prev, [alertId]: res.items }));
    } catch (err) {
      setErrMsg((err as Error).message);
    }
  };

  const sendReaction = async (alertId: string) => {
    setErrMsg(null);
    setMsg(null);
    try {
      await api.respondEmergencyAlert(alertId, {
        quotedPricePaise: Math.round(Number(reactPriceRs) * 100),
        etaMinutes: Number(reactEtaMins),
        message: reactNote.trim() || 'In stock and ready',
        verifiedQuantity: reactVerifiedQuantity.trim() ? Number(reactVerifiedQuantity) : null,
        stockCondition: reactCondition,
        afterHoursAvailable: reactAfterHours,
        pickupAvailable: reactPickup,
      });
      setReactingAlertId(null);
      setMsg('Reaction sent to buyer.');
      load();
      loadResponses(alertId);
    } catch (err) {
      setErrMsg((err as Error).message);
    }
  };

  const acceptReaction = async (alertId: string, responseId: string) => {
    setErrMsg(null);
    setMsg(null);
    try {
      await api.acceptEmergencyResponse(alertId, responseId);
      setMsg('Seller reaction accepted. Dispatch confirmed.');
      load();
      loadResponses(alertId);
    } catch (err) {
      setErrMsg((err as Error).message);
    }
  };

  const updateStatus = async (alertId: string, status: 'resolved' | 'cancelled') => {
    setErrMsg(null);
    try {
      await api.updateEmergencyAlertStatus(alertId, status);
      setMsg(`Alert marked ${status}.`);
      load();
    } catch (err) {
      setErrMsg((err as Error).message);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ paddingBottom: 24 }}>
      {errMsg && <Text style={styles.err}>{errMsg}</Text>}
      {msg && <Text style={styles.ok}>{msg}</Text>}

      {canRequest && (
        <View style={styles.card}>
          <Text style={styles.heading}>Start Requirement Alert</Text>
          <TextInput
            style={styles.input}
            placeholder="Part needed (e.g. SKF 6205 bearing or 24V solenoid)"
            value={title}
            onChangeText={setTitle}
          />
          <TextInput
            style={styles.input}
            placeholder="Machine / Equipment (e.g. Ace VMC-850)"
            value={machine}
            onChangeText={setMachine}
          />
          <TextInput
            style={styles.input}
            placeholder="OEM / Part Code (optional)"
            value={partCode}
            onChangeText={setPartCode}
          />
          <View style={styles.rowGap}>
            <TextInput style={[styles.input, styles.halfInput]} placeholder="Manufacturer" value={manufacturer} onChangeText={setManufacturer} />
            <TextInput style={[styles.input, styles.halfInput]} placeholder="Required quantity" keyboardType="number-pad" value={quantity} onChangeText={setQuantity} />
          </View>
          <View style={[styles.rowGap, { flexWrap: 'wrap' }]}>
            {(['critical', 'high', 'medium'] as const).map((value) => (
              <Pressable key={value} style={[styles.chip, priority === value && (value === 'critical' ? styles.chipCritical : styles.chipActive)]} onPress={() => {
                setPriority(value);
                setUrgency(value === 'medium' ? 'high' : value);
              }}>
                <Text style={priority === value ? styles.chipTextActive : styles.chipText}>{value.toUpperCase()}</Text>
              </Pressable>
            ))}
          </View>
          <TextInput style={styles.input} placeholder="Technical specifications (optional)" value={technicalSpecs} onChangeText={setTechnicalSpecs} />
          <TextInput style={styles.input} placeholder="Factory name (optional)" value={factoryName} onChangeText={setFactoryName} />
          <TextInput style={styles.input} placeholder="Delivery address (optional)" value={deliveryAddress} onChangeText={setDeliveryAddress} />
          <TextInput style={styles.input} placeholder="Required by, e.g. 2026-12-25T18:00 (optional)" value={requiredBy} onChangeText={setRequiredBy} />
          <TextInput
            style={styles.input}
            placeholder="Quantity, specs & delivery notes"
            value={description}
            onChangeText={setDescription}
          />
          <TextInput
            style={styles.input}
            placeholder="Part Photo URL (/parts/... or https://..., optional)"
            value={imageUrl}
            onChangeText={setImageUrl}
          />
          <Pressable style={styles.btn} onPress={sendRequirementAlert}>
            <Text style={styles.btnText}>Send Requirement Alert</Text>
          </Pressable>
        </View>
      )}

      <View style={styles.rowBetween}>
        <Text style={styles.heading}>Requirement Alerts ({alerts.length})</Text>
        <Pressable style={styles.secBtn} onPress={load}>
          <Text style={styles.secBtnText}>Refresh</Text>
        </Pressable>
      </View>

      {alerts.map((a) => (
        <View key={a.id} style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.critical}>{a.urgency.toUpperCase()}</Text>
            <Text style={styles.badge}>{a.status}</Text>
          </View>
          <Text style={styles.title}>{a.title}</Text>
          <Text style={styles.muted}>
            Machine: {a.machineModel} • {a.city}
            {a.distanceKm !== null && a.distanceKm !== undefined ? ` (${a.distanceKm} km)` : ''}
          </Text>
          {a.imageUrl && (
            <Image
              source={{ uri: resolveAssetUrl(a.imageUrl) }}
              style={styles.alertImage}
              resizeMode="contain"
            />
          )}
          <Text style={styles.muted}>{a.description}</Text>
          <Text style={styles.muted}>
            Qty {a.requiredQuantity ?? 1}{a.manufacturer ? ` · ${a.manufacturer}` : ''}
            {a.factoryName ? ` · ${a.factoryName}` : ''}
            {a.requiredBy ? ` · Needed by ${new Date(a.requiredBy).toLocaleString()}` : ''}
          </Text>
          {!!a.technicalSpecs && <Text style={styles.muted}>Specs: {a.technicalSpecs}</Text>}

          <View style={[styles.rowGap, { flexWrap: 'wrap', marginTop: 8 }]}>
            <Pressable style={styles.secBtn} onPress={() => loadResponses(a.id)}>
              <Text style={styles.secBtnText}>
                Seller Reactions ({a.responseCount ?? 0})
              </Text>
            </Pressable>

            {role === 'seller' && (a.status === 'open' || a.status === 'responded') && (
              <Pressable
                style={styles.smallPrimaryBtn}
                onPress={() =>
                  setReactingAlertId(reactingAlertId === a.id ? null : a.id)
                }
              >
                <Text style={styles.btnText}>React</Text>
              </Pressable>
            )}

            {canRequest && a.status === 'accepted' && (
              <Pressable
                style={styles.smallPrimaryBtn}
                onPress={() => updateStatus(a.id, 'resolved')}
              >
                <Text style={styles.btnText}>Mark Resolved</Text>
              </Pressable>
            )}

            {canRequest && (a.status === 'open' || a.status === 'responded') && (
              <Pressable
                style={styles.dangerBtn}
                onPress={() => updateStatus(a.id, 'cancelled')}
              >
                <Text style={styles.dangerText}>Cancel</Text>
              </Pressable>
            )}
          </View>

          {reactingAlertId === a.id && (
            <View style={styles.reactBox}>
              <Text style={styles.subHead}>React to Requirement</Text>
              <View style={[styles.rowGap, { flexWrap: 'wrap' }]}>
                <Pressable
                  style={styles.chip}
                  onPress={() => {
                    setReactEtaMins('15');
                    setReactNote('In stock at counter — pickup ready in 15 mins');
                  }}
                >
                  <Text style={styles.chipText}>Pickup 15m</Text>
                </Pressable>
                <Pressable
                  style={styles.chip}
                  onPress={() => {
                    setReactEtaMins('35');
                    setReactNote('In stock — dispatching rider immediately');
                  }}
                >
                  <Text style={styles.chipText}>Rider 35m</Text>
                </Pressable>
                <Pressable
                  style={styles.chip}
                  onPress={() => {
                    setReactEtaMins('90');
                    setReactNote('Can arrange within 90 mins');
                  }}
                >
                  <Text style={styles.chipText}>Arrange 90m</Text>
                </Pressable>
              </View>
              <TextInput
                style={styles.input}
                placeholder="Price (INR)"
                keyboardType="numeric"
                value={reactPriceRs}
                onChangeText={setReactPriceRs}
              />
              <TextInput
                style={styles.input}
                placeholder="Dispatch ETA (minutes)"
                keyboardType="numeric"
                value={reactEtaMins}
                onChangeText={setReactEtaMins}
              />
              <TextInput
                style={styles.input}
                placeholder="Message to buyer"
                value={reactNote}
                onChangeText={setReactNote}
              />
              <TextInput style={styles.input} placeholder="Physically verified quantity (optional)" keyboardType="number-pad" value={reactVerifiedQuantity} onChangeText={setReactVerifiedQuantity} />
              <View style={[styles.rowGap, { flexWrap: 'wrap' }]}>
                {(['new', 'surplus', 'refurbished', 'used'] as const).map((value) => (
                  <Pressable key={value} style={[styles.chip, reactCondition === value && styles.chipActive]} onPress={() => setReactCondition(value)}>
                    <Text style={reactCondition === value ? styles.chipTextActive : styles.chipText}>{value}</Text>
                  </Pressable>
                ))}
                <Pressable style={[styles.chip, reactAfterHours && styles.chipActive]} onPress={() => setReactAfterHours((v) => !v)}><Text style={reactAfterHours ? styles.chipTextActive : styles.chipText}>After-hours</Text></Pressable>
                <Pressable style={[styles.chip, reactPickup && styles.chipActive]} onPress={() => setReactPickup((v) => !v)}><Text style={reactPickup ? styles.chipTextActive : styles.chipText}>Pickup</Text></Pressable>
              </View>
              <Pressable style={styles.btn} onPress={() => sendReaction(a.id)}>
                <Text style={styles.btnText}>Send Reaction</Text>
              </Pressable>
            </View>
          )}

          {responsesByAlert[a.id] && (
            <View style={styles.reactBox}>
              {responsesByAlert[a.id]!.length === 0 ? (
                <Text style={styles.muted}>No seller reactions yet.</Text>
              ) : (
                responsesByAlert[a.id]!.map((r) => (
                  <View key={r.id} style={styles.respRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: '700', fontSize: 13 }}>
                        {r.sellerName} • {r.etaMinutes} min ETA • {formatInr(r.quotedPricePaise)}
                      </Text>
                      <Text style={styles.muted}>{r.message}</Text>
                      {r.verifiedQuantity !== null && r.verifiedQuantity !== undefined && (
                        <Text style={styles.muted}>
                          Supplier verified {r.verifiedQuantity} unit(s)
                          {r.stockCondition ? ` · ${r.stockCondition}` : ''}
                          {r.afterHoursAvailable ? ' · after-hours' : ''}
                          {r.pickupAvailable ? ' · pickup' : ''}
                        </Text>
                      )}
                    </View>
                    {canRequest && r.status === 'offered' && a.status !== 'accepted' && (
                      <Pressable
                        style={styles.smallPrimaryBtn}
                        onPress={() => acceptReaction(a.id, r.id)}
                      >
                        <Text style={styles.btnText}>Accept</Text>
                      </Pressable>
                    )}
                    {r.status === 'accepted' && (
                      <Text style={styles.ok}>Accepted</Text>
                    )}
                  </View>
                ))
              )}
            </View>
          )}
        </View>
      ))}

      <Text style={styles.heading}>Bulk RFQs ({rfqs.length})</Text>
      {rfqs.map((r) => (
        <View key={r.id} style={styles.card}>
          <Text style={styles.title}>{r.title}</Text>
          <Text style={styles.muted}>
            Qty {r.quantity} • {r.deliveryCity} • {r.status}
          </Text>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 12 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  heading: { fontSize: 16, fontWeight: '700', marginVertical: 8 },
  subHead: { fontSize: 13, fontWeight: '700', marginBottom: 6 },
  rowGap: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  input: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 4,
    padding: 8,
    marginBottom: 8,
  },
  halfInput: { flex: 1, minWidth: 120 },
  btn: { backgroundColor: '#ea580c', padding: 10, borderRadius: 4, alignItems: 'center' },
  smallPrimaryBtn: {
    backgroundColor: '#ea580c',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
  },
  btnText: { color: '#fff', fontWeight: '600', fontSize: 12 },
  secBtn: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    backgroundColor: '#fff',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
  },
  secBtnText: { color: '#111827', fontWeight: '600', fontSize: 12 },
  dangerBtn: {
    borderWidth: 1,
    borderColor: '#991b1b',
    backgroundColor: '#fff',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
  },
  dangerText: { color: '#991b1b', fontWeight: '600', fontSize: 12 },
  chip: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    backgroundColor: '#fff',
  },
  chipActive: { backgroundColor: '#ea580c', borderColor: '#ea580c' },
  chipCritical: { backgroundColor: '#991b1b', borderColor: '#991b1b' },
  chipText: { fontSize: 11, fontWeight: '600', color: '#111827' },
  chipTextActive: { fontSize: 11, fontWeight: '700', color: '#fff' },
  card: {
    backgroundColor: '#fff',
    borderRadius: 4,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#d1d5db',
  },
  reactBox: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#e5e7eb',
  },
  respRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  critical: { color: '#991b1b', fontWeight: '700', fontSize: 11 },
  badge: { fontSize: 11, fontWeight: '600', color: '#475569' },
  title: { fontWeight: '700', fontSize: 14, marginVertical: 4 },
  alertImage: {
    width: 96,
    height: 96,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#d1d5db',
    backgroundColor: '#fff',
    marginTop: 6,
    marginBottom: 4,
  },
  muted: { fontSize: 12, color: '#475569' },
  err: { color: '#991b1b', fontWeight: '600', marginBottom: 8 },
  ok: { color: '#166534', fontWeight: '700', marginBottom: 8 },
});
